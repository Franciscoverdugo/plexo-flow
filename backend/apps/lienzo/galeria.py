"""Galería de la comunidad: compartir un flujo anonimizado para que otras empresas lo vean y lo dupliquen.

Lo que se publica es una COPIA: nombre del flujo, objetivo, alcance, áreas y pasos (texto, símbolo, tiempos, valor, punto clave)
y sus flechas. Se quitan findings, Kaizen, documentos, fotos y videos, proveedores, clientes y referencias, y en todo el texto
se reemplazan el nombre de la empresa, los nombres de las personas, correos, teléfonos y direcciones web.
Publica (y retira) una persona con rol de dueño o administrador, nunca un agente. Duplicar lo hace un editor.
"""
import re

from django.db import models, transaction
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import Role, has_role
from apps.audit import service as audit
from apps.orgs.auth import sin_agentes

from . import analisis
from .models import Carril, Conexion, Flujo, Nodo, Publicacion
from .permisos import puede_editar

CORREO = re.compile(r"[\w.+-]+@[\w-]+(\.[\w-]+)+")
TELEFONO = re.compile(r"(?<!\w)\+?\d[\d\s().-]{7,}\d(?!\w)")
WEB = re.compile(r"\b(?:https?://|www\.)\S+", re.I)
CAMPOS_FICHA = ["descripcion", "alcance", "entradas", "salidas", "recursos", "definiciones", "it_seguridad", "it_calidad",
                "it_herramientas", "it_materiales", "it_epp"]
CAMPOS_PASO = ["tipo", "texto", "detalle", "responsable", "x", "y", "ancho", "alto", "tiempo_trabajo", "tiempo_espera", "valor", "medio"]
NOTAS = {"problema", "kaizen", "documento", "nota"}


def _sensibles(org):
    """Palabras que no deben salir: la empresa y su gente (nombres completos, nombres y apellidos, usuarios)."""
    out = {}
    if org is not None:
        out[org.name] = "[EMPRESA]"
        for w in re.findall(r"[\wÁÉÍÓÚÑáéíóúñ]{4,}", org.name):
            if w.lower() not in {"planta", "empresa", "grupo", "industrial", "servicios", "ejemplo", "textil"}:
                out[w] = "[EMPRESA]"
        for m in org.memberships.select_related("user"):
            u = m.user
            for nombre in {u.get_full_name(), u.first_name, u.last_name, u.username.split("@")[0]}:
                if nombre and len(nombre.strip()) >= 3:
                    out[nombre.strip()] = "[PERSONA]"
    return dict(sorted(out.items(), key=lambda kv: -len(kv[0])))  # primero lo más largo


def limpiar(texto, sensibles, hallazgos):
    if not texto:
        return texto
    t = str(texto)
    for rx, ph in ((CORREO, "[CORREO]"), (WEB, "[WEB]")):
        if rx.search(t):
            hallazgos.add(ph)
            t = rx.sub(ph, t)

    def tel(m):  # un teléfono tiene 10 dígitos o más (una fecha o una cantidad, no)
        if sum(ch.isdigit() for ch in m.group(0)) >= 10:
            hallazgos.add("[TELÉFONO]")
            return "[TELÉFONO]"
        return m.group(0)
    t = TELEFONO.sub(tel, t)
    for k, ph in sensibles.items():
        patron = re.compile(r"(?<![\w])" + re.escape(k) + r"(?![\w])", re.I)
        if patron.search(t):
            hallazgos.add(ph)
            t = patron.sub(ph, t)
    return t


