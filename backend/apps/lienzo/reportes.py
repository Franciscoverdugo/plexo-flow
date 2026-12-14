"""Reporte desde el piso: el QR de cada paso abre un formulario de 3 toques (Problema o Mejora).

- Un problema crea una anotación «problema» sobre el paso (folio REG-PA); una mejora crea un «kaizen» (folio KZ).
- Queda ligado a la revisión vigente del flujo y a quien reportó; hasta 3 fotos, re-codificadas en JPEG sin metadatos.
- Avisa en la app (campana) a dueños de proceso y administradores, y por correo cuando hay SMTP configurado.
- El rol «Solo reporta» puede usar solo estas vistas: ver el paso, reportar y ver sus propios reportes.
"""
import io
import logging

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from django.http import Http404, HttpResponse
from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import Role, has_role
from apps.audit import service as audit

from . import analisis
from .models import Aviso, Conexion, Flujo, FlujoRevision, Nodo, ReporteFoto

log = logging.getLogger(__name__)

MAX_FOTOS = 3
MAX_BYTES = 12 * 1024 * 1024  # foto de teléfono sin comprimir; se reduce al guardarla
LADO_MAX = 1600
SEVERIDAD = {"alta": 5, "media": 3, "baja": 1}  # 3 botones; se guarda en la escala 1–5 que ya usa el lienzo
NOMBRE_SEV = {"alta": "Crítica", "media": "Media", "baja": "Baja"}


def nivel(sev):
    """Escala 1–5 → 3 niveles (los reportes viejos de 1–5 se leen así): 4–5 alta, 3 media, 1–2 baja."""
    if not sev:
        return None
    return "alta" if sev >= 4 else "media" if sev == 3 else "baja"


def _puede_reportar(user):
    return has_role(user, Role.REPORTA)


def _paso(pid):
    try:
        n = Nodo.objects.select_related("flujo", "carril").get(pk=pid)
    except (Nodo.DoesNotExist, ValueError, Exception):
        raise Http404("Ese paso no existe en tu empresa.")
    if n.tipo not in analisis.PASOS:
        raise Http404("Ese código no es de un paso del proceso.")
    return n


def _vigente(flujo):
    return FlujoRevision.objects.filter(flujo=flujo, estado=FlujoRevision.Estado.APROBADA).order_by("-numero").first()


def _url(ruta):
    return settings.PUBLIC_URL.rstrip("/") + ruta


def _foto_url(f):
    return f"{settings.BASE_PATH}/api/v1/media/{(f.video or f.imagen).name}"


def _es_despues(request):
    return str(request.data.get("despues", "")).lower() in ("1", "true", "si", "sí")


def _lista_fotos(n):
    return [{"id": f.id, "url": _foto_url(f), "tipo": "video" if f.video else "foto", "despues": f.despues} for f in n.fotos.all()]


