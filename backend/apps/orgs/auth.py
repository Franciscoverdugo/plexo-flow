"""Autenticación de la API con token personal: «Authorization: Bearer plx_…».
Elige la empresa con el encabezado «X-Plexo-Empresa: <id>» (si no, la activa de la persona) y la fija para la petición."""
from django.utils import timezone
from rest_framework import authentication, exceptions

from .context import fijar_empresa
from .models import Membership, TokenPersonal


class TokenPersonalAuthentication(authentication.BaseAuthentication):
    keyword = "Bearer"

    def authenticate(self, request):
        h = authentication.get_authorization_header(request).decode("latin-1")
        if not h.startswith(self.keyword + " " + TokenPersonal.PREFIJO):
            return None
        token = h[len(self.keyword) + 1:].strip()
        t = TokenPersonal.objects.select_related("user").filter(huella=TokenPersonal.huella_de(token), revocado__isnull=True).first()
        if not t or not t.user.is_active:
            raise exceptions.AuthenticationFailed("Token no válido o revocado.")
        ms = Membership.objects.filter(user=t.user).select_related("organization")
        pedida = request.META.get("HTTP_X_PLEXO_EMPRESA")
        if pedida and not str(pedida).isdigit():
            raise exceptions.ParseError("X-Plexo-Empresa debe ser el número de la empresa.")
        if pedida:
            m = ms.filter(organization_id=pedida).first()
            if not m:
                raise exceptions.PermissionDenied("No perteneces a esa empresa.")
        else:
            activa = getattr(getattr(t.user, "profile", None), "active_org_id", None)
            m = (ms.filter(organization_id=activa).first() if activa else None) or ms.first()
        request._request.membership = m
        request._request.organization = m.organization if m else None
        fijar_empresa(request._request.organization)  # el middleware restaura el valor al terminar la petición
        TokenPersonal.objects.filter(pk=t.pk).update(ultimo_uso=timezone.now())
        return (t.user, t)

    def authenticate_header(self, request):
        return self.keyword


def es_agente(request) -> bool:
    """La petición viene de un agente (Claude por MCP u otro programa) con token personal, no de la persona en la app."""
    return isinstance(getattr(request, "auth", None), TokenPersonal)


def sin_agentes(request, que="esto"):
    """Firmar, aprobar, publicar y administrar personas lo hace una persona en la app, nunca un agente con token."""
    if es_agente(request):
        raise exceptions.PermissionDenied(f"Un agente no puede {que}: hazlo tú en Plexo Flow.")