def anonimizar(f):
    org = f.organization
    sens = _sensibles(org)
    hallazgos = set()
    carriles = list(f.carriles.order_by("y", "orden"))
    nodos = [n for n in f.nodos.all() if n.tipo not in NOTAS]
    ids = {n.id for n in nodos}
    datos = {
        "nombre": limpiar(f.nombre, sens, hallazgos), "unidad_tiempo": f.unidad_tiempo,
        **{k: limpiar(getattr(f, k), sens, hallazgos) for k in CAMPOS_FICHA},
        "carriles": [{"i": i, "nombre": limpiar(c.nombre, sens, hallazgos), "y": c.y, "alto": c.alto} for i, c in enumerate(carriles)],
        "nodos": [], "conexiones": [],
    }
    idx_carril = {c.id: i for i, c in enumerate(carriles)}
    idx = {}
    for i, n in enumerate(nodos):
        idx[n.id] = i
        d = {k: getattr(n, k) for k in CAMPOS_PASO}
        for k in ("texto", "detalle", "responsable"):
            d[k] = limpiar(d[k], sens, hallazgos)
        if d["responsable"] and "[PERSONA]" in d["responsable"]:
            d["responsable"] = "Responsable"
        d["carril"] = idx_carril.get(n.carril_id)
        if d["tipo"] == "subproceso":
            d["tipo"] = "paso"  # el subproceso no viaja: queda como operación
        datos["nodos"].append(d)
    for c in f.conexiones.all():
        if c.origen_id in ids and c.destino_id in ids:
            datos["conexiones"].append({"o": idx[c.origen_id], "d": idx[c.destino_id], "etiqueta": limpiar(c.etiqueta, sens, hallazgos),
                                        "tipo": c.tipo, "forma": c.forma})
    quitado = {"findings": sum(1 for n in f.nodos.all() if n.tipo in ("problema", "kaizen")),
               "documentos": sum(1 for n in f.nodos.all() if n.tipo == "documento"),
               "fotos": sum(n.fotos.count() for n in f.nodos.all())}
    return datos, sorted(hallazgos), quitado


def _miniatura(datos):
    return {"n": [[round(n["x"]), round(n["y"]), n["tipo"]] for n in datos["nodos"][:150]],
            "c": [[c["o"], c["d"]] for c in datos["conexiones"] if c["o"] < 150 and c["d"] < 150][:200],
            "b": [[round(c["y"]), round(c["alto"])] for c in datos["carriles"]]}


def _json(p, detalle=False):
    d = {"id": p.id, "titulo": p.titulo, "descripcion": p.descripcion, "industria": p.industria, "autor": p.autor or "",
         "pasos": p.pasos, "duplicados": p.duplicados, "created_at": p.created_at, "miniatura": _miniatura(p.contenido),
         "areas": [c["nombre"] for c in p.contenido.get("carriles", [])],
         "mia": p.organization_id == getattr(getattr(p, "_org_actual", None), "pk", None)}
    if detalle:
        d["contenido"] = p.contenido
    return d


def _flujo_editable(request, fid):
    f = Flujo.objects.select_related("organization").prefetch_related("nodos__fotos", "carriles", "conexiones").filter(pk=fid).first()
    if not f:
        return None, Response({"detail": "Ese flujo no existe."}, status=404)
    if not has_role(request.user, Role.OWNER) or not puede_editar(request.user, f):
        return None, Response({"detail": "Publicar en la comunidad lo hace el dueño o un administrador."}, status=403)
    return f, None


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def vista_previa(request, fid):
    """Lo que se publicaría, ya anonimizado, para revisarlo antes."""
    sin_agentes(request, "publicar en la comunidad")
    f, err = _flujo_editable(request, fid)
    if err:
        return err
    datos, hallazgos, quitado = anonimizar(f)
    return Response({"contenido": datos, "reemplazos": hallazgos, "quitado": quitado, "miniatura": _miniatura(datos)})


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def galeria(request):
    """GET: flujos publicados por la comunidad (?q=, ?industria=). POST {flujo, titulo, descripcion, industria, mostrar_autor}: publicar."""
    if request.method == "GET":
        qs = Publicacion.objects.filter(retirada__isnull=True)
        q = (request.query_params.get("q") or "").strip()
        if q:
            qs = qs.filter(models.Q(titulo__icontains=q) | models.Q(descripcion__icontains=q) | models.Q(industria__icontains=q))
        if request.query_params.get("industria"):
            qs = qs.filter(industria__iexact=request.query_params["industria"])
        org = getattr(request, "organization", None)
        out = []
        for p in qs[:200]:
            p._org_actual = org
            out.append(_json(p))
        return Response(out)
    sin_agentes(request, "publicar en la comunidad")
    f, err = _flujo_editable(request, request.data.get("flujo"))
    if err:
        return err
    titulo = " ".join((request.data.get("titulo") or "").split())[:160]
    if not titulo:
        return Response({"titulo": "Ponle un título."}, status=400)
    datos, hallazgos, _ = anonimizar(f)
    sens, h2 = _sensibles(f.organization), set()
    p = Publicacion.objects.create(
        organization=f.organization, flujo_origen=f, publicado_por=request.user, titulo=limpiar(titulo, sens, h2),
        descripcion=limpiar((request.data.get("descripcion") or "").strip()[:2000], sens, h2),
        industria=(request.data.get("industria") or "").strip()[:60],
        autor=(request.user.get_full_name() or "")[:120] if request.data.get("mostrar_autor") else "",
        contenido=datos, pasos=sum(1 for n in datos["nodos"] if n["tipo"] not in ("inicio", "fin")))
    audit.log("flujo_publicado_comunidad", f, user=request.user, object_repr=p.titulo, changes={"reemplazos": hallazgos})
    p._org_actual = f.organization
    return Response(_json(p), status=201)


