import mimetypes
import re
from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404, HttpResponse
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def protected_media(request, path):
    """Uploaded evidence is only for signed-in users (photos can show product or customer data)."""
    root = Path(settings.MEDIA_ROOT).resolve()
    target = (root / path).resolve()
    if root not in target.parents or not target.is_file():
        raise Http404
    # Solo archivos registrados en la empresa activa (los managers ya filtran por empresa).
    from apps.documents.models import DocumentVersion
    from apps.lienzo.models import Nodo, ReporteFoto
    from apps.processes.models import FailurePhoto

    rel = target.relative_to(root).as_posix()
    if not (FailurePhoto.objects.filter(image=rel).exists() or DocumentVersion.objects.filter(file=rel).exists()
            or ReporteFoto.objects.filter(imagen=rel).exists() or ReporteFoto.objects.filter(video=rel).exists()
            or Nodo.objects.filter(archivo=rel).exists()):
        raise Http404
    ctype, _ = mimetypes.guess_type(str(target))
    ctype = ctype or "application/octet-stream"
    tam = target.stat().st_size
    rango = request.META.get("HTTP_RANGE", "")
    m = re.match(r"bytes=(\d*)-(\d*)$", rango.strip())
    if m and (m.group(1) or m.group(2)):  # videos en iPhone: Safari pide el archivo por pedazos
        if m.group(1):
            ini = int(m.group(1))
            fin = min(int(m.group(2)), tam - 1) if m.group(2) else tam - 1
        else:
            ini, fin = max(0, tam - int(m.group(2))), tam - 1
        if ini > fin or ini >= tam:
            r = HttpResponse(status=416)
            r["Content-Range"] = f"bytes */{tam}"
            return r
        with open(target, "rb") as fh:
            fh.seek(ini)
            datos = fh.read(fin - ini + 1)
        r = HttpResponse(datos, status=206, content_type=ctype)
        r["Content-Range"] = f"bytes {ini}-{fin}/{tam}"
        r["Accept-Ranges"] = "bytes"
        r["X-Content-Type-Options"] = "nosniff"
        return r
    resp = FileResponse(open(target, "rb"), content_type=ctype)
    resp["Accept-Ranges"] = "bytes"
    resp["X-Content-Type-Options"] = "nosniff"
    return resp
