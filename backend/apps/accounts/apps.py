from django.apps import AppConfig


class AccountsConfig(AppConfig):
    name = "apps.accounts"
    verbose_name = "Cuentas y perfiles"

    def ready(self):
        from . import signals  # noqa: F401