@api_view(["GET", "DELETE"])
@permission_classes([IsAuthenticated])
def publicacion(request, pk):
    p = Publicacion.objects.filter(pk=pk, retirada__isnull=True).first()
    if not p:
        return Response({"detail": "Esa publicación no existe o ya se retiró."}, status=404)
    org = getattr(request, "organization", None)
    if request.method == "DELETE":
        sin_agentes(request, "retirar publicaciones")
        if not org or p.organization_id != org.pk or not has_role(request.user, Role.OWNER):
            return Response({"detail": "Solo la empresa que lo publicó lo retira (dueño o administrador)."}, status=403)
        p.retirada = timezone.now()
        p.save(update_fields=["retirada", "updated_at"])
        audit.log("publicacion_retirada", p, user=request.user, object_repr=p.titulo)
        return Response(status=204)
    p._org_actual = org
    return Response(_json(p, detalle=True))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def duplicar(request, pk):
    """Crea en mi empresa un flujo nuevo (borrador) con el contenido de la publicación."""
    if not has_role(request.user, Role.EDITOR):
        return Response({"detail": "Necesitas rol de editor para duplicar."}, status=403)
    p = Publicacion.objects.filter(pk=pk, retirada__isnull=True).first()
    if not p:
        return Response({"detail": "Esa publicación no existe o ya se retiró."}, status=404)
    d = p.contenido
    with transaction.atomic():
        f = Flujo.objects.create(nombre=p.titulo[:160], descripcion=d.get("descripcion") or p.descripcion, unidad_tiempo=d.get("unidad_tiempo") or "min",
                                 creado_por=request.user, **{k: d.get(k) or "" for k in CAMPOS_FICHA if k != "descripcion"})
        cars = [Carril.objects.create(flujo=f, nombre=(c["nombre"] or "Área")[:120], orden=c["i"], y=c["y"], alto=c["alto"]) for c in d.get("carriles", [])]
        ns = []
        for n in d.get("nodos", []):
            campos = {k: n.get(k) for k in CAMPOS_PASO if k in n}
            if campos.get("tipo") not in analisis.PASOS:
                campos["tipo"] = "paso"
            for k in ("texto", "detalle", "responsable", "valor", "medio"):
                campos[k] = (campos.get(k) or "")
            ns.append(Nodo.objects.create(flujo=f, carril=cars[n["carril"]] if n.get("carril") is not None and n["carril"] < len(cars) else None, **campos))
        for c in d.get("conexiones", []):
            if c["o"] < len(ns) and c["d"] < len(ns):
                Conexion.objects.create(flujo=f, origen=ns[c["o"]], destino=ns[c["d"]], etiqueta=c.get("etiqueta") or "",
                                        tipo=c.get("tipo") or "normal", forma=c.get("forma") or "ortogonal")
        Publicacion.objects.filter(pk=p.pk).update(duplicados=models.F("duplicados") + 1)
    analisis.encarrilar(f)
    audit.log("flujo_duplicado_comunidad", f, user=request.user, object_repr=f.nombre, changes={"publicacion": p.id})
    return Response({"id": f.id}, status=201)
