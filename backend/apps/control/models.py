"""
Process control (ISO 9001 9.1.1 monitoring and measurement, 9.1.3 analysis, 10.2 corrective action).

Each process has indicators (KPIs) grouped by area / sub-area, like the team's Excel scorecard.
For every indicator:
  * a monthly plan and actual (bowler chart rules: up / down / range, monthly or cumulative,
    green >= 100 % of plan, amber >= 90 %, months not yet judged show "-");
  * raw observations (weekly / daily) that feed an individuals (I-MR) control chart;
  * a PDCA action log for months that miss the plan.
"""
from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.models import TimeStamped
from apps.orgs.managers import DeEmpresa, EmpresaManager


class Indicator(DeEmpresa, TimeStamped):
    objects = EmpresaManager("organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    class Direction(models.TextChoices):
        UP = "up", "Mayor es mejor"
        DOWN = "down", "Menor es mejor"
        RANGE = "range", "Dentro de un rango"

    class Kind(models.TextChoices):
        MONTHLY = "monthly", "Valor mensual"
        CUMULATIVE = "cumulative", "Acumulado (en lo que va del año)"

    class Lead(models.TextChoices):
        LAGGING = "lagging", "De resultado (rezagado)"
        LEADING = "leading", "Impulsor (adelantado)"

    process = models.ForeignKey("processes.Process", on_delete=models.CASCADE, related_name="indicators")
    code = models.CharField(max_length=20, blank=True)
    area = models.CharField(max_length=120, blank=True)
    sub_area = models.CharField(max_length=120, blank=True)
    name = models.CharField(max_length=200)
    definition = models.TextField(blank=True, help_text="Fórmula y fuente de datos (cómo se calcula)")
    unit = models.CharField(max_length=30, blank=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="indicators")
    direction = models.CharField(max_length=5, choices=Direction.choices, default=Direction.UP)
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.MONTHLY)
    lead_lag = models.CharField(max_length=8, choices=Lead.choices, default=Lead.LAGGING)
    target = models.FloatField(null=True, blank=True, help_text="Meta anual")
    range_low = models.FloatField(null=True, blank=True)
    range_high = models.FloatField(null=True, blank=True)
    previous_year = models.FloatField(null=True, blank=True, help_text="Resultado del año anterior (para el tablero de indicadores)")
    green_at = models.FloatField(default=100, help_text="% de desempeño para verde")
    amber_at = models.FloatField(default=90, help_text="% de desempeño para ámbar; por debajo es rojo")
    first_judged_month = models.PositiveSmallIntegerField(default=1, help_text="Indicadores de resultado: primer mes que se evalúa")
    decimals = models.PositiveSmallIntegerField(default=1)
    sort_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    limits_from = models.DateField(null=True, blank=True,
                                   help_text="Recalcular los límites de control a partir de esta fecha (después de un cambio documentado en el proceso)")
    metric = models.ForeignKey("metrics.Metric", null=True, blank=True, on_delete=models.SET_NULL, related_name="indicators",
                               help_text="Opcional: tomar las observaciones de una métrica del proceso o de una consulta a base de datos")

    class Meta:
        ordering = ["area", "sub_area", "sort_order", "id"]

    def __str__(self):
        return f"{self.process.code} {self.name}"


class IndicatorMonth(TimeStamped):
    objects = EmpresaManager("indicator__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """Bowler row values for one month: plan, actual and the cause / countermeasure comment."""
    indicator = models.ForeignKey(Indicator, on_delete=models.CASCADE, related_name="months")
    year = models.PositiveSmallIntegerField()
    month = models.PositiveSmallIntegerField()
    plan = models.FloatField(null=True, blank=True)
    actual = models.FloatField(null=True, blank=True)
    comment = models.TextField(blank=True, help_text="Causa, contramedida, responsable y fecha de recuperación")
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        unique_together = [("indicator", "year", "month")]
        ordering = ["year", "month"]


class Observation(TimeStamped):
    objects = EmpresaManager("indicator__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """Raw data point (weekly or daily) for the control chart and the weekly scorecard columns."""
    indicator = models.ForeignKey(Indicator, on_delete=models.CASCADE, related_name="observations")
    date = models.DateField()
    value = models.FloatField()
    note = models.CharField(max_length=255, blank=True)
    excluded = models.BooleanField(default=False, help_text="Excluido de los límites de control (se eliminó la causa asignable)")

    class Meta:
        ordering = ["date", "id"]
        unique_together = [("indicator", "date")]


class PdcaAction(TimeStamped):
    objects = EmpresaManager("indicator__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    """Improvement / corrective action for an indicator that misses its plan (PDCA log)."""

    class Stage(models.TextChoices):
        PLAN = "plan", "Planear"
        DO = "do", "Hacer"
        CHECK = "check", "Verificar"
        ACT = "act", "Actuar"
        CLOSED = "closed", "Cerrada"

    indicator = models.ForeignKey(Indicator, on_delete=models.CASCADE, related_name="actions")
    year = models.PositiveSmallIntegerField()
    month = models.PositiveSmallIntegerField(help_text="Mes cuyo resultado originó la acción")
    problem = models.TextField()
    cause = models.TextField(blank=True)
    countermeasure = models.TextField(blank=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="pdca_actions")
    due_date = models.DateField(null=True, blank=True)
    stage = models.CharField(max_length=6, choices=Stage.choices, default=Stage.PLAN)
    result = models.TextField(blank=True, help_text="Verificar: qué mostraron los datos después de la contramedida")
    kaizen = models.ForeignKey("kaizen.Kaizen", null=True, blank=True, on_delete=models.SET_NULL, related_name="pdca_actions")
    closed_on = models.DateField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-year", "-month", "-id"]

    @property
    def is_overdue(self):
        return self.stage != self.Stage.CLOSED and self.due_date is not None and self.due_date < timezone.localdate()

    def save(self, *args, **kwargs):
        if self.stage == self.Stage.CLOSED and not self.closed_on:
            self.closed_on = timezone.localdate()
        if self.stage != self.Stage.CLOSED:
            self.closed_on = None
        super().save(*args, **kwargs)
