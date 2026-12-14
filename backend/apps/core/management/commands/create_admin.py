import getpass
import os

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import Profile, Role


class Command(BaseCommand):
    help = "Create (or reset) an administrator. Password from LEANFLOW_ADMIN_PASSWORD or prompt."

    def add_arguments(self, parser):
        parser.add_argument("username")
        parser.add_argument("--email", default="")
        parser.add_argument("--first-name", default="")
        parser.add_argument("--last-name", default="")

    def handle(self, username, email, first_name, last_name, **kw):
        User = get_user_model()
        pwd = os.environ.get("LEANFLOW_ADMIN_PASSWORD") or getpass.getpass("Password: ")
        user = User.objects.filter(username=username).first() or User(username=username)
        try:
            validate_password(pwd, user)
        except Exception as e:
            raise CommandError(" ".join(getattr(e, "messages", [str(e)])))
        user.email, user.first_name, user.last_name = email or user.email, first_name or user.first_name, last_name or user.last_name
        user.is_staff = user.is_superuser = True
        user.set_password(pwd)
        user.save()
        Profile.objects.update_or_create(user=user, defaults={"role": Role.ADMIN, "belt": "black"})
        self.stdout.write(self.style.SUCCESS(f"Administrator {username} ready."))
