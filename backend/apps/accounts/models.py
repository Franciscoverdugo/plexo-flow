from django.conf import settings
from django.db import models


class Role(models.TextChoices):
    ADMIN = "admin", "Administrador"
    OWNER = "owner", "Dueño de proceso"
    EDITOR = "editor", "Editor"
    VIEWER = "viewer", "Solo lectura"
    REPORTA = "reporta", "Solo reporta"
    CALIDAD = "calidad", "Calidad"


ROLE_RANK = {Role.REPORTA: 0, Role.VIEWER: 1, Role.CALIDAD: 2, Role.EDITOR: 3, Role.OWNER: 4, Role.ADMIN: 5}


class Belt(models.TextChoices):
    """Lean Six Sigma certification level. Black Belts and Master Black Belts are continuous
    improvement (CI) reviewers: they review improvement proposals, approve flow changes and
    validate Kaizen savings for any process."""
    NONE = "", "Ninguno"
    YELLOW = "yellow", "Yellow Belt"
    GREEN = "green", "Green Belt"
    BLACK = "black", "Black Belt"
    MASTER = "master", "Master Black Belt"


REVIEWER_BELTS = (Belt.BLACK, Belt.MASTER)


class Profile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile")
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.VIEWER)
    job_title = models.CharField(max_length=120, blank=True)
    area = models.CharField(max_length=120, blank=True)
    belt = models.CharField(max_length=8, choices=Belt.choices, blank=True, default="")
    active_org = models.ForeignKey("orgs.Organization", null=True, blank=True, on_delete=models.SET_NULL, related_name="+",
                                   help_text="Empresa con la que trabaja ahora (puede pertenecer a varias)")
    failed_logins = models.PositiveIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)
    # Entrar con Google: correo de Google enlazado (si no es el mismo de la cuenta) y su identificador fijo («sub»)
    google_email = models.EmailField(blank=True, help_text="Correo de Google enlazado a esta cuenta")
    google_sub = models.CharField(max_length=64, blank=True, db_index=True, help_text="Identificador de Google (se fija al primer ingreso)")
    idioma = models.CharField(max_length=2, blank=True, default="", choices=[("es", "Español"), ("en", "English")],
                              help_text="Idioma de la app y de los documentos; vacío = el del navegador")

    class Meta:
        verbose_name = "perfil"
        verbose_name_plural = "perfiles"

    def __str__(self):
        return f"{self.user.username} ({self.role})"


def role_of(user) -> str | None:
    """Rol del usuario EN LA EMPRESA ACTIVA (cada empresa le da su propio rol).
    Fuera de una petición web (comandos) se usa el rol del perfil."""
    if not user or not user.is_authenticated:
        return None
    from apps.orgs.context import SIN_CONTEXTO, empresa_actual

    org = empresa_actual()
    if org is SIN_CONTEXTO:
        if user.is_superuser:
            return Role.ADMIN
        profile = getattr(user, "profile", None)
        return profile.role if profile else Role.VIEWER
    if org is None:
        return None  # sin empresa: ningún permiso sobre datos de empresa
    cache = getattr(user, "_rol_por_empresa", None)
    if cache is None:
        cache = user._rol_por_empresa = {}
    if org.pk not in cache:
        from apps.orgs.models import Membership

        cache[org.pk] = Membership.objects.filter(user=user, organization=org).values_list("role", flat=True).first()
    return cache[org.pk]


def has_role(user, minimum: str) -> bool:
    r = role_of(user)
    return r is not None and ROLE_RANK[r] >= ROLE_RANK[minimum]


def belt_of(user) -> str:
    """Cinta de la persona en la empresa activa (por empresa: un admin de otra empresa no puede darte derechos aquí)."""
    if not user or not getattr(user, "pk", None):
        return ""
    from apps.orgs.context import SIN_CONTEXTO, empresa_actual

    org = empresa_actual()
    if org is SIN_CONTEXTO:
        p = getattr(user, "profile", None)
        return p.belt if p else ""
    if org is None:
        return ""
    from apps.orgs.models import Membership

    return Membership.objects.filter(user=user, organization=org).values_list("belt", flat=True).first() or ""


def is_ci_reviewer(user) -> bool:
    """Black Belt / Master Black Belt en ESTA empresa (o administrador de ella): revisa y aprueba."""
    if not user or not user.is_authenticated:
        return False
    if role_of(user) == Role.ADMIN:
        return True
    return belt_of(user) in REVIEWER_BELTS
