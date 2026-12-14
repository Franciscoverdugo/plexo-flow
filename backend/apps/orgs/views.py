"""
Registro, verificación de correo, empresas e invitaciones.

Correos: se envían con el backend de correo de Django. En desarrollo (y mientras no se apruebe Resend en producción)
se GUARDAN como archivos en var/outbox/ en lugar de mandarse (ver EMAIL_BACKEND en settings).
"""
from django.conf import settings
from django.contrib.auth import get_user_model, login
from django.contrib.auth.password_validation import validate_password
from django.core import signing
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle

from apps.accounts.models import Profile, Role
from apps.audit import service as audit

from .context import fijar_empresa
from .models import Invitation, Membership, Organization, TokenPersonal

User = get_user_model()
SAL_VERIFICAR = "plexo-verificar-correo"
VIGENCIA_VERIFICAR = 60 * 60 * 48  # 48 h


class RegistroThrottle(SimpleRateThrottle):
    """Límite por IP para registrarse y aceptar invitaciones (tasa en DEFAULT_THROTTLE_RATES["registro"])."""
    scope = "registro"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


def _enlace(ruta):
    return settings.PUBLIC_URL.rstrip("/") + ruta


def _correo(destino, asunto, texto):
    send_mail(asunto, texto, settings.DEFAULT_FROM_EMAIL, [destino], fail_silently=False)


def _me(request, user):
    from apps.accounts.serializers import MeSerializer

    return MeSerializer().to_representation(user)


def _activar(request, user, org=None):
    m = Membership.objects.filter(user=user, organization=org).first() if org else \
        Membership.objects.filter(user=user, organization_id=getattr(user.profile, "active_org_id", None)).first() or \
        Membership.objects.filter(user=user).first()
    if m:
        Profile.objects.filter(user=user).update(active_org=m.organization)
        user.profile.active_org = m.organization
    request.membership, request.organization = m, (m.organization if m else None)
    fijar_empresa(request.organization)  # el middleware la restaura al terminar la petición


def _es_admin(request):
    m = getattr(request, "membership", None)
    return bool(m and m.role == Role.ADMIN)


# ---------------------------------------------------------------- registro y verificación
@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([RegistroThrottle])
def signup(request):
    """Crea la cuenta (inactiva hasta verificar el correo) y su empresa, con la persona como administradora."""
    nombre = (request.data.get("name") or "").strip()
    email = (request.data.get("email") or "").strip().lower()
    password = request.data.get("password") or ""
    empresa = (request.data.get("company") or "").strip()
    errores = {}
    if not nombre:
        errores["name"] = "Escribe tu nombre."
    if "@" not in email or len(email) > 150:
        errores["email"] = "Escribe un correo válido."
    if not empresa:
        errores["company"] = "Escribe el nombre de tu empresa."
    if not errores:
        try:
            validate_password(password, User(username=email, email=email, first_name=nombre))
        except ValidationError as e:
            errores["password"] = " ".join(e.messages)
    if errores:
        return Response(errores, status=400)

    respuesta = {"detail": "Si el correo es válido, te llegó un enlace para activar tu cuenta."}
    existente = User.objects.filter(username__iexact=email).first()
    sin_verificar = not settings.VERIFICAR_CORREO  # sin envío de correo configurado: la cuenta queda activa al momento
    if existente and sin_verificar:
        return Response({"email": "Ya hay una cuenta con ese correo. Entra con tu contraseña."}, status=400)
    if existente:  # misma respuesta para no revelar qué correos tienen cuenta
        _correo(email, "Ya tienes una cuenta en Plexo Consulting",
                f"Alguien intentó registrarse con tu correo. Si fuiste tú, entra aquí: {_enlace('/login')}")
        return Response(respuesta, status=201)
    with transaction.atomic():
        user = User(username=email, email=email, first_name=nombre, is_active=sin_verificar)
        user.set_password(password)
        user.save()
        org = Organization.crear(empresa, user)
        Membership.objects.create(organization=org, user=user, role=Role.ADMIN)
        Profile.objects.filter(user=user).update(active_org=org, role=Role.ADMIN)
    if sin_verificar:
        audit.log("signup", user, user=user, changes={"empresa": empresa, "verificacion": "desactivada"})
        login(request, user, backend="django.contrib.auth.backends.ModelBackend")
        _activar(request, user)
        return Response({**_me(request, user), "activa": True}, status=201)
    token = signing.TimestampSigner(salt=SAL_VERIFICAR).sign(str(user.pk))
    _correo(email, "Activa tu cuenta de Plexo Consulting",
            f"Hola {nombre}:\n\nActiva tu cuenta y empieza a estructurar «{empresa}»:\n{_enlace('/verificar/' + token)}\n\n"
            "El enlace vence en 48 horas. Si no fuiste tú, ignora este correo.")
    audit.log("signup", user, user=user, changes={"empresa": empresa})
    return Response(respuesta, status=201)