def resumen(n, numeros=None):
    """Un reporte como lo ven la bandeja, «Mis reportes» y el lienzo."""
    paso = n.sobre
    if numeros is None and paso is not None:
        numeros = analisis.numerar(list(Nodo.objects.filter(flujo_id=n.flujo_id)), list(Conexion.objects.filter(flujo_id=n.flujo_id)))
    return {
        "id": str(n.id), "tipo": "mejora" if n.tipo == Nodo.Tipo.KAIZEN else "problema", "folio": n.folio,
        "texto": n.texto, "detalle": n.detalle, "categoria": n.categoria, "categoria_nombre": n.get_categoria_display() if n.categoria else "",
        "beneficio": n.beneficio, "severidad": n.severidad, "nivel": nivel(n.severidad), "estado": n.estado or "abierto",
        "accion": n.accion, "resultado": n.resultado, "responsable": n.responsable,
        "fecha_compromiso": n.fecha_compromiso, "resuelto_en": n.resuelto_en, "created_at": n.created_at, "origen": n.origen or "lienzo",
        "reportado_por": (n.reportado_por.get_full_name() or n.reportado_por.username) if n.reportado_por else None,
        "revision": n.revision_reportada, "confirmado": n.confirmado,
        "flujo": n.flujo_id, "flujo_nombre": n.flujo.nombre, "flujo_codigo": n.flujo.codigo_efectivo,
        "paso": {"id": str(paso.id), "texto": paso.texto, "numero": (numeros or {}).get(paso.id),
                 "carril": paso.carril.nombre if paso.carril else None} if paso else None,
        "fotos": [{"id": f.id, "url": _foto_url(f), "tipo": "video" if f.video else "foto"} for f in n.fotos.all()],
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def paso(request, pid):
    """Lo que ve el operador al escanear el QR: el paso, su número, su área y la revisión vigente del flujo."""
    if not _puede_reportar(request.user):
        return Response({"detail": "No tienes acceso a esta empresa."}, status=403)
    n = _paso(pid)
    f = n.flujo
    numeros = analisis.numerar(list(f.nodos.all()), list(f.conexiones.all()))
    rev = _vigente(f)
    return Response({
        "id": str(n.id), "texto": n.texto, "detalle": n.detalle, "numero": numeros.get(n.id), "tipo": n.tipo,
        "carril": n.carril.nombre if n.carril else None, "responsable": n.responsable, "valor": n.valor,
        "tiempo_trabajo": n.tiempo_trabajo, "manual": n.manual, "unidad_tiempo": f.unidad_tiempo,
        "flujo": {"id": f.id, "nombre": f.nombre, "codigo": f.codigo_efectivo},
        "revision": {"numero": rev.numero, "vigente_desde": rev.vigente_desde} if rev else None,
        "abiertos": {
            "problemas": n.anotaciones.filter(tipo=Nodo.Tipo.PROBLEMA).exclude(estado="resuelto").count(),
            "mejoras": n.anotaciones.filter(tipo=Nodo.Tipo.KAIZEN).exclude(estado="resuelto").count(),
        },
    })


MAX_PIXELES = 40_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELES * 2  # además del límite propio, Pillow rechaza lo descomunal


def _guardar_fotos(nodo, archivos, despues=False):
    for a in archivos:
        img = Image.open(a)
        img.draft("RGB", (LADO_MAX, LADO_MAX))  # JPEG: decodifica ya reducida (menos memoria)
        img = ImageOps.exif_transpose(img)  # respeta la orientación del teléfono y descarta los metadatos (GPS, equipo)
        img = img.convert("RGB")
        img.thumbnail((LADO_MAX, LADO_MAX))
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=82, optimize=True)
        ReporteFoto.objects.create(nodo=nodo, despues=despues, imagen=ContentFile(buf.getvalue(), name=f"{nodo.folio or nodo.id}.jpg"))


def _validar_fotos(archivos):
    if len(archivos) > MAX_FOTOS:
        return f"Máximo {MAX_FOTOS} fotos por reporte."
    for a in archivos:
        if a.size > MAX_BYTES:
            return "Una foto pesa más de 12 MB."
        try:
            im = Image.open(a)
            if im.width * im.height > MAX_PIXELES:  # una «bomba» de pixeles tumbaría el servidor al decodificarla
                return "Una foto es demasiado grande (máximo 40 megapixeles)."
            im.verify()
        except (UnidentifiedImageError, Exception):
            return "Uno de los archivos no es una foto válida."
        a.seek(0)
    return None


def _destinatarios(nodo, quien):
    from apps.orgs.models import Membership

    org = nodo.flujo.organization
    ids = set(Membership.objects.filter(organization=org, role__in=[Role.OWNER, Role.ADMIN]).values_list("user_id", flat=True))
    if nodo.flujo.creado_por_id:
        ids.add(nodo.flujo.creado_por_id)
    ids.discard(quien.id)
    from django.contrib.auth import get_user_model

    return list(get_user_model().objects.filter(id__in=ids, is_active=True))


