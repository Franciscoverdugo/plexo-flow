from django.conf import settings
from django.db import models
from apps.orgs.managers import DeEmpresa, EmpresaManager


class AuditEntry(DeEmpresa, models.Model):
    objects = EmpresaManager("organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """
    Append-only audit trail (ISO 9001 7.5.3 control of changes; ISO 27001 A.8.15 logging).
    Rows are never edited or deleted through the application.
    """

    at = models.DateTimeField(auto_now_add=True, db_index=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    username = models.CharField(max_length=150, blank=True)
    action = models.CharField(max_length=40, db_index=True)
    object_type = models.CharField(max_length=60, db_index=True)
    object_id = models.CharField(max_length=40, db_index=True, blank=True)
    object_repr = models.CharField(max_length=255, blank=True)
    process_id = models.BigIntegerField(null=True, blank=True, db_index=True)
    changes = models.JSONField(default=dict, blank=True)
    ip = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        verbose_name = "registro de auditoría"
        verbose_name_plural = "registros de auditoría"
        ordering = ["-at", "-id"]

    def save(self, *args, **kwargs):
        if self.pk:
            raise RuntimeError("Audit entries are append-only")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise RuntimeError("Audit entries are append-only")
