import calendar
import json
from datetime import date

from django.db import models, transaction
from django.db.models import Prefetch
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.renderers import JSONRenderer
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.accounts.models import has_role

from apps.accounts.esign import require_signature, sha256_json
from apps.accounts.models import Role
from apps.audit import service as audit

from . import analisis, plantillas
from apps.orgs.auth import sin_agentes

from .lote import ErrorLote, aplicar
from .permisos import exigir_edicion, puede_editar
from .models import Carril, Conexion, Departamento, Flujo, FlujoRevision, Nodo, abreviar_area
from .serializers import (CarrilSerializer, ConexionSerializer, DepartamentoSerializer, FlujoResumenSerializer, FlujoRevisionDetalleSerializer,
                          FlujoRevisionSerializer, FlujoSerializer, NodoSerializer)


def nodos_completos():
    """Las piezas con todo lo que el serializer muestra, en pocas consultas (sin una por pieza)."""
    return Prefetch("nodos", queryset=Nodo.objects.select_related("creado_por", "reportado_por", "resuelto_por", "subflujo__departamento")
                    .prefetch_related("fotos"))


class FlujoViewSet(viewsets.ModelViewSet):
    """Flujos del lienzo de la empresa activa. Lectura: cualquier miembro. Cambios: editor o más."""

    queryset = Flujo.objects.all()
    write_role = Role.EDITOR

    def get_serializer_class(self):
        return FlujoResumenSerializer if self.action == "list" else FlujoSerializer

    def get_queryset(self):
        qs = super().get_queryset().select_related("departamento", "responsable").prefetch_related("conexiones", "carriles", "revisiones", "departamento__editores")
        if self.action == "list":  # la lista solo dibuja miniaturas: nada de fotos ni personas por pieza
            qs = qs.prefetch_related(Prefetch("nodos", queryset=Nodo.objects.only("id", "flujo_id", "tipo", "x", "y", "estado", "created_at")))
        elif self.action in ("metricas", "mermaid"):
            qs = qs.prefetch_related("nodos")
        else:
            qs = qs.prefetch_related(nodos_completos())
        if self.action == "list" and self.request.query_params.get("todos") != "1":
            qs = qs.filter(padre__isnull=True)  # la lista principal muestra procesos; los subprocesos se abren desde su caja
        return qs

    def _editor(self, request, f=None):
        if not has_role(request.user, Role.EDITOR):
            raise PermissionDenied("Necesitas rol de editor.")
        if f is not None:
            exigir_edicion(request.user, f)

    @action(detail=True, methods=["get", "post"])
    def revisiones(self, request, pk=None):
        """GET: historial de revisiones. POST {"descripcion_cambio"}: congela el flujo actual y lo manda a revisión."""
        f = self.get_object()
        if request.method == "GET":
            return Response(FlujoRevisionSerializer(f.revisiones.select_related("elaborado_por", "revisado_por", "aprobado_por"), many=True).data)
        self._editor(request, f)
        cambio = (request.data.get("descripcion_cambio") or "").strip()
        if not cambio:
            return Response({"descripcion_cambio": "Describe qué cambió en esta revisión."}, status=400)
        if f.revisiones.filter(estado=FlujoRevision.Estado.EN_REVISION).exists():
            return Response({"detail": "Ya hay una revisión pendiente de aprobar. Apruébala o recházala primero."}, status=400)
        datos = FlujoSerializer(f).data
        contenido = json.loads(JSONRenderer().render({
            "flujo": {k: v for k, v in datos.items() if k not in ("revision_vigente",)},
            "metricas": analisis.metricas(f),
        }))
        with transaction.atomic():
            ultimo = f.revisiones.order_by("-numero").values_list("numero", flat=True).first() or 0
            r = FlujoRevision.objects.create(flujo=f, numero=ultimo + 1, contenido=contenido, descripcion_cambio=cambio,
                                             elaborado_por=request.user)
        audit.log("flujo_revision_enviada", f, object_repr=f"{f.codigo_efectivo} rev. {r.numero}", changes={"cambio": cambio})
        return Response(FlujoRevisionSerializer(r).data, status=201)

    @action(detail=True, methods=["get"])
    def metricas(self, request, pk=None):
        return Response(analisis.metricas(self.get_object()))

    @action(detail=True, methods=["get"])
    def mermaid(self, request, pk=None):
        return Response({"mermaid": analisis.mermaid(self.get_object())})

    @action(detail=True, methods=["post"])
    def acomodar(self, request, pk=None):
        f = self.get_object()
        self._editor(request, f)
        n = analisis.acomodar(f)
        f.save(update_fields=["updated_at"])
        audit.log("flujo_acomodado", f, object_repr=f.nombre)
        return Response({"movidos": n})

    @action(detail=True, methods=["post"])
    def lote(self, request, pk=None):
        """Varios cambios a la vez (todo o nada). Body: {"ops": [...], "preview": false, "acomodar": null}."""
        f = self.get_object()
        self._editor(request, f)
        try:
            r = aplicar(f, request.data.get("ops"), preview=bool(request.data.get("preview")),
                        acomodar_al_final=request.data.get("acomodar"))
        except ErrorLote as e:
            return Response({"detail": str(e)}, status=400)
        if not r["preview"]:
            quien = "Claude (vía MCP)" if request.auth is not None else None
            audit.log("flujo_lote", f, object_repr=f.nombre, changes={**r["resumen"], **({"autor": quien} if quien else {})})
        return Response(r)

    @action(detail=True, methods=["post"])
    def encarrilar(self, request, pk=None):
        """Mete cada figura en su carril y su celda (se llama al abrir el flujo si algo quedó fuera)."""
        f = self.get_object()
        if not puede_editar(request.user, f):  # se llama al abrir: quien no edita solo lo ve
            return Response({"movidos": 0})
        n = analisis.encarrilar(f)
        if n:
            audit.log("flujo_encarrilado", f, user=request.user, object_repr=f"{f.nombre} · {n} piezas")
        return Response({"movidos": n})

    @action(detail=False, methods=["get", "post"])
    def plantillas(self, request):
        """GET: plantillas disponibles. POST {"clave", "nombre"?}: crea un flujo desde una plantilla."""
        if request.method == "GET":
            return Response(plantillas.lista())
        self._editor(request)
        clave = request.data.get("clave")
        if clave not in plantillas.PLANTILLAS:
            return Response({"clave": "Plantilla no encontrada."}, status=400)
        f = plantillas.crear(clave, request.user, (request.data.get("nombre") or "").strip() or None)
        audit.log("flujo_creado", f, object_repr=f.nombre, changes={"plantilla": clave})
        return Response(FlujoSerializer(f).data, status=201)

    def perform_create(self, serializer):
        dep = serializer.validated_data.get("departamento")
        if dep is not None:
            exigir_edicion(self.request.user, Flujo(departamento=dep))
        f = serializer.save(creado_por=self.request.user)
        audit.log("flujo_creado", f, object_repr=f.nombre)

    def perform_update(self, serializer):
        exigir_edicion(self.request.user, serializer.instance)
        if "departamento" in serializer.validated_data and serializer.validated_data["departamento"] is not None:
            exigir_edicion(self.request.user, Flujo(departamento=serializer.validated_data["departamento"]))  # no lo mandes a donde no editas
        f = serializer.save()
        if f.padre_id is None and "departamento" in serializer.validated_data:
            # sus subprocesos viven en el mismo departamento
            Flujo.objects.filter(padre__flujo=f).update(departamento=f.departamento, area=f.area)

    def perform_destroy(self, instance):
        exigir_edicion(self.request.user, instance)
        audit.log("flujo_borrado", instance, object_repr=instance.nombre)
        instance.delete()