def avisar(nodo, texto, usuarios, enlace):
    org = nodo.flujo.organization
    Aviso.all_objects.bulk_create([Aviso(organization=org, usuario=u, texto=texto[:300], enlace=enlace, nodo=nodo) for u in usuarios])
    if settings.EMAIL_HOST:  # correo solo con envío real configurado
        correos = [u.email for u in usuarios if u.email]
        if correos:
            try:
                send_mail(f"Plexo Flow · {texto[:90]}", f"{texto}\n\nÁbrelo aquí: {_url(enlace)}", settings.DEFAULT_FROM_EMAIL, correos, fail_silently=False)
            except Exception:  # el aviso en la app ya quedó; el correo no debe tumbar el reporte
                log.exception("No se pudo enviar el aviso por correo")


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def reportar(request):
    """multipart: paso, tipo (problema|mejora), texto, categoria, severidad (alta|media|baja), beneficio, fotos (hasta 3)."""
    if not _puede_reportar(request.user):
        return Response({"detail": "No tienes acceso a esta empresa."}, status=403)
    d = request.data
    s = _paso(d.get("paso"))
    tipo = d.get("tipo")
    if tipo not in ("problema", "mejora"):
        return Response({"tipo": "Elige Problema o Mejora."}, status=400)
    texto = (d.get("texto") or "").strip()
    categoria = d.get("categoria") or ""
    validas = dict(Nodo._meta.get_field("categoria").choices)
    if tipo == "problema":
        if categoria not in validas:
            return Response({"categoria": "Elige qué pasó."}, status=400)
        if d.get("severidad") not in SEVERIDAD:
            return Response({"severidad": "Elige qué tan grave es."}, status=400)
        texto = texto or validas[categoria]
    elif not texto:
        return Response({"texto": "Cuéntanos tu idea."}, status=400)
    beneficio = d.get("beneficio") or ""
    if beneficio and beneficio not in ("tiempo", "calidad", "seguridad"):
        beneficio = ""
    archivos = request.FILES.getlist("fotos")
    error = _validar_fotos(archivos)
    if error:
        return Response({"fotos": error}, status=400)
    rev = _vigente(s.flujo)
    titulo = texto.splitlines()[0][:300]
    with transaction.atomic():
        # se apila como en acomodar(): problemas arriba del paso; kaizen, documentos y notas abajo
        hermanas = s.anotaciones.filter(tipo=Nodo.Tipo.PROBLEMA) if tipo == "problema" else s.anotaciones.exclude(tipo=Nodo.Tipo.PROBLEMA)
        k = hermanas.exclude(tipo__in=list(analisis.PASOS)).count()
        w, h = analisis.medida(s.tipo)
        n = Nodo(
            flujo=s.flujo, sobre=s, carril=s.carril, tipo=Nodo.Tipo.PROBLEMA if tipo == "problema" else Nodo.Tipo.KAIZEN,
            texto=titulo, detalle=texto if texto != titulo else "", categoria=categoria if tipo == "problema" else "",
            severidad=SEVERIDAD[d["severidad"]] if tipo == "problema" else None, beneficio=beneficio if tipo == "mejora" else "",
            origen="piso", reportado_por=request.user, revision_reportada=rev.numero if rev else None,
            x=s.x + 8, y=(s.y - 62 - 60 * k) if tipo == "problema" else (s.y + h + 6 + 60 * k),
        )
        n.save()
        _guardar_fotos(n, archivos)
        Flujo.objects.filter(pk=s.flujo_id).update(updated_at=n.updated_at)
    audit.log("reporte_piso", n, user=request.user, object_repr=f"{n.folio} · {titulo}")
    quien = request.user.get_full_name() or request.user.username
    num = analisis.numerar(list(s.flujo.nodos.all()), list(s.flujo.conexiones.all())).get(s.id)
    lugar = f"paso {num:02d} «{s.texto}»" if num else f"«{s.texto}»"
    if tipo == "problema":
        aviso = f"{NOMBRE_SEV[d['severidad']]} · {n.folio}: {titulo} — {lugar} de {s.flujo.nombre} (reportó {quien})"
    else:
        aviso = f"Mejora {n.folio}: {titulo} — {lugar} de {s.flujo.nombre} (propuso {quien})"
    destinatarios = _destinatarios(n, request.user)
    avisar(n, aviso, destinatarios, f"/flujo/{s.flujo_id}?vista=lienzo&paso={n.id}")
    return Response({**resumen(n), "avisados": [u.get_full_name() or u.username for u in destinatarios][:3]}, status=201)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def mios(request):
    """Mis reportes (problemas y mejoras que yo envié desde el piso), los más nuevos primero."""
    if not _puede_reportar(request.user):
        return Response({"detail": "No tienes acceso a esta empresa."}, status=403)
    qs = (Nodo.objects.filter(reportado_por=request.user, tipo__in=[Nodo.Tipo.PROBLEMA, Nodo.Tipo.KAIZEN])
          .select_related("flujo", "sobre", "sobre__carril", "reportado_por").prefetch_related("fotos").order_by("-created_at")[:100])
    return Response([resumen(n) for n in qs])


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def qr(request, pid):
    """Código QR (SVG) del paso: abre el reporte rápido de ese paso. Para imprimir y pegar en la estación."""
    import segno

    if not has_role(request.user, Role.VIEWER):
        return Response({"detail": "Necesitas acceso de lectura."}, status=403)
    n = _paso(pid)
    buf = io.BytesIO()
    segno.make(_url(f"/reportar/{n.id}"), error="m").save(buf, kind="svg", scale=4, border=2, xmldecl=False, svgns=True)
    resp = HttpResponse(buf.getvalue(), content_type="image/svg+xml")
    resp["Cache-Control"] = "private, max-age=3600"
    resp["X-Content-Type-Options"] = "nosniff"
    return resp


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def avisos(request):
    """GET: mis avisos (30 más nuevos) y cuántos no he leído. POST {"ids": [...]} o {"todos": true}: marcarlos leídos."""
    mios_qs = Aviso.objects.filter(usuario=request.user)
    if request.method == "POST":
        q = mios_qs.filter(leido=False)
        if not request.data.get("todos"):
            q = q.filter(id__in=request.data.get("ids") or [])
        return Response({"marcados": q.update(leido=True)})
    return Response({
        "sin_leer": mios_qs.filter(leido=False).count(),
        "avisos": [{"id": a.id, "texto": a.texto, "enlace": a.enlace, "leido": a.leido, "created_at": a.created_at} for a in mios_qs[:30]],
    })