@api_view(["POST"])
@permission_classes([AllowAny])
def verify(request):
    token = request.data.get("token") or ""
    try:
        pk = signing.TimestampSigner(salt=SAL_VERIFICAR).unsign(token, max_age=VIGENCIA_VERIFICAR)
    except signing.SignatureExpired:
        return Response({"detail": "El enlace venció. Regístrate de nuevo para recibir otro."}, status=400)
    except signing.BadSignature:
        return Response({"detail": "Enlace no válido."}, status=400)
    user = User.objects.filter(pk=pk).first()
    if not user:
        return Response({"detail": "Enlace no válido."}, status=400)
    if not user.is_active:
        user.is_active = True
        user.save(update_fields=["is_active"])
        audit.log("email_verified", user, user=user)
    login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    _activar(request, user)
    return Response(_me(request, user))


# ---------------------------------------------------------------- empresas
@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def organizations(request):
    """GET: mis empresas. POST {name}: crear otra empresa (quedo como administrador y la activo)."""
    if request.method == "POST":
        nombre = (request.data.get("name") or "").strip()
        if not nombre:
            return Response({"name": "Escribe el nombre de la empresa."}, status=400)
        org = Organization.crear(nombre, request.user)
        Membership.objects.create(organization=org, user=request.user, role=Role.ADMIN)
        _activar(request, request.user, org)
        audit.log("organization_created", org, object_type="Organization")
        return Response(_me(request, request.user), status=201)
    return Response([{"id": m.organization_id, "name": m.organization.name, "role": m.role}
                     for m in Membership.objects.filter(user=request.user).select_related("organization")])


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def switch(request):
    org = Organization.objects.filter(pk=request.data.get("organization"), memberships__user=request.user).first()
    if not org:
        return Response({"detail": "No perteneces a esa empresa."}, status=404)
    _activar(request, request.user, org)
    return Response(_me(request, request.user))


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def current(request):
    """La empresa activa: nombre, miembros e invitaciones pendientes (estas últimas solo para administradores)."""
    org = getattr(request, "organization", None)
    if org is None:
        return Response({"detail": "No tienes empresa activa."}, status=404)
    if request.method == "PATCH":
        if not _es_admin(request):
            return Response({"detail": "Solo un administrador puede cambiar la empresa."}, status=403)
        nombre = (request.data.get("name") or "").strip()
        if nombre:
            org.name = nombre
            org.save(update_fields=["name"])
        # tiempos de escalamiento de la bandeja de calidad
        cambios = {}
        for k, lo, hi in (("escalar_1_min", 1, 240), ("escalar_2_min", 2, 480), ("respuesta_horas", 1, 720)):
            if k in request.data:
                try:
                    v = int(request.data[k])
                except (TypeError, ValueError):
                    return Response({k: "Escribe un número."}, status=400)
                if not lo <= v <= hi:
                    return Response({k: f"Entre {lo} y {hi}."}, status=400)
                cambios[k] = v
        if cambios:
            if cambios.get("escalar_2_min", org.escalar_2_min) <= cambios.get("escalar_1_min", org.escalar_1_min):
                return Response({"escalar_2_min": "Gerencia debe ir después del supervisor."}, status=400)
            for k, v in cambios.items():
                setattr(org, k, v)
            org.save(update_fields=list(cambios))
            audit.log("escalamiento_cambiado", org, user=request.user, changes=cambios, object_repr=org.name)
    miembros = [{"user_id": m.user_id, "name": m.user.get_full_name() or m.user.username, "email": m.user.email,
                 "role": m.role, "escala": m.escala, "since": m.created_at}
                for m in org.memberships.select_related("user").order_by("created_at")]
    data = {"id": org.id, "name": org.name, "members": miembros, "my_role": request.membership.role,
            "escalar_1_min": org.escalar_1_min, "escalar_2_min": org.escalar_2_min, "respuesta_horas": org.respuesta_horas}
    if _es_admin(request):
        data["invitations"] = [{"id": i.id, "email": i.email, "role": i.role, "expires_at": i.expires_at}
                               for i in org.invitations.filter(accepted_at__isnull=True, expires_at__gt=timezone.now())]
    return Response(data)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def member(request, user_id):
    """Cambiar el rol de un miembro o quitarlo de la empresa (no se borra su cuenta)."""
    if not _es_admin(request):
        return Response({"detail": "Solo un administrador puede hacer esto."}, status=403)
    org = request.organization
    m = Membership.objects.filter(organization=org, user_id=user_id).first()
    if not m:
        return Response({"detail": "No es miembro de esta empresa."}, status=404)
    admins = Membership.objects.filter(organization=org, role=Role.ADMIN).count()
    if request.method == "DELETE":
        if m.role == Role.ADMIN and admins <= 1:
            return Response({"detail": "La empresa necesita al menos un administrador."}, status=400)
        audit.log("member_removed", m.user, changes={"email": m.user.email})
        m.delete()
        return Response(status=204)
    if "escala" in request.data and "role" not in request.data:  # a quién le llegan los escalamientos
        try:
            esc = int(request.data["escala"])
        except (TypeError, ValueError):
            esc = -1
        if esc not in (0, 1, 2):
            return Response({"escala": "Usa 0, 1 (supervisor) o 2 (gerencia)."}, status=400)
        audit.log("member_escala_changed", m.user, changes={"escala": {"from": m.escala, "to": esc}})
        m.escala = esc
        m.save(update_fields=["escala"])
        return Response({"ok": True})
    role = request.data.get("role")
    if role not in Role.values:
        return Response({"role": "Rol no válido."}, status=400)
    if m.role == Role.ADMIN and role != Role.ADMIN and admins <= 1:
        return Response({"detail": "La empresa necesita al menos un administrador."}, status=400)
    audit.log("member_role_changed", m.user, changes={"role": {"from": m.role, "to": role}})
    m.role = role
    m.save(update_fields=["role"])
    return Response({"ok": True})


