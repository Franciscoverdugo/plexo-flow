"""Empresa de ejemplo para mostrar Plexo Flow: «Planta textil (ejemplo)» con las 4 plantillas.

Se puede correr varias veces: si la empresa ya existe, no duplica nada.
    python manage.py preparar_demo <usuario-admin>
"""
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import Profile, Role
from apps.lienzo import plantillas
from apps.lienzo.models import Flujo
from apps.orgs.context import usando_empresa
from apps.orgs.models import Membership, Organization

NOMBRE = "Planta textil (ejemplo)"


class Command(BaseCommand):
    help = "Crea la empresa de ejemplo con las plantillas de flujo y deja al usuario como administrador."

    def add_arguments(self, parser):
        parser.add_argument("username")

    def handle(self, username, **kw):
        user = get_user_model().objects.filter(username=username).first()
        if not user:
            raise CommandError(f"No existe el usuario {username}.")
        org = Organization.objects.filter(name=NOMBRE).first() or Organization.crear(NOMBRE, user)
        Membership.objects.get_or_create(organization=org, user=user, defaults={"role": Role.ADMIN})
        Profile.objects.filter(user=user, active_org__isnull=True).update(active_org=org)
        creados = 0
        with usando_empresa(org):
            existentes = set(Flujo.objects.values_list("nombre", flat=True))
            for clave, p in plantillas.PLANTILLAS.items():
                if p["nombre"] not in existentes:
                    plantillas.crear(clave, user)
                    creados += 1
        self.stdout.write(self.style.SUCCESS(f"«{NOMBRE}» lista ({creados} flujos nuevos)."))