# ---------------------------------------------------------------- fotos del paso (fase 1: documentar en el recorrido)
@api_view(["POST"])
@permission_classes([IsAuthenticated])
def fotos_paso(request, pid):
    """Agrega fotos a cualquier pieza (hasta 3 en total). Calidad, editor o más. La primera sale en la hoja de proceso."""
    if not has_role(request.user, Role.CALIDAD):
        return Response({"detail": "Necesitas rol de Calidad o de editor."}, status=403)
    try:
        n = Nodo.objects.select_related("flujo").get(pk=pid)
    except (Nodo.DoesNotExist, ValueError, Exception):
        return Response({"detail": "Esa pieza no existe."}, status=404)
    archivos = request.FILES.getlist("fotos")
    if not archivos:
        return Response({"fotos": "Elige una foto."}, status=400)
    despues = _es_despues(request)  # antes y después tienen cada uno su límite de 3
    if n.fotos.filter(video="", despues=despues).count() + len(archivos) > MAX_FOTOS:
        return Response({"fotos": f"Máximo {MAX_FOTOS} fotos" + (" del después." if despues else " por paso.")}, status=400)
    error = _validar_fotos(archivos)
    if error:
        return Response({"fotos": error}, status=400)
    _guardar_fotos(n, archivos, despues)
    Flujo.objects.filter(pk=n.flujo_id).update(updated_at=n.updated_at)
    return Response(_lista_fotos(n), status=201)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def foto_borrar(request, fid):
    if not has_role(request.user, Role.CALIDAD):
        return Response({"detail": "Necesitas rol de Calidad o de editor."}, status=403)
    f = ReporteFoto.objects.select_related("nodo").filter(pk=fid).first()
    if not f:
        return Response(status=404)
    if f.nodo.estado == "resuelto" and f.nodo.tipo in ("problema", "kaizen"):
        return Response({"detail": "Es evidencia de un finding cerrado: para quitarla, primero reábrelo."}, status=400)
    audit.log("evidencia_borrada", f.nodo.flujo, user=request.user, object_repr=f"{f.nodo.folio or f.nodo.texto} · {'video' if f.video else 'foto'}",
              changes={"archivo": (f.video or f.imagen).name, "despues": f.despues})
    (f.video or f.imagen).delete(save=False)
    f.delete()
    return Response(status=204)