# ---------------------------------------------------------------- invitaciones
@api_view(["POST"])
@permission_classes([IsAuthenticated])
def invite(request):
    if not _es_admin(request):
        return Response({"detail": "Solo un administrador puede invitar."}, status=403)
    email = (request.data.get("email") or "").strip().lower()
    role = request.data.get("role") or Role.EDITOR
    if "@" not in email:
        return Response({"email": "Escribe un correo válido."}, status=400)
    if role not in Role.values:
        return Response({"role": "Rol no válido."}, status=400)
    org = request.organization
    if Membership.objects.filter(organization=org, user__username__iexact=email).exists():
        return Response({"email": "Esa persona ya está en la empresa."}, status=400)
    inv = Invitation.objects.create(organization=org, email=email, role=role, invited_by=request.user)
    quien = request.user.get_full_name() or request.user.username
    _correo(email, f"{quien} te invitó a «{org.name}» en Plexo Consulting",
            f"{quien} te invitó a trabajar en «{org.name}».\n\nAcepta aquí: {_enlace('/invitacion/' + inv.token)}\n\n"
            "La invitación vence en 7 días.")
    audit.log("invitation_sent", inv, object_type="Invitation", object_repr=email, changes={"role": role})
    return Response({"id": inv.id, "email": email, "role": role, "expires_at": inv.expires_at}, status=201)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def revoke(request, pk):
    if not _es_admin(request):
        return Response({"detail": "Solo un administrador puede cancelar invitaciones."}, status=403)
    n, _ = Invitation.objects.filter(pk=pk, organization=request.organization, accepted_at__isnull=True).delete()
    return Response(status=204 if n else 404)