class DepartamentoViewSet(viewsets.ModelViewSet):
    """Departamentos de la empresa. Lectura: cualquier miembro. Crear, cambiar y borrar: dueño o administrador."""

    serializer_class = DepartamentoSerializer
    write_role = Role.OWNER

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            sin_agentes(request, "cambiar departamentos ni permisos")

    def get_queryset(self):
        from django.db.models import Count, Q

        return (Departamento.objects.all().prefetch_related("editores")
                .annotate(n_flujos=Count("flujos", filter=Q(flujos__padre__isnull=True))))

    def perform_create(self, serializer):
        nombre = serializer.validated_data["nombre"]
        d = serializer.save(codigo=serializer.validated_data.get("codigo") or abreviar_area(nombre))
        audit.log("departamento_creado", d, object_repr=d.nombre)

    def perform_update(self, serializer):
        antes = serializer.instance.nombre
        d = serializer.save()
        if d.nombre != antes:
            Flujo.objects.filter(departamento=d).update(area=d.nombre)  # el código no cambia: la abreviatura quedó guardada
        audit.log("departamento_cambiado", d, object_repr=d.nombre)

    def perform_destroy(self, instance):
        if Flujo.objects.filter(departamento=instance).exists():
            raise ValidationError({"detail": "Este departamento tiene flujos. Muévelos a otro antes de borrarlo."})
        audit.log("departamento_borrado", instance, object_repr=instance.nombre)
        instance.delete()