MAX_VIDEO = 50 * 1024 * 1024


def _es_video(a):
    """MP4/MOV (caja «ftyp» en el byte 4) o WebM (cabecera EBML). No se confía en el nombre ni en el tipo que manda el navegador."""
    cab = a.read(12)
    a.seek(0)
    if cab[4:8] == b"ftyp":
        return ".mov" if cab[8:10] == b"qt" else ".mp4"
    if cab[:4] == b"\x1a\x45\xdf\xa3":
        return ".webm"
    return None


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def video_paso(request, pid):
    """Un video por problema, Kaizen o paso: hasta 50 MB (la app limita a 60 s antes de subirlo). Calidad, editor o más."""
    if not has_role(request.user, Role.CALIDAD):
        return Response({"detail": "Necesitas rol de Calidad o de editor."}, status=403)
    try:
        n = Nodo.objects.get(pk=pid)
    except (Nodo.DoesNotExist, ValueError, Exception):
        return Response({"detail": "Esa pieza no existe."}, status=404)
    a = request.FILES.get("video")
    if not a:
        return Response({"video": "Elige un video."}, status=400)
    if a.size > MAX_VIDEO:
        return Response({"video": "El video pesa más de 50 MB. Grábalo más corto (máximo 60 segundos)."}, status=400)
    ext = _es_video(a)
    if not ext:
        return Response({"video": "Usa un video MP4, MOV o WebM."}, status=400)
    despues = _es_despues(request)
    if n.fotos.exclude(video="").filter(despues=despues).exists():
        return Response({"video": "Ya tiene un video. Quítalo para subir otro."}, status=400)
    from django.core.files import File

    ReporteFoto.objects.create(nodo=n, despues=despues, video=File(a, name=f"{n.folio or n.id}{ext}"))
    Flujo.objects.filter(pk=n.flujo_id).update(updated_at=n.updated_at)
    return Response(_lista_fotos(n), status=201)