@api_view(["GET"])
@permission_classes([AllowAny])
def invitation_info(request, token):
    inv = Invitation.objects.filter(token=token).select_related("organization").first()
    if not inv or not inv.vigente:
        return Response({"detail": "La invitación no existe, ya se usó o venció."}, status=404)
    return Response({"organization": inv.organization.name, "email": inv.email, "role": inv.role,
                     "has_account": User.objects.filter(username__iexact=inv.email).exists()})


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([RegistroThrottle])
def invitation_accept(request, token):
    """Con sesión: el correo de la sesión debe ser el invitado. Sin sesión y sin cuenta: crea la cuenta
    (el enlace ya prueba el correo, no hace falta verificar). Con cuenta pero sin sesión: pide iniciar sesión."""
    inv = Invitation.objects.filter(token=token).select_related("organization").first()
    if not inv or not inv.vigente:
        return Response({"detail": "La invitación no existe, ya se usó o venció."}, status=404)
    user = request.user if request.user.is_authenticated else None
    if user:
        if (user.email or user.username).lower() != inv.email.lower():
            return Response({"detail": f"Esta invitación es para {inv.email}. Entra con esa cuenta."}, status=403)
    else:
        if User.objects.filter(username__iexact=inv.email).exists():
            return Response({"detail": "Ya tienes cuenta: inicia sesión y vuelve a abrir el enlace.", "login": True}, status=409)
        nombre = (request.data.get("name") or "").strip()
        password = request.data.get("password") or ""
        if not nombre:
            return Response({"name": "Escribe tu nombre."}, status=400)
        try:
            validate_password(password, User(username=inv.email, email=inv.email, first_name=nombre))
        except ValidationError as e:
            return Response({"password": " ".join(e.messages)}, status=400)
        user = User(username=inv.email, email=inv.email, first_name=nombre, is_active=True)
        user.set_password(password)
        user.save()
        login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    with transaction.atomic():
        Membership.objects.get_or_create(organization=inv.organization, user=user, defaults={"role": inv.role})
        inv.accepted_at, inv.accepted_by = timezone.now(), user
        inv.save(update_fields=["accepted_at", "accepted_by"])
    _activar(request, user, inv.organization)
    audit.log("invitation_accepted", inv, object_type="Invitation", object_repr=inv.email)
    return Response(_me(request, user))


# ---------------------------------------------------------------- tokens personales (API / MCP)
@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def tokens(request):
    from .models import TokenPersonal

    if isinstance(request.auth, TokenPersonal):
        return Response({"detail": "Los tokens se administran desde la página, no con otro token."}, status=403)
    if request.method == "POST":
        obj, token = TokenPersonal.emitir(request.user, (request.data.get("nombre") or "Claude").strip())
        audit.log("token_creado", obj, object_type="TokenPersonal", object_repr=obj.nombre)
        return Response({"id": obj.id, "nombre": obj.nombre, "inicio": obj.inicio, "token": token,
                         "aviso": "Cópialo ahora: no se vuelve a mostrar."}, status=201)
    return Response([{"id": t.id, "nombre": t.nombre, "inicio": t.inicio, "creado": t.creado, "ultimo_uso": t.ultimo_uso}
                     for t in TokenPersonal.objects.filter(user=request.user, revocado__isnull=True)])


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def token_revocar(request, pk):
    from .models import TokenPersonal

    if isinstance(request.auth, TokenPersonal):
        return Response({"detail": "Los tokens se administran desde la página."}, status=403)
    n = TokenPersonal.objects.filter(pk=pk, user=request.user, revocado__isnull=True).update(revocado=timezone.now())
    return Response(status=204 if n else 404)


# ---------------------------------------------------------------- logo de la empresa
FORMATOS_LOGO = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}


@api_view(["GET", "POST", "DELETE"])
@permission_classes([IsAuthenticated])
def logo(request):
    """GET: el logo de la empresa activa (cualquier miembro). POST (multipart «logo») o DELETE: solo administradores.
    Solo PNG, JPG o WebP de hasta 2 MB (sin SVG: podría llevar código)."""
    from django.http import FileResponse, Http404
    from PIL import Image, UnidentifiedImageError

    org = getattr(request, "organization", None)
    if org is None:
        return Response({"detail": "No tienes empresa activa."}, status=404)
    if request.method == "GET":
        if not org.logo:
            raise Http404("La empresa no tiene logo.")
        with org.logo.open("rb") as f:
            fmt = Image.open(f).format
        resp = FileResponse(org.logo.open("rb"), content_type=FORMATOS_LOGO.get(fmt, "application/octet-stream"))
        resp["Cache-Control"] = "private, max-age=86400"
        resp["X-Content-Type-Options"] = "nosniff"
        return resp
    if not _es_admin(request):
        return Response({"detail": "Solo un administrador puede cambiar el logo."}, status=403)
    if request.method == "DELETE":
        if org.logo:
            org.logo.delete(save=False)
        org.logo = ""
        org.save(update_fields=["logo"])
        audit.log("logo_quitado", org, user=request.user, object_repr=org.name)
        return Response(status=204)
    archivo = request.FILES.get("logo")
    if not archivo:
        return Response({"logo": "Elige una imagen."}, status=400)
    if archivo.size > 2 * 1024 * 1024:
        return Response({"logo": "La imagen pesa más de 2 MB."}, status=400)
    try:
        img = Image.open(archivo)
        img.verify()
        fmt = img.format
    except (UnidentifiedImageError, Exception):
        return Response({"logo": "No es una imagen válida."}, status=400)
    if fmt not in FORMATOS_LOGO:
        return Response({"logo": "Usa PNG, JPG o WebP."}, status=400)
    archivo.seek(0)
    if org.logo:
        org.logo.delete(save=False)
    org.logo.save(f"empresa-{org.id}.{fmt.lower().replace('jpeg', 'jpg')}", archivo, save=True)
    audit.log("logo_cambiado", org, user=request.user, object_repr=org.name)
    from apps.accounts.serializers import _empresa
    return Response(_empresa())


