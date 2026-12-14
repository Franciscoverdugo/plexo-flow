"""
Kaizen events and improvement actions (ISO 9001 10.2 nonconformity and corrective action,
10.3 continual improvement). Each Kaizen follows PDCA and ends with a recorded check of
effectiveness - ISO 9001 10.2.1 d) "review the effectiveness of any corrective action taken".
"""
from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.models import Sequence, TimeStamped
from apps.orgs.managers import DeEmpresa, EmpresaManager


TIME_UNIT_HOURS = {"min": 1 / 60, "h": 1.0, "d": 8.0}


class Kaizen(DeEmpresa, TimeStamped):
    objects = EmpresaManager("organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """
    Improvement record. ``kind`` keeps the model ready for DMAIC projects (Green Belt / Black Belt):
    a Kaizen and a DMAIC project share the review, savings validation and triple-constraint fields;
    DMAIC phases will hang off ``charter`` later.

    Review flow (anyone can propose, the Black Belt decides):
        submitted -> accepted -> PDCA (plan/do/check/act) -> savings validated -> closed
                  -> returned (needs more information) / rejected
    """

    class Kind(models.TextChoices):
        KAIZEN = "kaizen", "Kaizen"
        JUST_DO_IT = "jdi", "Hazlo ya (mejora rápida)"
        GREEN_BELT = "gb", "Proyecto Green Belt (DMAIC)"
        BLACK_BELT = "bb", "Proyecto Black Belt (DMAIC)"

    class Review(models.TextChoices):
        SUBMITTED = "submitted", "En espera de revisión del Black Belt"
        RETURNED = "returned", "Regresado para más información"
        ACCEPTED = "accepted", "Aceptado"
        REJECTED = "rejected", "Rechazado"

    class SavingsStatus(models.TextChoices):
        NOT_CLAIMED = "not_claimed", "No declarado"
        CLAIMED = "claimed", "Declarado: en espera de validación"
        VALIDATED = "validated", "Validado"
        REJECTED = "rejected", "No validado"

    class SavingsType(models.TextChoices):
        HARD = "hard", "Ahorro duro (impacto en el estado de resultados)"
        SOFT = "soft", "Ahorro suave (capacidad liberada)"
        AVOIDANCE = "avoidance", "Costo evitado"

    class Stage(models.TextChoices):
        PLAN = "plan", "Planear"
        DO = "do", "Hacer"
        CHECK = "check", "Verificar"
        ACT = "act", "Actuar"
        CLOSED = "closed", "Cerrado"
        CANCELLED = "cancelled", "Cancelado"

    class Waste(models.TextChoices):
        WAITING = "waiting", "Espera"
        TRANSPORTATION = "transportation", "Transporte"
        OVERPROCESSING = "overprocessing", "Sobreprocesamiento"
        INVENTORY = "inventory", "Inventario"
        MOTION = "motion", "Movimiento"
        DEFECTS = "defects", "Defectos"
        OVERPRODUCTION = "overproduction", "Sobreproducción"
        TALENT = "talent", "Talento no aprovechado"

    class Ecrs(models.TextChoices):
        ELIMINATE = "eliminate", "Eliminar"
        COMBINE = "combine", "Combinar"
        REARRANGE = "rearrange", "Reordenar"
        SIMPLIFY = "simplify", "Simplificar"
        STANDARDIZE = "standardize", "Estandarizar"
        AUTOMATE = "automate", "Automatizar"

    class Effectiveness(models.TextChoices):
        PENDING = "pending", "Pendiente de verificar"
        EFFECTIVE = "effective", "Eficaz"
        NOT_EFFECTIVE = "not_effective", "No eficaz"

    code = models.CharField(max_length=20, editable=False)
    kind = models.CharField(max_length=8, choices=Kind.choices, default=Kind.KAIZEN)
    charter = models.JSONField(default=dict, blank=True, help_text="Reservado para el acta del proyecto DMAIC y sus revisiones de fase")
    process = models.ForeignKey("processes.Process", on_delete=models.CASCADE, related_name="kaizens")
    node_id = models.CharField(max_length=40, blank=True, db_index=True)
    node_label = models.CharField(max_length=255, blank=True)
    title = models.CharField(max_length=200)
    problem = models.TextField(blank=True)
    root_cause = models.TextField(blank=True)
    countermeasure = models.TextField(blank=True)
    waste = models.CharField(max_length=20, choices=Waste.choices, blank=True)
    ecrs = models.CharField(max_length=20, choices=Ecrs.choices, blank=True)
    changes_flow = models.BooleanField(default=False)
    stage = models.CharField(max_length=10, choices=Stage.choices, default=Stage.PLAN)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="owned_kaizens")
    due_date = models.DateField(null=True, blank=True)
    time_before = models.FloatField(null=True, blank=True)
    time_after = models.FloatField(null=True, blank=True)
    implemented_on = models.DateField(null=True, blank=True, help_text="Fecha en que el cambio entró en operación; divide los datos de la métrica en antes y después")
    implemented_in_revision = models.ForeignKey("processes.ProcessRevision", null=True, blank=True, on_delete=models.SET_NULL, related_name="kaizens")
    metric = models.ForeignKey("metrics.Metric", null=True, blank=True, on_delete=models.SET_NULL, related_name="kaizens")
    effectiveness = models.CharField(max_length=15, choices=Effectiveness.choices, default=Effectiveness.PENDING)
    effectiveness_notes = models.TextField(blank=True)
    verified_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    verified_at = models.DateTimeField(null=True, blank=True)
    standardization = models.TextField(blank=True, help_text="Actuar: qué se estandarizó (instructivo de trabajo, guía de solución de problemas, capacitación)")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    closed_at = models.DateTimeField(null=True, blank=True)

    # --- Black Belt review of the proposal --------------------------------------------------
    review_status = models.CharField(max_length=10, choices=Review.choices, default=Review.SUBMITTED)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_comment = models.TextField(blank=True)

    # --- Savings (time and money), validated by a Black Belt ------------------------------
    time_unit = models.CharField(max_length=3, choices=[("min", "minutos"), ("h", "horas"), ("d", "días (8 h)")], default="h")
    annual_volume = models.PositiveIntegerField(null=True, blank=True, help_text="Cuántas veces al año se realiza el paso")
    labor_rate = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True, help_text="Costo por hora de mano de obra")
    other_savings_annual = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True,
                                               help_text="Ahorros anuales en material, desperdicio, fletes u otros")
    currency = models.CharField(max_length=3, default="USD")
    savings_type = models.CharField(max_length=10, choices=SavingsType.choices, default=SavingsType.SOFT)
    savings_status = models.CharField(max_length=12, choices=SavingsStatus.choices, default=SavingsStatus.NOT_CLAIMED)
    validated_hours_annual = models.FloatField(null=True, blank=True)
    validated_savings_annual = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    savings_validated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    savings_validated_at = models.DateTimeField(null=True, blank=True)
    savings_notes = models.TextField(blank=True)

    # --- Triple constraint: time, cost, scope ---------------------------------------------
    planned_start = models.DateField(null=True, blank=True)
    actual_finish = models.DateField(null=True, blank=True, help_text="Fecha en que se terminó la mejora (la fecha compromiso es el fin planeado)")
    budget = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True, help_text="Costo planeado de implementación")
    actual_cost = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    scope_planned = models.TextField(blank=True, help_text="Entregables comprometidos, uno por línea")
    scope_delivered_pct = models.PositiveSmallIntegerField(null=True, blank=True, help_text="0-100")

    class Meta:
        verbose_name = "Kaizen"
        verbose_name_plural = "Kaizens"
        constraints = [models.UniqueConstraint(fields=["organization", "code"], name="uniq_kaizen_code_por_empresa")]
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.code} {self.title}"

    def save(self, *args, **kwargs):
        if not self.code:
            self.code = Sequence.next_code("KZN")
        if self.stage == self.Stage.CLOSED and not self.closed_at:
            self.closed_at = timezone.now()
        super().save(*args, **kwargs)

    @property
    def savings(self):
        if self.time_before is None or self.time_after is None:
            return None
        return round(self.time_before - self.time_after, 4)

    # Estimated (claimed) annual savings, before Black Belt validation.
    @property
    def est_hours_annual(self):
        if self.savings is None or not self.annual_volume:
            return None
        return round(self.savings * TIME_UNIT_HOURS.get(self.time_unit, 1.0) * self.annual_volume, 1)

    @property
    def est_savings_annual(self):
        hours = self.est_hours_annual
        labor = float(hours * float(self.labor_rate)) if hours is not None and self.labor_rate is not None else 0.0
        other = float(self.other_savings_annual or 0)
        if hours is None and self.other_savings_annual is None:
            return None
        return round(labor + other, 2)

    # Triple constraint indicators (PMBOK-style: SPI-like schedule ratio, CPI, scope delivered).
    @property
    def schedule_variance_days(self):
        """Positive = late, negative = early. Uses today for unfinished work past its due date."""
        if not self.due_date:
            return None
        end = self.actual_finish or (timezone.localdate() if self.stage not in (self.Stage.CLOSED, self.Stage.CANCELLED) else None)
        if end is None:
            return None
        if not self.actual_finish and end <= self.due_date:
            return None
        return (end - self.due_date).days

    @property
    def on_time(self):
        if not self.actual_finish or not self.due_date:
            return None
        return self.actual_finish <= self.due_date

    @property
    def cost_variance(self):
        if self.budget is None or self.actual_cost is None:
            return None
        return round(float(self.budget) - float(self.actual_cost), 2)

    @property
    def cpi(self):
        if self.budget is None or not self.actual_cost:
            return None
        return round(float(self.budget) / float(self.actual_cost), 2)

    @property
    def roi(self):
        """Validated annual savings / actual cost."""
        if self.validated_savings_annual is None or not self.actual_cost:
            return None
        return round(float(self.validated_savings_annual) / float(self.actual_cost), 1)

    @property
    def triple_constraint(self):
        """Green / amber / red per constraint and an overall score 0-100 (mean of the three)."""
        def band(v, green, amber, higher=True):
            if v is None:
                return None
            if higher:
                return "green" if v >= green else "amber" if v >= amber else "red"
            return "green" if v <= green else "amber" if v <= amber else "red"

        sv = self.schedule_variance_days
        planned_days = (self.due_date - self.planned_start).days if self.due_date and self.planned_start else None
        time_score = None
        if sv is not None:
            time_score = 100.0 if sv <= 0 else max(0.0, 100.0 - 100.0 * sv / max(planned_days or 30, 1))
        cost_score = min(100.0, 100.0 * self.cpi) if self.cpi is not None else None
        scope_score = float(self.scope_delivered_pct) if self.scope_delivered_pct is not None else None
        scores = [x for x in (time_score, cost_score, scope_score) if x is not None]
        return {
            "time": {"variance_days": sv, "score": None if time_score is None else round(time_score), "status": band(time_score, 95, 80)},
            "cost": {"budget": None if self.budget is None else float(self.budget),
                     "actual": None if self.actual_cost is None else float(self.actual_cost),
                     "variance": self.cost_variance, "cpi": self.cpi, "status": band(cost_score, 95, 85)},
            "scope": {"delivered_pct": self.scope_delivered_pct, "status": band(scope_score, 95, 80)},
            "score": round(sum(scores) / len(scores)) if scores else None,
        }


class ActionItem(TimeStamped):
    objects = EmpresaManager("kaizen__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    class Status(models.TextChoices):
        OPEN = "open", "Abierta"
        IN_PROGRESS = "in_progress", "En proceso"
        DONE = "done", "Terminada"
        CANCELLED = "cancelled", "Cancelada"

    kaizen = models.ForeignKey(Kaizen, on_delete=models.CASCADE, related_name="actions")
    description = models.TextField()
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="actions")
    due_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.OPEN)
    completed_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        verbose_name = "acción"
        verbose_name_plural = "acciones"
        ordering = ["due_date", "id"]

    def __str__(self):
        return f"{self.kaizen.code} acción {self.description[:40]}"

    @property
    def process_id(self):
        return self.kaizen.process_id

    @property
    def is_overdue(self):
        return self.status in (self.Status.OPEN, self.Status.IN_PROGRESS) and self.due_date is not None and self.due_date < timezone.localdate()

    def save(self, *args, **kwargs):
        if self.status == self.Status.DONE and not self.completed_at:
            self.completed_at = timezone.now()
        if self.status != self.Status.DONE:
            self.completed_at = None
        super().save(*args, **kwargs)


class ImprovementTarget(DeEmpresa, TimeStamped):
    objects = EmpresaManager("organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """Yearly continuous-improvement goals, shown as plan vs actual on the dashboard (bowler)."""
    year = models.PositiveSmallIntegerField()
    savings_target = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    hours_target = models.FloatField(default=0)
    kaizen_target = models.PositiveIntegerField(default=0)
    currency = models.CharField(max_length=3, default="USD")

    class Meta:
        verbose_name = "meta de mejora"
        verbose_name_plural = "metas de mejora"
        constraints = [models.UniqueConstraint(fields=["organization", "year"], name="uniq_improvementtarget_year_por_empresa")]
        ordering = ["-year"]

    def __str__(self):
        return f"Metas de mejora continua {self.year}"