UNIDAD_MIN = {"min": 1, "h": 60, "d": 1440}


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def recorrido_paso(request, fid):
    """Modo recorrido: {carril, texto, tipo, tiempo_min, valor, anterior?} crea el paso en la siguiente columna libre de la
    cuadrícula, dentro de su área, conectado al anterior (el último del recorrido o, si no se indica, el último del flujo)."""
    from .models import Carril
    from .permisos import puede_recorrer

    f = Flujo.objects.filter(pk=fid).first()
    if not f:
        return Response({"detail": "Ese flujo no existe."}, status=404)
    if not puede_recorrer(request.user, f):
        return Response({"detail": "Necesitas rol de Calidad o de editor de este flujo."}, status=403)
    d = request.data
    texto = (d.get("texto") or "").strip()[:300]
    if not texto:
        return Response({"texto": "Escribe o dicta qué se hace en este paso."}, status=400)
    tipo = d.get("tipo") or "paso"
    if tipo not in analisis.PASOS:
        return Response({"tipo": "Elige el símbolo del paso."}, status=400)
    if tipo == "inicio" and Nodo.objects.filter(flujo=f, tipo="inicio").exists():
        return Response({"tipo": "El flujo ya tiene inicio."}, status=400)
    carril = Carril.objects.filter(flujo=f, pk=d.get("carril")).first() if d.get("carril") else None
    valor = d.get("valor") or ""
    if valor not in ("", "va", "necesario", "desperdicio"):
        return Response({"valor": "VA, NNVA o NVA."}, status=400)
    tiempo = None
    if d.get("tiempo_min") not in (None, ""):
        try:
            tiempo = round(float(d["tiempo_min"]) / UNIDAD_MIN.get(f.unidad_tiempo, 1), 3)
        except (TypeError, ValueError):
            return Response({"tiempo_min": "Escribe los minutos con número."}, status=400)
    nodos = list(Nodo.objects.filter(flujo=f))
    pasos = [n for n in nodos if n.tipo in analisis.PASOS]
    anterior = next((n for n in pasos if str(n.id) == str(d.get("anterior") or "")), None)
    if anterior is None and not d.get("primero"):
        orden = sorted(pasos, key=lambda n: analisis.numerar(nodos, list(Conexion.objects.filter(flujo=f))).get(n.id, 0))
        sin_fin = [n for n in orden if n.tipo != "fin"]
        anterior = sin_fin[-1] if sin_fin else None
    # siguiente columna libre a la derecha de todo, centrada en la fila 0 de su área
    col = max([int(round((n.x + analisis.medida(n.tipo)[0] / 2 - analisis.X0 - analisis.CELDA / 2) / analisis.COL)) for n in pasos] or [-1]) + 1
    w, h = analisis.medida(tipo)
    y0 = (carril.y + analisis.MARGEN_CARRIL) if carril else (max([c.y + c.alto for c in f.carriles.all()] or [0]) + analisis.MARGEN_CARRIL)
    with transaction.atomic():
        n = Nodo.objects.create(flujo=f, carril=carril, tipo=tipo, texto=texto, valor=valor, tiempo_trabajo=tiempo,
                                responsable=(d.get("responsable") or "")[:120], detalle=(d.get("detalle") or "")[:2000],
                                x=analisis.X0 + col * analisis.COL + analisis.CELDA / 2 - w / 2, y=y0 + analisis.FILA / 2 - h / 2)
        if anterior is not None:
            # si el anterior iba directo al Fin, el Fin ahora va después del paso nuevo
            for c in Conexion.objects.filter(origen=anterior, destino__tipo="fin"):
                if tipo != "fin":
                    c.origen = n
                    c.save(update_fields=["origen", "updated_at"])
            Conexion.objects.create(flujo=f, origen=anterior, destino=n)
        Flujo.objects.filter(pk=f.pk).update(updated_at=n.updated_at)
    audit.log("recorrido_paso", n, user=request.user, object_repr=f"{f.nombre} · {texto}")
    from .subprocesos import sincronizar_padre

    sincronizar_padre(f)
    from .serializers import NodoSerializer

    return Response(NodoSerializer(n).data, status=201)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def reordenar(request, pid):
    """Recorrido: mover un paso a otro lugar del flujo. {despues_de: id del paso que queda antes, carril?: id}.
    Se quita de donde estaba (las flechas que entraban se unen con las que salían) y se inserta después del paso indicado;
    luego se acomoda el flujo en la cuadrícula."""
    from .models import Carril
    from .permisos import puede_recorrer

    n = Nodo.objects.select_related("flujo").filter(pk=pid).first()
    if not n or n.tipo not in analisis.PASOS:
        return Response({"detail": "Ese paso no existe."}, status=404)
    if not puede_recorrer(request.user, n.flujo):
        return Response({"detail": "Necesitas rol de Calidad o de editor de este flujo."}, status=403)
    if n.tipo == "inicio":
        return Response({"detail": "El inicio no se mueve."}, status=400)
    f = n.flujo
    t = Nodo.objects.filter(flujo=f, pk=request.data.get("despues_de")).first() if request.data.get("despues_de") else None
    if t is None or t.pk == n.pk or t.tipo == "fin":
        return Response({"despues_de": "Elige después de qué paso va."}, status=400)
    with transaction.atomic():
        entran = list(Conexion.objects.filter(origen__flujo=f, destino=n).exclude(origen=n))
        salen = list(Conexion.objects.filter(origen=n).exclude(destino=n))
        for e in entran:  # puentear el hueco que deja
            for s_ in salen:
                if e.origen_id != s_.destino_id and not Conexion.objects.filter(origen_id=e.origen_id, destino_id=s_.destino_id).exists():
                    Conexion.objects.create(flujo=f, origen_id=e.origen_id, destino_id=s_.destino_id, etiqueta=e.etiqueta, tipo=e.tipo)
        Conexion.objects.filter(pk__in=[c.pk for c in entran + salen]).delete()
        salen_t = list(Conexion.objects.filter(origen=t).exclude(destino=n))  # lo que salía de t ahora sale de n
        etq = salen_t[0].etiqueta if (salen_t and t.tipo == "decision") else ""
        for c in salen_t:
            if not Conexion.objects.filter(origen=n, destino_id=c.destino_id).exists():
                Conexion.objects.create(flujo=f, origen=n, destino_id=c.destino_id, tipo=c.tipo)
        Conexion.objects.filter(pk__in=[c.pk for c in salen_t]).delete()
        if not Conexion.objects.filter(origen=t, destino=n).exists():
            Conexion.objects.create(flujo=f, origen=t, destino=n, etiqueta=etq)
        if request.data.get("carril"):
            c = Carril.objects.filter(flujo=f, pk=request.data["carril"]).first()
            if c:
                n.carril = c
                n.save(update_fields=["carril", "updated_at"])
        analisis.acomodar(f)
        Flujo.objects.filter(pk=f.pk).update(updated_at=timezone.now())
    audit.log("recorrido_reordenar", n, user=request.user, object_repr=f"{f.nombre} · {n.texto} después de {t.texto}")
    return Response({"ok": True})