# ---------------------------------------------------------------- entrar con Google
def _verificar_google(credencial):
    """Valida el ID token de Google: firma con las llaves públicas de Google, vencimiento, audiencia (nuestro client ID),
    emisor y correo verificado. Devuelve los datos o None."""
    if not settings.GOOGLE_CLIENT_ID or not credencial or len(credencial) > 4096:
        return None
    from google.auth.transport import requests as g_requests
    from google.oauth2 import id_token

    try:
        datos = id_token.verify_oauth2_token(credencial, g_requests.Request(), settings.GOOGLE_CLIENT_ID)
    except Exception:  # firma, vencimiento, audiencia o formato inválidos
        return None
    if datos.get("iss") not in ("accounts.google.com", "https://accounts.google.com") or not datos.get("email_verified"):
        return None
    return datos


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([RegistroThrottle])
def google(request):
    """{"credential"} del botón de Google. Si hay cuenta (por correo o por correo de Google enlazado) entra a ella.
    Si no la hay, responde {"nuevo": true} y, con {"credential", "company"}, crea la cuenta y su empresa."""
    datos = _verificar_google(request.data.get("credential"))
    if not datos:
        return Response({"detail": "No pudimos validar tu cuenta de Google. Intenta de nuevo."}, status=400)
    email, sub = datos["email"].strip().lower(), datos["sub"]
    perfil = (Profile.objects.select_related("user").filter(google_sub=sub).first()
              or Profile.objects.select_related("user").filter(google_email__iexact=email).first())
    user = perfil.user if perfil else User.objects.filter(username__iexact=email).first() or User.objects.filter(email__iexact=email).first()
    if user:
        p = user.profile
        if p.google_sub and p.google_sub != sub:  # el correo enlazado ya pertenece a otra identidad de Google
            return Response({"detail": "Esa cuenta está enlazada a otra identidad de Google."}, status=400)
        if not user.is_active:
            return Response({"detail": "Tu cuenta está desactivada. Pide ayuda a quien administra tu empresa."}, status=400)
        if not p.google_sub:
            Profile.objects.filter(pk=p.pk).update(google_sub=sub, google_email=p.google_email or email)
            if not perfil:
                # Se enlaza por coincidencia de correo: Google acaba de probar quién es dueño de ese correo. Si alguien
                # registró antes ese correo con una contraseña suya, esa contraseña, sus sesiones y sus tokens se anulan.
                user.set_unusable_password()
                user.save(update_fields=["password"])
                TokenPersonal.objects.filter(user=user, revocado__isnull=True).update(revocado=timezone.now())
                audit.log("google_enlazado_por_correo", user, user=user)
        login(request, user, backend="django.contrib.auth.backends.ModelBackend")
        _activar(request, user)
        audit.log("login_google", user, user=user)
        return Response(_me(request, user))
    empresa = (request.data.get("company") or "").strip()
    if not empresa:
        return Response({"nuevo": True, "email": email, "name": datos.get("name") or ""})
    nombre = (datos.get("name") or email.split("@")[0]).strip()[:150]
    with transaction.atomic():
        user = User(username=email, email=email, first_name=nombre, is_active=True)
        user.set_unusable_password()  # entra con Google; puede fijar contraseña después
        user.save()
        org = Organization.crear(empresa, user)
        Membership.objects.create(organization=org, user=user, role=Role.ADMIN)
        Profile.objects.filter(user=user).update(active_org=org, role=Role.ADMIN, google_sub=sub, google_email=email)
    login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    _activar(request, user)
    audit.log("signup", user, user=user, changes={"empresa": empresa, "via": "google"})
    return Response({**_me(request, user), "activa": True}, status=201)
