from rest_framework import serializers

from apps.accounts.serializers import MiembroField

from .models import Carril, Conexion, Departamento, Flujo, FlujoRevision, Nodo, normalizar_valor


class NodoSerializer(serializers.ModelSerializer):
    class Meta:
        model = Nodo
        fields = ["id", "flujo", "tipo", "texto", "detalle", "responsable", "x", "y", "ancho", "alto", "color", "sobre",
                  "carril", "tiempo_trabajo", "tiempo_espera", "valor", "medio", "manual", "folio", "cuello_botella", "resultado", "severidad", "accion", "estado", "fecha_compromiso", "resuelto_en", "subflujo",
                  "categoria", "beneficio", "origen", "reportado_por_nombre", "revision_reportada", "fotos", "subflujo_codigo",
                  "creado_por_nombre", "resuelto_por_nombre", "archivo_url", "it_dx", "it_dy",
                  "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at", "resuelto_en", "folio", "origen", "revision_reportada"]

    reportado_por_nombre = serializers.SerializerMethodField()
    subflujo_codigo = serializers.SerializerMethodField()
    archivo_url = serializers.SerializerMethodField()

    def get_archivo_url(self, obj):
        from django.conf import settings

        return f"{settings.BASE_PATH}/api/v1/media/{obj.archivo.name}" if obj.archivo else None
    creado_por_nombre = serializers.SerializerMethodField()
    resuelto_por_nombre = serializers.SerializerMethodField()

    def get_creado_por_nombre(self, obj):
        u = obj.creado_por or obj.reportado_por
        return (u.get_full_name() or u.username) if u else None

    def get_resuelto_por_nombre(self, obj):
        u = obj.resuelto_por
        return (u.get_full_name() or u.username) if u else None

    def get_subflujo_codigo(self, obj):
        return obj.subflujo.codigo_efectivo if obj.subflujo_id and obj.subflujo else None
    fotos = serializers.SerializerMethodField()

    def get_reportado_por_nombre(self, obj):
        u = obj.reportado_por
        return (u.get_full_name() or u.username) if u else None

    def get_fotos(self, obj):
        from django.conf import settings

        return [{"id": f.id, "url": f"{settings.BASE_PATH}/api/v1/media/{(f.video or f.imagen).name}", "tipo": "video" if f.video else "foto",
                 "despues": f.despues} for f in obj.fotos.all()]

    def to_internal_value(self, data):
        if hasattr(data, "get") and data.get("valor"):
            data = {**data, "valor": normalizar_valor(data["valor"])}
        return super().to_internal_value(data)

    def validate(self, data):
        flujo = data.get("flujo") or getattr(self.instance, "flujo", None)
        sobre = data.get("sobre")
        if sobre is not None and sobre.flujo_id != flujo.id:
            raise serializers.ValidationError({"sobre": "Debe ser un paso del mismo flujo."})
        carril = data.get("carril")
        if carril is not None and carril.flujo_id != flujo.id:
            raise serializers.ValidationError({"carril": "Debe ser un carril del mismo flujo."})
        if self.instance is not None and "flujo" in data and data["flujo"].id != self.instance.flujo_id:
            raise serializers.ValidationError({"flujo": "No se puede mover una pieza a otro flujo."})
        return data

    def update(self, instance, validated_data):
        # Guarda solo los campos que cambiaron: dos cambios casi simultáneos (p. ej. fecha y estado de un problema)
        # no se pisan entre sí.
        for k, v in validated_data.items():
            setattr(instance, k, v)
        instance.save(update_fields=[*validated_data.keys(), "updated_at"])
        return instance


class ConexionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Conexion
        fields = ["id", "flujo", "origen", "destino", "etiqueta", "tipo", "forma", "created_at"]
        read_only_fields = ["created_at"]

    def validate(self, data):
        flujo = data.get("flujo") or getattr(self.instance, "flujo", None)
        for campo in ("origen", "destino"):
            n = data.get(campo) or getattr(self.instance, campo, None)
            if n is not None and n.flujo_id != flujo.id:
                raise serializers.ValidationError({campo: "Debe ser una pieza del mismo flujo."})
        if data.get("origen") and data.get("origen") == data.get("destino"):
            raise serializers.ValidationError({"destino": "Una pieza no puede conectarse consigo misma."})
        return data


