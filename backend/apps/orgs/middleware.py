from .context import fijar_empresa, restaurar


def membresia_activa(user):
    """La membresía con la que trabaja el usuario: la que eligió (Profile.active_org) o la más antigua."""
    from .models import Membership

    if not user or not user.is_authenticated:
        return None
    ms = Membership.objects.filter(user=user).select_related("organization")
    activa = getattr(getattr(user, "profile", None), "active_org_id", None)
    return (ms.filter(organization_id=activa).first() if activa else None) or ms.first()


class EmpresaMiddleware:
    """Fija la empresa activa para toda la petición. Sin membresía (o anónimo): no se ve ningún dato de empresa."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        m = membresia_activa(getattr(request, "user", None))
        request.membership = m
        request.organization = m.organization if m else None
        token = fijar_empresa(request.organization)
        try:
            return self.get_response(request)
        finally:
            restaurar(token)