class _PiezaViewSet(viewsets.ModelViewSet):
    write_role = Role.EDITOR
    filterset_fields = ["flujo"]

    def _tocar(self, obj):
        Flujo.objects.filter(pk=obj.flujo_id).update(updated_at=obj.updated_at)  # el flujo "se movió"
        from .subprocesos import sincronizar_padre

        sincronizar_padre(Flujo.objects.filter(pk=obj.flujo_id).first())  # si es subproceso, el tiempo sube a su caja

    def _exigir(self, flujo, tipo=None):
        if tipo in (Nodo.Tipo.PROBLEMA, Nodo.Tipo.KAIZEN):
            return  # findings y Kaizen: Calidad los registra en cualquier departamento
        exigir_edicion(self.request.user, flujo)

    def perform_destroy(self, instance):
        self._exigir(instance.flujo, getattr(instance, "tipo", None))
        fid = instance.flujo_id
        instance.delete()
        from .subprocesos import sincronizar_padre

        sincronizar_padre(Flujo.objects.filter(pk=fid).first())

    def perform_create(self, serializer):
        self._exigir(serializer.validated_data["flujo"])
        self._tocar(serializer.save())

    def perform_update(self, serializer):
        self._exigir(serializer.instance.flujo)
        self._tocar(serializer.save())


class NodoViewSet(_PiezaViewSet):
    """Piezas del flujo. El rol «Calidad» solo crea, edita y borra findings (problema) y Kaizen; el flujo no lo toca."""

    queryset = Nodo.objects.all()
    serializer_class = NodoSerializer
    filterset_fields = ["flujo", "tipo"]
    write_role = Role.CALIDAD
    SOLO_CALIDAD = {Nodo.Tipo.PROBLEMA, Nodo.Tipo.KAIZEN}

    def _limitar(self, tipo_actual=None, tipo_nuevo=None):
        if has_role(self.request.user, Role.EDITOR):
            return
        for t in (tipo_actual, tipo_nuevo):
            if t is not None and t not in self.SOLO_CALIDAD:
                raise PermissionDenied("Con el rol Calidad solo registras findings y Kaizen; el flujo lo cambia un editor.")

    def perform_create(self, serializer):
        tipo = serializer.validated_data.get("tipo", Nodo.Tipo.PASO)
        self._limitar(tipo_nuevo=tipo)
        self._exigir(serializer.validated_data["flujo"], tipo)
        extra = {"creado_por": self.request.user}
        if tipo in self.SOLO_CALIDAD:  # queda ligado a la versión oficial vigente en que se registró
            vig = FlujoRevision.objects.filter(flujo=serializer.validated_data["flujo"], estado=FlujoRevision.Estado.APROBADA).order_by("-numero").first()
            extra["revision_reportada"] = vig.numero if vig else None
        self._tocar(serializer.save(**extra))

    def perform_update(self, serializer):
        n = serializer.instance
        self._limitar(tipo_actual=n.tipo, tipo_nuevo=serializer.validated_data.get("tipo"))
        self._exigir(n.flujo, n.tipo if serializer.validated_data.get("tipo", n.tipo) == n.tipo else None)
        nuevo = serializer.validated_data.get("estado")
        extra = {}
        if n.tipo in self.SOLO_CALIDAD and nuevo == "resuelto" and n.estado != "resuelto":
            # Cerrar exige comentario de cierre y evidencia; queda quién lo cerró (y se conserva quién lo creó)
            comentario = (serializer.validated_data.get("resultado", n.resultado) or "").strip()
            if not comentario:
                raise ValidationError({"resultado": "Escribe un comentario de cierre: qué se hizo y cómo quedó."})
            if not n.fotos.filter(despues=True).exists():
                raise ValidationError({"evidencia": "Agrega evidencia del DESPUÉS (foto o video); la del reporte no cuenta."})
            extra["resuelto_por"] = self.request.user
        elif nuevo and nuevo != "resuelto" and n.estado == "resuelto":
            extra["resuelto_por"] = None
        self._tocar(serializer.save(**extra))

    def perform_destroy(self, instance):
        self._limitar(tipo_actual=instance.tipo)
        super().perform_destroy(instance)


