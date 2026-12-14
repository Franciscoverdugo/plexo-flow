import secrets
from datetime import timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone
from django.utils.text import slugify

from apps.accounts.models import Role


class Organization(models.Model):
    """Una empresa. Sus datos nunca se ven desde otra."""

    name = models.CharField(max_length=160)
    slug = models.SlugField(max_length=80, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    logo = models.ImageField(upload_to="logos/", blank=True, help_text="Logo de la empresa para el encabezado de sus documentos")
    escalar_1_min = models.PositiveSmallIntegerField(default=5, help_text="Minutos sin «Ya voy» para subir al supervisor")
    escalar_2_min = models.PositiveSmallIntegerField(default=15, help_text="Minutos sin «Ya voy» para subir a gerencia")
    respuesta_horas = models.PositiveSmallIntegerField(default=72, help_text="Horas para responder mejoras y reportes que pueden esperar")

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name

    @classmethod
    def crear(cls, name, user=None):
        base = slugify(name)[:60] or "empresa"
        slug, n = base, 1
        while cls.objects.filter(slug=slug).exists():
            n += 1
            slug = f"{base}-{n}"
        return cls.objects.create(name=name.strip(), slug=slug, created_by=user)


class Membership(models.Model):
    """Una persona en una empresa, con su rol en ESA empresa."""

    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="memberships")
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.VIEWER)
    belt = models.CharField(max_length=8, blank=True, default="",
                            help_text="Cinta (Black Belt…) en ESTA empresa; da derecho a aprobar revisiones aquí")
    escala = models.PositiveSmallIntegerField(default=0, choices=[(0, "No recibe escalamientos"), (1, "Supervisor"), (2, "Gerencia")],
                                              help_text="Nivel al que le llegan los reportes sin atender")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["organization", "user"], name="uniq_membership")]
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.user} @ {self.organization} ({self.role})"


def _token():
    return secrets.token_urlsafe(32)


def _vence():
    return timezone.now() + timedelta(days=7)


class Invitation(models.Model):
    """Invitación por enlace a una empresa. Vence en 7 días y se usa una sola vez."""

    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="invitations")
    email = models.EmailField()
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.EDITOR)
    token = models.CharField(max_length=64, unique=True, default=_token)
    invited_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(default=_vence)
    accepted_at = models.DateTimeField(null=True, blank=True)
    accepted_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-created_at"]

    @property
    def vigente(self):
        return self.accepted_at is None and self.expires_at > timezone.now()


ALFABETO_CODIGO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # sin 0/O, 1/I/L: se dicta y se teclea sin confusiones


def _codigo():
    c = "".join(secrets.choice(ALFABETO_CODIGO) for _ in range(8))
    return f"{c[:4]}-{c[4:]}"


class CodigoInvitacion(models.Model):
    """Código corto (con QR) para unirse a una empresa sin invitación por correo: se pega en la pared o se manda
    por chat. Da un rol limitado (editor por omisión, nunca administrador), vence en 7 días y se puede revocar."""

    ROLES_PERMITIDOS = (Role.EDITOR, Role.CALIDAD, Role.VIEWER)

    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="codigos")
    codigo = models.CharField(max_length=9, unique=True, default=_codigo)
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.EDITOR)
    creado_por = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(default=_vence)
    revocado = models.DateTimeField(null=True, blank=True)
    usos = models.PositiveIntegerField(default=0)
    max_usos = models.PositiveIntegerField(default=50)

    class Meta:
        ordering = ["-created_at"]

    @property
    def vigente(self):
        return self.revocado is None and self.expires_at > timezone.now() and self.usos < self.max_usos

    @staticmethod
    def buscar(texto):
        c = "".join(ch for ch in (texto or "").upper() if ch.isalnum())
        if len(c) != 8:
            return None
        return CodigoInvitacion.objects.filter(codigo=f"{c[:4]}-{c[4:]}").select_related("organization").first()


class TokenPersonal(models.Model):
    """
    Token para usar la API (y el servidor MCP para Claude) en nombre de una persona.
    Solo se guarda su huella (SHA-256); el token completo se muestra una sola vez al crearlo.
    Da acceso únicamente a las empresas donde la persona es miembro, con su rol en cada una.
    """

    PREFIJO = "plx_"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="tokens_personales")
    nombre = models.CharField(max_length=80, help_text="Para qué es, p. ej. «Claude en mi laptop»")
    inicio = models.CharField(max_length=12, help_text="Primeros caracteres, para reconocerlo")
    huella = models.CharField(max_length=64, unique=True)
    creado = models.DateTimeField(auto_now_add=True)
    ultimo_uso = models.DateTimeField(null=True, blank=True)
    revocado = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-creado"]

    @staticmethod
    def huella_de(token: str) -> str:
        import hashlib

        return hashlib.sha256(token.encode()).hexdigest()

    @classmethod
    def emitir(cls, user, nombre):
        token = cls.PREFIJO + secrets.token_urlsafe(32)
        obj = cls.objects.create(user=user, nombre=nombre[:80] or "Token", inicio=token[:10], huella=cls.huella_de(token))
        return obj, token