class CarrilSerializer(serializers.ModelSerializer):
    class Meta:
        model = Carril
        fields = ["id", "flujo", "nombre", "orden", "y", "alto"]


ORGANIZACION = ["departamento", "departamento_info", "categoria", "proyecto", "responsable", "responsable_nombre", "creado_por_id",
                "estado", "vencido", "puede_editar"]


class DepartamentoSerializer(serializers.ModelSerializer):
    editores = MiembroField(many=True, required=False)
    responsable = MiembroField(allow_null=True, required=False)
    abreviatura = serializers.CharField(read_only=True)
    flujos = serializers.SerializerMethodField()

    class Meta:
        model = Departamento
        fields = ["id", "nombre", "codigo", "color", "orden", "responsable", "editores", "abreviatura", "flujos"]

    def get_flujos(self, obj):
        return getattr(obj, "n_flujos", None)

    def validate_nombre(self, v):
        v = " ".join((v or "").split())
        if not v:
            raise serializers.ValidationError("Escribe el nombre del departamento.")
        if Departamento.objects.filter(nombre__iexact=v).exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError("Ya existe un departamento con ese nombre.")
        return v

    def validate_codigo(self, v):
        v = (v or "").strip().upper()
        if v and not v.isalnum():
            raise serializers.ValidationError("Usa solo letras y números, p. ej. PRD.")
        return v

    def validate_color(self, v):
        import re

        if not re.fullmatch(r"#[0-9a-fA-F]{6}", v or ""):
            raise serializers.ValidationError("Color en formato #RRGGBB.")
        return v


class FlujoSerializer(serializers.ModelSerializer):
    carriles = CarrilSerializer(many=True, read_only=True)
    nodos = NodoSerializer(many=True, read_only=True)
    conexiones = ConexionSerializer(many=True, read_only=True)
    problemas_abiertos = serializers.SerializerMethodField()

    class Meta:
        model = Flujo
        fields = ["id", "nombre", "descripcion", "area", "unidad_tiempo", "created_at", "updated_at", "carriles", "nodos", "conexiones",
                  "problemas_abiertos", "codigo_efectivo", "revision_vigente", "padre", "ruta", *Flujo.FICHA, *ORGANIZACION]
        read_only_fields = ["created_at", "updated_at", "padre"]

    responsable = MiembroField(allow_null=True, required=False)
    departamento_info = serializers.SerializerMethodField()
    responsable_nombre = serializers.SerializerMethodField()
    creado_por_id = serializers.IntegerField(read_only=True)
    estado = serializers.SerializerMethodField()
    vencido = serializers.SerializerMethodField()
    puede_editar = serializers.SerializerMethodField()

    def get_departamento_info(self, obj):
        d = obj.departamento if obj.departamento_id else None
        return {"id": d.id, "nombre": d.nombre, "color": d.color, "abreviatura": d.abreviatura} if d else None

    def get_responsable_nombre(self, obj):
        u = obj.responsable if obj.responsable_id else None
        return (u.get_full_name() or u.username) if u else ""

    def get_estado(self, obj):
        """Oficial si tiene versión aprobada; «en_revision» si espera firma; si no, borrador (calculado, nunca a mano)."""
        revs = list(obj.revisiones.all())
        if any(r.estado == FlujoRevision.Estado.EN_REVISION for r in revs):
            return "en_revision"
        return "oficial" if any(r.estado == FlujoRevision.Estado.APROBADA for r in revs) else "borrador"

    def get_vencido(self, obj):
        from django.utils import timezone

        r = next((x for x in obj.revisiones.all() if x.estado == FlujoRevision.Estado.APROBADA), None)
        return bool(r and r.proxima_revision and r.proxima_revision < timezone.localdate())

    def get_puede_editar(self, obj):
        from .permisos import puede_editar

        req = self.context.get("request")
        return bool(req and puede_editar(req.user, obj))

    def validate(self, attrs):
        dep = attrs.get("departamento")
        if dep is not None:
            attrs["area"] = dep.nombre  # el área (y el código PRO-XXX) sale del departamento
        return attrs

    ruta = serializers.SerializerMethodField()

    def get_ruta(self, obj):
        from .subprocesos import ruta

        return ruta(obj) if obj.padre_id else []

    codigo_efectivo = serializers.CharField(read_only=True)
    revision_vigente = serializers.SerializerMethodField()

    def get_revision_vigente(self, obj):
        r = next((x for x in obj.revisiones.all() if x.estado == FlujoRevision.Estado.APROBADA), None)  # usa el prefetch
        return {"numero": r.numero, "vigente_desde": r.vigente_desde, "proxima_revision": r.proxima_revision} if r else None

    def validate_codigo(self, v):
        v = (v or "").strip().upper()
        if v and Flujo.objects.filter(codigo=v).exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError("Ya hay otro flujo con ese código.")
        return v

    def get_problemas_abiertos(self, obj):
        # usa la lista ya cargada (prefetch) y no cuenta los resueltos
        return sum(1 for n in obj.nodos.all() if n.tipo == Nodo.Tipo.PROBLEMA and n.estado != "resuelto")


