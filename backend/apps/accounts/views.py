from datetime import timedelta

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.middleware.csrf import get_token
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle

from apps.audit import service as audit

from .models import Profile, Role
from .permissions import IsAdminRole
from .serializers import MeSerializer, UserBriefSerializer, UserSerializer

User = get_user_model()


class LoginThrottle(SimpleRateThrottle):
    scope = "login"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


@api_view(["GET"])
@permission_classes([AllowAny])
def csrf(request):
    return Response({"csrfToken": get_token(request)})


def _activar_empresa(request, user):
    """Tras iniciar sesión en ESTA petición, el middleware aún no conocía al usuario: fija su empresa aquí."""
    from apps.orgs.context import fijar_empresa
    from apps.orgs.middleware import membresia_activa

    m = membresia_activa(user)
    request.membership, request.organization = m, (m.organization if m else None)
    fijar_empresa(request.organization)  # el middleware la restaura al terminar la petición


@api_view(["GET"])
@permission_classes([AllowAny])
def me(request):
    data = MeSerializer().to_representation(request.user)
    data["guest_mode"] = settings.GUEST_MODE_ENABLED
    data["google_client_id"] = settings.GOOGLE_CLIENT_ID or None
    data["privacy"] = {"controller": settings.PRIVACY_CONTROLLER, "contact": settings.PRIVACY_CONTACT}
    return Response(data)


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([LoginThrottle])
def login_view(request):
    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""
    user_obj = User.objects.filter(username__iexact=username).first()
    profile = Profile.objects.filter(user=user_obj).first() if user_obj else None
    now = timezone.now()
    if profile and profile.locked_until and profile.locked_until > now:
        mins = int((profile.locked_until - now).total_seconds() // 60) + 1
        audit.log("login_blocked", user_obj, user=user_obj, object_repr=username)
        # misma respuesta que una contraseña incorrecta: no revela qué cuentas existen
        return Response({"detail": f"Usuario o contraseña incorrectos. Si fallaste varias veces, espera {mins} min."}, status=400)
    user = authenticate(request, username=user_obj.username if user_obj else username, password=password)
    if user is None:
        if profile:
            profile.failed_logins += 1
            if profile.failed_logins >= settings.LOGIN_MAX_FAILURES:
                profile.locked_until = now + timedelta(minutes=settings.LOGIN_LOCKOUT_MINUTES)
                profile.failed_logins = 0
            profile.save(update_fields=["failed_logins", "locked_until"])
        audit.log("login_failed", None, object_type="User", object_repr=username)
        return Response({"detail": "Usuario o contraseña incorrectos."}, status=status.HTTP_400_BAD_REQUEST)
    login(request, user)
    _activar_empresa(request, user)
    Profile.objects.filter(user=user).update(failed_logins=0, locked_until=None)
    audit.log("login", user, user=user)
    data = MeSerializer().to_representation(user)
    data["guest_mode"] = settings.GUEST_MODE_ENABLED
    return Response(data)


@api_view(["POST"])
@permission_classes([AllowAny])
def logout_view(request):
    if request.user.is_authenticated:
        audit.log("logout", request.user)
    logout(request)
    return Response({"ok": True})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def change_password(request):
    from apps.orgs.auth import sin_agentes

    sin_agentes(request, "cambiar contraseñas")
    user = request.user
    # quien entra solo con Google (sin contraseña) puede fijar una sin «actual»
    if user.has_usable_password() and not user.check_password(request.data.get("current_password") or ""):
        return Response({"detail": "La contraseña actual es incorrecta."}, status=400)
    new = request.data.get("new_password") or ""
    try:
        validate_password(new, user)
    except ValidationError as e:
        return Response({"detail": " ".join(e.messages)}, status=400)
    user.set_password(new)
    user.save()
    update_session_auth_hash(request, user)
    from django.utils import timezone

    from apps.orgs.models import TokenPersonal

    TokenPersonal.objects.filter(user=user, revocado__isnull=True).update(revocado=timezone.now())  # tokens viejos dejan de servir
    audit.log("password_changed", user)
    return Response({"ok": True})


def miembros(request, qs):
    """Usuarios: solo las personas de la empresa activa."""
    org = getattr(request, "organization", None)
    if org is None:
        return qs.none()
    return qs.filter(memberships__organization=org).distinct()


class UserViewSet(viewsets.ModelViewSet):
    """User administration (admins only). Users are deactivated, never deleted, to keep the audit trail."""

    queryset = User.objects.select_related("profile").order_by("username")
    serializer_class = UserSerializer

    def get_queryset(self):
        return miembros(self.request, super().get_queryset())
    permission_classes = [IsAdminRole]
    http_method_names = ["get", "post", "patch"]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            from apps.orgs.auth import sin_agentes

            sin_agentes(request, "administrar usuarios")

    def perform_create(self, serializer):
        user = serializer.save()
        audit.log("user_created", user, changes={"role": self.request.data.get("role", "viewer")})

    def perform_update(self, serializer):
        from .serializers import role_en_empresa

        before = {"role": role_en_empresa(serializer.instance), "is_active": serializer.instance.is_active}
        user = serializer.save()
        after = {"role": role_en_empresa(user), "is_active": user.is_active}
        ch = {k: {"from": str(before[k]), "to": str(after[k])} for k in before if before[k] != after[k]}
        if "password" in self.request.data:
            ch["password"] = {"from": "***", "to": "reset"}
        audit.log("user_updated", user, changes=ch)


class UserDirectoryViewSet(viewsets.ReadOnlyModelViewSet):
    """Active users, for owner/assignee pickers."""

    queryset = User.objects.filter(is_active=True).order_by("first_name", "username")
    serializer_class = UserBriefSerializer

    def get_queryset(self):
        return miembros(self.request, super().get_queryset())
    read_role = Role.VIEWER


@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def idioma(request):
    """{"idioma": "es" | "en" | ""}: idioma de la app y de los documentos de esta persona."""
    v = (request.data.get("idioma") or "").strip().lower()
    if v not in ("", "es", "en"):
        return Response({"idioma": "Usa es o en."}, status=400)
    Profile.objects.filter(user=request.user).update(idioma=v)
    return Response({"idioma": v})
