"""
Processes as controlled documents (ISO 9001 4.4 and 7.5).

A Process has an identifier (PRC-0001) and a series of revisions. Each revision holds the whole
document as JSON: SIPOC, the as-is swimlane map and the to-be map. Only one revision can be a
draft at a time; approving a revision supersedes the previous approved one, which stays readable
(retention of obsolete versions, clearly marked).
"""
from datetime import timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.models import Sequence, TimeStamped
from apps.orgs.managers import DeEmpresa, EmpresaManager


class ProcessCategory(models.TextChoices):
    MANAGEMENT = "management", "Estratégico / de dirección"
    CORE = "core", "Operativo / clave"
    SUPPORT = "support", "De apoyo"


class Process(DeEmpresa, TimeStamped):
    objects = EmpresaManager("organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """
    Node of the process architecture tree: level 1 = macro process (parent = None),
    deeper levels = sub-processes. Every process has its own SIPOC and swimlane.
    """

    code = models.CharField(max_length=20, editable=False)
    name = models.CharField(max_length=200)
    parent = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT, related_name="children")
    category = models.CharField(max_length=12, choices=ProcessCategory.choices, default=ProcessCategory.CORE)
    sort_order = models.PositiveIntegerField(default=0)
    purpose = models.TextField(blank=True, help_text="Objetivo y alcance del proceso")
    area = models.CharField(max_length=120, blank=True)
    description = models.TextField(blank=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="owned_processes")
    review_interval_months = models.PositiveSmallIntegerField(default=12)
    monthly_volume = models.PositiveIntegerField(null=True, blank=True,
                                                 help_text="Unidades o casos atendidos por mes; se usa para el rendimiento a la primera")
    is_archived = models.BooleanField(default=False)

    class Meta:
        verbose_name = "proceso"
        verbose_name_plural = "procesos"
        constraints = [models.UniqueConstraint(fields=["organization", "code"], name="uniq_process_code_por_empresa")]
        ordering = ["sort_order", "code"]

    def __str__(self):
        return f"{self.code} {self.name}"

    @property
    def level(self):
        lvl, p = 1, self.parent
        while p is not None and lvl < 20:
            lvl, p = lvl + 1, p.parent
        return lvl

    def ancestors(self):
        out, p = [], self.parent
        while p is not None and len(out) < 20:
            out.insert(0, p)
            p = p.parent
        return out

    def descendant_ids(self):
        ids, frontier = [], [self.pk]
        while frontier:
            kids = list(Process.objects.filter(parent_id__in=frontier).values_list("pk", flat=True))
            ids += kids
            frontier = kids
        return ids

    def save(self, *args, **kwargs):
        if not self.code:
            self.code = Sequence.next_code("PRC")
        super().save(*args, **kwargs)

    @property
    def approved_revision(self):
        return self.revisions.filter(state=RevisionState.APPROVED).order_by("-number").first()

    @property
    def draft_revision(self):
        return self.revisions.filter(state__in=[RevisionState.DRAFT, RevisionState.IN_REVIEW]).order_by("-number").first()


class ProcessLink(TimeStamped):
    objects = EmpresaManager("supplier__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """Interface between processes: an output of ``supplier`` is an input of ``customer`` (ISO 9001 4.4.1 b)."""

    supplier = models.ForeignKey(Process, on_delete=models.CASCADE, related_name="feeds")
    customer = models.ForeignKey(Process, on_delete=models.CASCADE, related_name="fed_by")
    item = models.CharField(max_length=200, help_text="Qué fluye: documento, material, información")
    notes = models.TextField(blank=True)

    class Meta:
        verbose_name = "vínculo entre procesos"
        verbose_name_plural = "vínculos entre procesos"
        ordering = ["supplier", "customer"]
        constraints = [models.UniqueConstraint(fields=["supplier", "customer", "item"], name="uniq_process_link")]

    def __str__(self):
        return f"{self.supplier.code} -> {self.customer.code}: {self.item}"

    @property
    def process_id(self):
        return self.customer_id


class RevisionState(models.TextChoices):
    DRAFT = "draft", "Borrador"
    IN_REVIEW = "in_review", "En revisión"
    APPROVED = "approved", "Aprobada"
    SUPERSEDED = "superseded", "Reemplazada"


def empty_map():
    return {
        "lanes": [{"id": "l1", "name": "Role 1", "rows": 1}, {"id": "l2", "name": "Role 2", "rows": 1}, {"id": "l3", "name": "Role 3", "rows": 1}],
        "nodes": [],
        "links": [],
    }


def empty_content():
    return {
        "unit": "days",
        "sipoc": {"process": "", "rows": [{"s": "", "i": "", "o": "", "c": ""} for _ in range(4)]},
        "asis": empty_map(),
        "tobe": None,
    }


class ProcessRevision(TimeStamped):
    objects = EmpresaManager("process__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    process = models.ForeignKey(Process, on_delete=models.CASCADE, related_name="revisions")
    number = models.PositiveIntegerField()
    state = models.CharField(max_length=12, choices=RevisionState.choices, default=RevisionState.DRAFT)
    content = models.JSONField(default=empty_content)
    change_summary = models.TextField(blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    submitted_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    submitted_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    approved_at = models.DateTimeField(null=True, blank=True)
    review_comment = models.TextField(blank=True)
    effective_date = models.DateField(null=True, blank=True)
    next_review_date = models.DateField(null=True, blank=True)
    superseded_at = models.DateTimeField(null=True, blank=True)
    metrics_snapshot = models.JSONField(default=dict, blank=True)
    content_sha256 = models.CharField(max_length=64, blank=True, help_text="Hash del contenido aprobado (integridad)")
    signature_meaning = models.CharField(max_length=80, blank=True)

    class Meta:
        verbose_name = "revisión de proceso"
        verbose_name_plural = "revisiones de proceso"
        ordering = ["process", "-number"]
        constraints = [models.UniqueConstraint(fields=["process", "number"], name="uniq_process_revision")]

    def __str__(self):
        return f"{self.process.code} rev {self.number}"

    @property
    def is_editable(self):
        return self.state == RevisionState.DRAFT

    def compute_next_review(self):
        base = (self.approved_at or timezone.now()).date()
        return base + timedelta(days=30 * self.process.review_interval_months)


class FailureMode(TimeStamped):
    objects = EmpresaManager("process__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """Catalogue of failure types per process; groups the failure log and feeds the PFMEA."""

    process = models.ForeignKey(Process, on_delete=models.CASCADE, related_name="failure_modes")
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)

    class Meta:
        verbose_name = "modo de falla"
        verbose_name_plural = "modos de falla"
        ordering = ["name"]
        constraints = [models.UniqueConstraint(fields=["process", "name"], name="uniq_failure_mode")]

    def __str__(self):
        return self.name


class Failure(TimeStamped):
    objects = EmpresaManager("process__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """Failure history for one step of a process, with photo evidence (input for ISO 9001 10.2)."""

    class Status(models.TextChoices):
        OPEN = "open", "Abierta"
        IN_ANALYSIS = "in_analysis", "En análisis"
        CLOSED = "closed", "Cerrada"

    process = models.ForeignKey(Process, on_delete=models.CASCADE, related_name="failures")
    node_id = models.CharField(max_length=40, db_index=True)
    node_label = models.CharField(max_length=255, blank=True)
    occurred_on = models.DateField(default=timezone.localdate)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.OPEN)
    description = models.TextField()
    findings = models.TextField(blank=True)
    reference = models.CharField(max_length=120, blank=True, help_text="Folio, número de serie o lote")
    mode = models.ForeignKey(FailureMode, null=True, blank=True, on_delete=models.SET_NULL, related_name="failures")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        verbose_name = "falla"
        verbose_name_plural = "fallas"
        ordering = ["-occurred_on", "-id"]

    def __str__(self):
        return f"{self.process.code} falla {self.occurred_on} {self.description[:40]}"


def failure_photo_path(instance, filename):
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "jpg").lower()[:5]
    return f"failures/{instance.failure.process_id}/{instance.failure_id}/{timezone.now():%Y%m%d%H%M%S%f}.{ext}"


class FailurePhoto(models.Model):
    objects = EmpresaManager("failure__process__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    failure = models.ForeignKey(Failure, on_delete=models.CASCADE, related_name="photos")
    image = models.ImageField(upload_to=failure_photo_path)
    caption = models.CharField(max_length=255, blank=True)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    uploaded_at = models.DateTimeField(auto_now_add=True)


class Proposal(TimeStamped):
    objects = EmpresaManager("process__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """Improvement proposal attached to a step. Can be converted into a Kaizen."""

    class Status(models.TextChoices):
        OPEN = "open", "Abierta"
        ACCEPTED = "accepted", "Aceptada"
        REJECTED = "rejected", "Rechazada"
        CONVERTED = "converted", "Convertida en Kaizen"

    process = models.ForeignKey(Process, on_delete=models.CASCADE, related_name="proposals")
    node_id = models.CharField(max_length=40, db_index=True)
    node_label = models.CharField(max_length=255, blank=True)
    text = models.TextField()
    changes_flow = models.BooleanField(default=False)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    kaizen = models.ForeignKey("kaizen.Kaizen", null=True, blank=True, on_delete=models.SET_NULL, related_name="proposals")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_comment = models.TextField(blank=True)

    class Meta:
        verbose_name = "propuesta de mejora"
        verbose_name_plural = "propuestas de mejora"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.process.code} propuesta {self.text[:40]}"


def action_priority(s, o, d):
    """AIAG-VDA FMEA Handbook (2019) PFMEA Action Priority: H / M / L."""
    if not (s and o and d):
        return ""
    def band_d(d):
        return 0 if d >= 7 else 1 if d >= 5 else 2 if d >= 2 else 3
    def band_o(o):
        return 0 if o >= 8 else 1 if o >= 6 else 2 if o >= 4 else 3 if o >= 2 else 4
    table = {
        "9-10": ["HHHH", "HHHH", "HHHM", "HMLL", "LLLL"],
        "7-8": ["HHHH", "HHHM", "HMMM", "MMLL", "LLLL"],
        "4-6": ["HHMM", "MMML", "MLLL", "LLLL", "LLLL"],
        "2-3": ["MMLL", "LLLL", "LLLL", "LLLL", "LLLL"],
        "1": ["LLLL"] * 5,
    }
    key = "9-10" if s >= 9 else "7-8" if s >= 7 else "4-6" if s >= 4 else "2-3" if s >= 2 else "1"
    return table[key][band_o(o)][band_d(d)]


def suggested_occurrence(failures_per_year: int) -> int:
    """Occurrence suggested from the real failure log (higher frequency -> higher O)."""
    for limit, o in ((0, 1), (1, 2), (3, 3), (6, 4), (12, 5), (24, 6), (52, 7), (104, 8), (365, 9)):
        if failures_per_year <= limit:
            return o
    return 10


class PfmeaItem(TimeStamped):
    objects = EmpresaManager("process__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """One PFMEA line (AIAG-VDA structure: function -> failure mode -> effect / cause -> controls -> S O D -> AP)."""

    RATING = [(i, str(i)) for i in range(1, 11)]

    process = models.ForeignKey(Process, on_delete=models.CASCADE, related_name="pfmea_items")
    node_id = models.CharField(max_length=40, blank=True, db_index=True)
    node_label = models.CharField(max_length=255, blank=True)
    function = models.CharField(max_length=255, blank=True, help_text="Función o requisito del paso del proceso")
    mode = models.ForeignKey(FailureMode, on_delete=models.PROTECT, related_name="pfmea_items")
    effect = models.TextField(blank=True)
    severity = models.PositiveSmallIntegerField(choices=RATING, null=True, blank=True)
    cause = models.TextField(blank=True)
    prevention_controls = models.TextField(blank=True)
    occurrence = models.PositiveSmallIntegerField(choices=RATING, null=True, blank=True)
    detection_controls = models.TextField(blank=True)
    detection = models.PositiveSmallIntegerField(choices=RATING, null=True, blank=True)
    special_characteristic = models.CharField(max_length=20, blank=True)
    recommended_action = models.TextField(blank=True)
    kaizen = models.ForeignKey("kaizen.Kaizen", null=True, blank=True, on_delete=models.SET_NULL, related_name="pfmea_items")
    severity_after = models.PositiveSmallIntegerField(choices=RATING, null=True, blank=True)
    occurrence_after = models.PositiveSmallIntegerField(choices=RATING, null=True, blank=True)
    detection_after = models.PositiveSmallIntegerField(choices=RATING, null=True, blank=True)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        verbose_name = "línea del AMEF"
        verbose_name_plural = "líneas del AMEF"
        ordering = ["process", "sort_order", "id"]

    def __str__(self):
        return f"{self.process.code} AMEF {self.mode}"

    @property
    def ap(self):
        return action_priority(self.severity, self.occurrence, self.detection)

    @property
    def ap_after(self):
        return action_priority(self.severity_after or self.severity, self.occurrence_after, self.detection_after)

    @property
    def rpn(self):
        return self.severity * self.occurrence * self.detection if (self.severity and self.occurrence and self.detection) else None