class ConexionViewSet(_PiezaViewSet):
    queryset = Conexion.objects.all()
    serializer_class = ConexionSerializer


class CarrilViewSet(_PiezaViewSet):
    queryset = Carril.objects.all()
    serializer_class = CarrilSerializer

    def perform_create(self, serializer):
        flujo = serializer.validated_data["flujo"]
        self._exigir(flujo)
        ultimo = flujo.carriles.order_by("-orden").first()
        extra = {} if "y" in self.request.data else {"y": (ultimo.y + ultimo.alto) if ultimo else 0, "orden": (ultimo.orden + 1) if ultimo else 0}
        if "alto" not in self.request.data:
            extra["alto"] = analisis.FILA + 2 * analisis.MARGEN_CARRIL  # una fila de la cuadrícula
        self._tocar(serializer.save(**extra))

    @action(detail=True, methods=["post"])
    def mover(self, request, pk=None):
        """{"direccion": -1 | 1}: sube o baja el carril (departamento) un lugar; sus pasos y notas se mueven con él."""
        if not has_role(request.user, Role.EDITOR):
            raise PermissionDenied("Necesitas rol de editor.")
        c = self.get_object()
        exigir_edicion(request.user, c.flujo)
        try:
            d = int(request.data.get("direccion", 0))
        except (TypeError, ValueError):
            d = 0
        if d not in (-1, 1):
            return Response({"direccion": "Usa -1 para subir o 1 para bajar."}, status=400)
        carriles = list(c.flujo.carriles.order_by("y", "orden", "id"))
        i = next(k for k, x in enumerate(carriles) if x.pk == c.pk)
        j = i + d
        if not 0 <= j < len(carriles):
            return Response({"detail": "Ya está hasta " + ("arriba." if d < 0 else "abajo.")}, status=400)
        carriles[i], carriles[j] = carriles[j], carriles[i]
        with transaction.atomic():
            y = min(x.y for x in carriles)
            for orden, x in enumerate(carriles):
                delta = y - x.y
                if delta:
                    ids = set(Nodo.objects.filter(flujo=c.flujo, carril=x).values_list("id", flat=True))
                    ids |= set(Nodo.objects.filter(flujo=c.flujo, sobre_id__in=ids).values_list("id", flat=True))  # sus notas
                    for n in Nodo.objects.filter(pk__in=ids):
                        n.y += delta
                        n.save(update_fields=["y", "updated_at"])
                x.y, x.orden = y, orden
                x.save(update_fields=["y", "orden", "updated_at"])
                y += x.alto
        analisis.encarrilar(c.flujo)
        self._tocar(c)
        audit.log("carril_movido", c, user=request.user, object_repr=f"{c.flujo.nombre} · {c.nombre} {'arriba' if d < 0 else 'abajo'}")
        return Response(CarrilSerializer(c.flujo.carriles.order_by("y"), many=True).data)

    @action(detail=True, methods=["post"])
    def filas(self, request, pk=None):
        """{"cambio": 1 | -1}: agrega o quita una fila al carril (departamento). Los carriles de abajo y sus piezas se recorren.
        Solo se quita la última fila si está vacía."""
        if not has_role(request.user, Role.EDITOR):
            raise PermissionDenied("Necesitas rol de editor.")
        c = self.get_object()
        exigir_edicion(request.user, c.flujo)
        try:
            cambio = int(request.data.get("cambio", 1))
        except (TypeError, ValueError):
            cambio = 0
        if cambio not in (1, -1):
            return Response({"cambio": "Usa 1 para agregar una fila o -1 para quitarla."}, status=400)
        F, M = analisis.FILA, analisis.MARGEN_CARRIL
        filas = max(1, int((c.alto - 2 * M) // F))
        if cambio == -1:
            if filas <= 1:
                return Response({"detail": "El carril ya tiene una sola fila."}, status=400)
            inicio_ultima = c.y + M + (filas - 1) * F
            if c.nodos.filter(tipo__in=list(analisis.PASOS), y__gte=inicio_ultima - 1).exists():
                return Response({"detail": "La última fila tiene piezas: muévelas antes de quitarla."}, status=400)
        delta = cambio * F
        with transaction.atomic():
            borde = c.y + c.alto
            c.alto = (filas + cambio) * F + 2 * M
            c.save(update_fields=["alto", "updated_at"])
            for k in c.flujo.carriles.filter(y__gte=borde - 1).exclude(pk=c.pk):
                k.y += delta
                k.save(update_fields=["y", "updated_at"])
            for n in Nodo.objects.filter(flujo=c.flujo, y__gte=borde - 1):
                n.y += delta
                n.save(update_fields=["y", "updated_at"])
        self._tocar(c)
        return Response(CarrilSerializer(c).data)


class ProblemaViewSet(viewsets.ReadOnlyModelViewSet):
    """Todos los problemas anotados en los flujos de la empresa, con su flujo y su paso."""

    serializer_class = NodoSerializer

    def get_queryset(self):
        return Nodo.objects.filter(tipo=Nodo.Tipo.PROBLEMA).select_related("flujo", "sobre", "reportado_por").prefetch_related("fotos").order_by("-severidad", "-created_at")

    def list(self, request, *args, **kwargs):
        qs = self.get_queryset()
        if request.query_params.get("estado") == "pendientes":
            qs = qs.exclude(estado="resuelto")
        return Response([{**NodoSerializer(n).data, "flujo_nombre": n.flujo.nombre, "paso": n.sobre.texto if n.sobre else None}
                         for n in qs])


def _sumar_meses(d: date, meses: int) -> date:
    m = d.month - 1 + meses
    y, m = d.year + m // 12, m % 12 + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


class FlujoRevisionViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Revisiones del documento de un flujo. Revisar: editor o más. Aprobar: dueño de proceso o administrador, con firma
    electrónica (contraseña) y huella SHA-256 del contenido. Al aprobar, la anterior vigente queda reemplazada.
    """

    queryset = FlujoRevision.objects.select_related("flujo", "elaborado_por", "revisado_por", "aprobado_por")

    def get_serializer_class(self):
        return FlujoRevisionDetalleSerializer if self.action == "retrieve" else FlujoRevisionSerializer

    def _otra_persona(self, request, r, quien, rol_txt):
        """Quien elaboró no firma su propia revisión, salvo que en la empresa no haya nadie más que pueda hacerlo."""
        if quien != request.user.pk:
            return
        from apps.accounts.models import REVIEWER_BELTS
        from apps.orgs.models import Membership

        org = r.flujo.organization_id
        otros = Membership.objects.filter(organization_id=org).exclude(user=request.user)
        if rol_txt == "aprobar":
            otros = otros.filter(models.Q(role=Role.ADMIN) | models.Q(belt__in=list(REVIEWER_BELTS)))
        else:
            otros = otros.filter(role__in=[Role.EDITOR, Role.OWNER, Role.ADMIN])
        if otros.exists():
            raise PermissionDenied(f"Tú elaboraste esta revisión: que la {'apruebe' if rol_txt == 'aprobar' else 'revise'} otra persona.")

    def _pendiente(self):
        r = self.get_object()
        if r.estado != FlujoRevision.Estado.EN_REVISION:
            raise PermissionDenied("Esta revisión ya no está pendiente.")
        return r

    @action(detail=True, methods=["post"])
    def revisar(self, request, pk=None):
        sin_agentes(request, "firmar como revisor")
        if not has_role(request.user, Role.EDITOR):
            raise PermissionDenied("Necesitas rol de editor para revisar.")
        r = self._pendiente()
        self._otra_persona(request, r, r.elaborado_por_id, "revisar")
        require_signature(request)
        r.revisado_por, r.revisado_en = request.user, timezone.now()
        r.comentario = (request.data.get("comentario") or "").strip()
        r.save(update_fields=["revisado_por", "revisado_en", "comentario", "updated_at"])
        audit.log("flujo_revision_revisada", r.flujo, object_repr=str(r))
        return Response(FlujoRevisionSerializer(r).data)

    @action(detail=True, methods=["post"])
    def aprobar(self, request, pk=None):
        sin_agentes(request, "aprobar ni publicar la versión oficial")
        from apps.accounts.models import is_ci_reviewer

        if not is_ci_reviewer(request.user):  # Black Belt o Master Black Belt (cinta en el perfil) o administrador
            raise PermissionDenied("Solo un Black Belt o un administrador aprueba el flujo oficial.")
        r = self._pendiente()
        if not r.revisado_por_id:
            return Response({"detail": "Primero debe revisarse (alguien con rol de editor o más firma la revisión)."}, status=400)
        self._otra_persona(request, r, r.elaborado_por_id, "aprobar")
        require_signature(request)
        hoy = timezone.localdate()
        with transaction.atomic():
            FlujoRevision.objects.filter(flujo=r.flujo, estado=FlujoRevision.Estado.APROBADA).update(
                estado=FlujoRevision.Estado.REEMPLAZADA, reemplazada_en=timezone.now())
            r.estado, r.aprobado_por, r.aprobado_en = FlujoRevision.Estado.APROBADA, request.user, timezone.now()
            r.vigente_desde, r.proxima_revision = hoy, _sumar_meses(hoy, r.contenido.get("flujo", {}).get("revision_meses") or 12)
            r.huella = sha256_json(r.contenido)
            r.save()
        audit.log("flujo_revision_aprobada", r.flujo, object_repr=str(r), changes={"huella": r.huella})
        return Response(FlujoRevisionSerializer(r).data)

    @action(detail=True, methods=["post"])
    def rechazar(self, request, pk=None):
        sin_agentes(request, "rechazar revisiones")
        from apps.accounts.models import is_ci_reviewer

        if not is_ci_reviewer(request.user):  # la misma regla que aprobar: Black Belt / Master de esta empresa o administrador
            raise PermissionDenied("Solo un Black Belt o un administrador rechaza el flujo oficial.")
        r = self._pendiente()
        motivo = (request.data.get("comentario") or "").strip()
        if not motivo:
            return Response({"comentario": "Escribe el motivo del rechazo."}, status=400)
        r.estado, r.comentario = FlujoRevision.Estado.RECHAZADA, motivo
        r.save(update_fields=["estado", "comentario", "updated_at"])
        audit.log("flujo_revision_rechazada", r.flujo, object_repr=str(r), changes={"motivo": motivo})
        return Response(FlujoRevisionSerializer(r).data)