class FlujoResumenSerializer(FlujoSerializer):
    miniatura = serializers.SerializerMethodField()
    pasos = serializers.SerializerMethodField()

    class Meta(FlujoSerializer.Meta):
        fields = ["id", "nombre", "descripcion", "area", "created_at", "updated_at", "problemas_abiertos", "pasos", "miniatura",
                  "codigo_efectivo", "revision_vigente", "padre", *ORGANIZACION]

    def get_pasos(self, obj):
        return sum(1 for n in obj.nodos.all() if n.tipo not in ("problema", "documento", "nota", "kaizen"))

    def get_miniatura(self, obj):
        """Lo mínimo para dibujar una miniatura: piezas (x, y, tipo), flechas y bandas."""
        ns = list(obj.nodos.all())[:150]
        idx = {n.id: i for i, n in enumerate(ns)}
        return {"n": [[round(n.x), round(n.y), n.tipo] for n in ns],
                "c": [[idx[c.origen_id], idx[c.destino_id]] for c in obj.conexiones.all() if c.origen_id in idx and c.destino_id in idx][:200],
                "b": [[round(c.y), round(c.alto)] for c in obj.carriles.all()]}


def _persona(u):
    return {"id": u.id, "nombre": u.get_full_name() or u.username} if u else None


class FlujoRevisionSerializer(serializers.ModelSerializer):
    elaborado_por = serializers.SerializerMethodField()
    revisado_por = serializers.SerializerMethodField()
    aprobado_por = serializers.SerializerMethodField()
    estado_nombre = serializers.CharField(source="get_estado_display", read_only=True)

    class Meta:
        model = FlujoRevision
        fields = ["id", "flujo", "numero", "estado", "estado_nombre", "descripcion_cambio", "elaborado_por", "created_at",
                  "revisado_por", "revisado_en", "aprobado_por", "aprobado_en", "comentario", "vigente_desde", "proxima_revision",
                  "reemplazada_en", "huella"]
        read_only_fields = fields

    def get_elaborado_por(self, o): return _persona(o.elaborado_por)
    def get_revisado_por(self, o): return _persona(o.revisado_por)
    def get_aprobado_por(self, o): return _persona(o.aprobado_por)


class FlujoRevisionDetalleSerializer(FlujoRevisionSerializer):
    class Meta(FlujoRevisionSerializer.Meta):
        fields = [*FlujoRevisionSerializer.Meta.fields, "contenido"]
        read_only_fields = fields
