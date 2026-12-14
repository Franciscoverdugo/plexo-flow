from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import Belt, Profile, Role, belt_of, is_ci_reviewer, role_of

User = get_user_model()


def _empresa():
    from apps.orgs.context import SIN_CONTEXTO, empresa_actual

    org = empresa_actual()
    if org in (None, SIN_CONTEXTO):
        return None
    from django.conf import settings
    from urllib.parse import quote
    logo = f"{settings.BASE_PATH}/api/v1/orgs/current/logo/?v={quote(org.logo.name.rsplit('/', 1)[-1])}" if org.logo else None
    return {"id": org.id, "name": org.name, "slug": org.slug, "logo": logo}


def _empresas(user):
    from apps.orgs.models import Membership

    return [{"id": m.organization_id, "name": m.organization.name, "role": m.role}
            for m in Membership.objects.filter(user=user).select_related("organization")]


def role_en_empresa(user):
    from apps.orgs.context import empresa_actual
    from apps.orgs.models import Membership

    org = empresa_actual()
    if not getattr(org, "pk", None):
        return None
    return Membership.objects.filter(user=user, organization=org).values_list("role", flat=True).first()


def en_otras_empresas(user):
    from apps.orgs.context import empresa_actual
    from apps.orgs.models import Membership

    org = empresa_actual()
    return Membership.objects.filter(user=user).exclude(organization_id=getattr(org, "pk", None)).exists()


class MeSerializer(serializers.Serializer):
    def to_representation(self, user):
        if not user or not user.is_authenticated:
            return {"authenticated": False, "role": "guest"}
        p = getattr(user, "profile", None)
        return {
            "authenticated": True,
            "id": user.id,
            "username": user.username,
            "full_name": user.get_full_name() or user.username,
            "email": user.email,
            "role": role_of(user),
            "organization": _empresa(),
            "organizations": _empresas(user),
            "job_title": p.job_title if p else "",
            "area": p.area if p else "",
            "belt": belt_of(user),
            "idioma": p.idioma if p else "",
            "is_ci_reviewer": is_ci_reviewer(user),
        }


class UserSerializer(serializers.ModelSerializer):
    role = serializers.ChoiceField(choices=Role.choices, source="profile.role", required=False)
    job_title = serializers.CharField(source="profile.job_title", required=False, allow_blank=True)
    area = serializers.CharField(source="profile.area", required=False, allow_blank=True)
    belt = serializers.ChoiceField(choices=Belt.choices, source="profile.belt", required=False, allow_blank=True)
    password = serializers.CharField(write_only=True, required=False)
    locked = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "first_name", "last_name", "email", "is_active", "role", "job_title", "area", "belt", "password", "last_login", "locked"]
        read_only_fields = ["last_login"]

    def get_locked(self, obj):
        from django.utils import timezone

        p = getattr(obj, "profile", None)
        return bool(p and p.locked_until and p.locked_until > timezone.now())

    def validate_password(self, value):
        validate_password(value)
        return value

    def to_representation(self, obj):
        data = super().to_representation(obj)
        data["role"] = role_en_empresa(obj)  # el rol que cuenta es el de ESTA empresa, no el del perfil
        data["belt"] = belt_of(obj)
        return data

    def _save_profile(self, user, data):
        from apps.orgs.context import empresa_actual
        from apps.orgs.models import Membership

        data = dict(data)
        belt = data.pop("belt", None)  # la cinta es por empresa (Membership), nunca global
        p, _ = Profile.objects.get_or_create(user=user)
        for k, v in data.items():
            setattr(p, k, v)
        p.save()
        org = empresa_actual()
        if getattr(org, "pk", None):
            m, _ = Membership.objects.get_or_create(organization=org, user=user, defaults={"role": data.get("role", Role.VIEWER)})
            if "role" in data and m.role != data["role"]:
                m.role = data["role"]
                m.save(update_fields=["role"])
            if belt is not None and m.belt != belt:
                m.belt = belt
                m.save(update_fields=["belt"])

    def validate(self, attrs):
        """Un administrador de empresa no puede cambiar la cuenta (contraseña, correo, usuario, activa) de alguien
        que también pertenece a OTRA empresa: solo su rol y datos de puesto dentro de la suya."""
        user = self.instance
        if user is not None and en_otras_empresas(user):
            prohibidos = {"password", "email", "username", "is_active"} & set(self.initial_data or {})
            if prohibidos:
                raise serializers.ValidationError(
                    {k: "Esta persona también pertenece a otra empresa; solo ella puede cambiar esto." for k in prohibidos})
        return attrs

    def create(self, validated):
        prof = validated.pop("profile", {})
        pwd = validated.pop("password", None)
        if not pwd:
            raise serializers.ValidationError({"password": "Los usuarios nuevos necesitan una contraseña."})
        user = User(**validated)
        user.set_password(pwd)
        user.save()
        self._save_profile(user, prof)
        return user

    def update(self, user, validated):
        prof = validated.pop("profile", {})
        pwd = validated.pop("password", None)
        for k, v in validated.items():
            setattr(user, k, v)
        if pwd:
            user.set_password(pwd)
        user.save()
        if prof:
            self._save_profile(user, prof)
        return user


class UserBriefSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "full_name", "belt"]

    belt = serializers.SerializerMethodField()

    def get_full_name(self, obj):
        return obj.get_full_name() or obj.username

    def get_belt(self, obj):
        return belt_of(obj)


class MiembroField(serializers.PrimaryKeyRelatedField):
    """Una persona de la empresa activa: no deja apuntar (ni descubrir) usuarios de otras empresas."""

    def get_queryset(self):
        from apps.orgs.context import SIN_CONTEXTO, empresa_actual

        org = empresa_actual()
        if org is SIN_CONTEXTO:
            return User.objects.all()
        if org is None:
            return User.objects.none()
        return User.objects.filter(memberships__organization=org).distinct()
