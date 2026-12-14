"""Quién tiene abierto el flujo ahora (presencia en vivo). Cada pantalla abierta avisa cada ~15 s; se muestra a quien avisó
en los últimos 40 s. Vive en la caché compartida (no en la base): es efímero por diseño."""
import time

from django.core.cache import cache
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import Role, has_role

from .models import Flujo

VIVO = 40


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def presencia(request, fid):
    if not has_role(request.user, Role.VIEWER):
        return Response({"detail": "Necesitas acceso de lectura."}, status=403)
    if not Flujo.objects.filter(pk=fid).exists():  # filtrado por empresa: no se puede espiar un flujo ajeno
        return Response({"detail": "Ese flujo no existe."}, status=404)
    llave = f"presencia:{fid}"
    ahora = time.time()
    modo = request.data.get("modo") if request.data.get("modo") in ("viendo", "editando", "recorrido") else "viendo"
    hay = {k: v for k, v in (cache.get(llave) or {}).items() if ahora - v["t"] < VIVO}
    hay[str(request.user.pk)] = {"t": ahora, "nombre": request.user.get_full_name() or request.user.username.split("@")[0], "modo": modo}
    cache.set(llave, hay, VIVO * 3)
    otros = [{"id": int(k), "nombre": v["nombre"], "modo": v["modo"]} for k, v in hay.items() if k != str(request.user.pk)]
    return Response({"otros": sorted(otros, key=lambda x: x["nombre"].lower())})
