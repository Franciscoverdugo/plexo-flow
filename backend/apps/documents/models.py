"""
Controlled documents (SOP, work instructions, forms) - ISO 9001 7.5.2 / 7.5.3.

A Document has a permanent code (SOP-0001) and versions. Each version carries the file, what
changed, and its approval. Only one version is "current" (approved); older approved versions are
kept as obsolete so they can be traced but are never shown as current. A document can be linked
to a whole process or to one step (node) of its flow.
"""
from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.models import Sequence, TimeStamped
from apps.orgs.managers import DeEmpresa, EmpresaManager


class DocType(models.TextChoices):
    SOP = "SOP", "Procedimiento estándar de operación"
    WI = "WI", "Instructivo de trabajo"
    FRM = "FRM", "Formato o plantilla"
    SPEC = "SPEC", "Especificación"
    OTHER = "DOC", "Otro documento"


class Document(DeEmpresa, TimeStamped):
    objects = EmpresaManager("organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    code = models.CharField(max_length=20, editable=False)
    doc_type = models.CharField(max_length=5, choices=DocType.choices, default=DocType.SOP)
    title = models.CharField(max_length=200)
    process = models.ForeignKey("processes.Process", on_delete=models.CASCADE, related_name="documents")
    node_id = models.CharField(max_length=40, blank=True, db_index=True, help_text="Paso del flujo que regula este documento")
    node_label = models.CharField(max_length=255, blank=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="owned_documents")
    external_ref = models.CharField(max_length=200, blank=True, help_text="Número en el sistema de documentos de la planta, si existe")
    review_interval_months = models.PositiveSmallIntegerField(default=12)
    is_archived = models.BooleanField(default=False)

    class Meta:
        verbose_name = "documento"
        verbose_name_plural = "documentos"
        constraints = [models.UniqueConstraint(fields=["organization", "code"], name="uniq_document_code_por_empresa")]
        ordering = ["code"]

    def __str__(self):
        return f"{self.code} {self.title}"

    def save(self, *args, **kwargs):
        if not self.code:
            self.code = Sequence.next_code(self.doc_type)
        super().save(*args, **kwargs)

    @property
    def current_version(self):
        return self.versions.filter(status=DocumentVersion.Status.APPROVED).order_by("-number").first()


def document_path(instance, filename):
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "bin").lower()[:6]
    return f"documents/{instance.document.code}/v{instance.number}-{timezone.now():%Y%m%d%H%M%S}.{ext}"


class DocumentVersion(models.Model):
    objects = EmpresaManager("document__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    class Status(models.TextChoices):
        DRAFT = "draft", "Borrador"
        APPROVED = "approved", "Aprobada (vigente)"
        OBSOLETE = "obsolete", "Obsoleta"

    document = models.ForeignKey(Document, on_delete=models.CASCADE, related_name="versions")
    number = models.PositiveIntegerField()
    file = models.FileField(upload_to=document_path)
    original_name = models.CharField(max_length=255, blank=True)
    change_description = models.TextField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    uploaded_at = models.DateTimeField(auto_now_add=True)
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    approved_at = models.DateTimeField(null=True, blank=True)
    effective_date = models.DateField(null=True, blank=True)
    next_review_date = models.DateField(null=True, blank=True)
    sha256 = models.CharField(max_length=64, blank=True, help_text="Hash del archivo al subirlo (integridad)")

    class Meta:
        verbose_name = "versión de documento"
        verbose_name_plural = "versiones de documento"
        ordering = ["document", "-number"]
        constraints = [models.UniqueConstraint(fields=["document", "number"], name="uniq_document_version")]

    def __str__(self):
        return f"{self.document.code} v{self.number}"

    @property
    def process_id(self):
        return self.document.process_id
