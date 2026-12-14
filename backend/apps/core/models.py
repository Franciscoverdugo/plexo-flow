from django.db import models
from apps.orgs.managers import DeEmpresa, EmpresaManager


class TimeStamped(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class Sequence(DeEmpresa, models.Model):
    objects = EmpresaManager("organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """Gap-free document numbers (PRC-0001, KZN-0001) - ISO 9001 7.5.2 unique identification."""

    prefix = models.CharField(max_length=10)
    last = models.PositiveIntegerField(default=0)

    @classmethod
    def next_code(cls, prefix: str) -> str:
        from django.db import transaction

        with transaction.atomic():
            seq, _ = cls.objects.select_for_update().get_or_create(prefix=prefix)
            seq.last += 1
            seq.save(update_fields=["last"])
            return f"{prefix}-{seq.last:04d}"

    class Meta:
        constraints = [models.UniqueConstraint(fields=["organization", "prefix"], name="uniq_sequence_prefix_por_empresa")]