@api_view(["POST", "DELETE"])
@permission_classes([IsAuthenticated])
def archivo_documento(request, pid):
    """Nota de documento: adjuntar (POST «archivo», PDF hasta 20 MB) o quitar (DELETE) el documento. Editor o más."""
    if not has_role(request.user, Role.EDITOR):
        return Response({"detail": "Necesitas rol de editor."}, status=403)
    n = Nodo.objects.filter(pk=pid, tipo=Nodo.Tipo.DOCUMENTO).first()
    if not n:
        return Response({"detail": "Esa nota de documento no existe."}, status=404)
    from .permisos import puede_editar

    if not puede_editar(request.user, n.flujo):
        return Response({"detail": "Solo los editores de este flujo cambian sus documentos."}, status=403)
    if request.method == "DELETE":
        if n.archivo:
            n.archivo.delete(save=False)
        n.archivo = ""
        n.save(update_fields=["archivo", "updated_at"])
        return Response(status=204)
    a = request.FILES.get("archivo")
    if not a:
        return Response({"archivo": "Elige un PDF."}, status=400)
    if a.size > 20 * 1024 * 1024:
        return Response({"archivo": "El PDF pesa más de 20 MB."}, status=400)
    if a.read(5) != b"%PDF-":
        return Response({"archivo": "Solo PDF."}, status=400)
    a.seek(0)
    if n.archivo:
        n.archivo.delete(save=False)
    from django.core.files import File

    n.archivo = File(a, name=f"{(n.texto or 'documento')[:40]}.pdf")
    n.save(update_fields=["archivo", "updated_at"])
    return Response({"archivo_url": f"{settings.BASE_PATH}/api/v1/media/{n.archivo.name}"}, status=201)
