"""
Process performance metrics (ISO 9001 9.1 monitoring, measurement, analysis and evaluation).

A Metric belongs to a process and gets its values either from a read-only SQL query against an
external database (DataSource) or from points entered by hand / imported from CSV.
Connection strings never live in this database: a DataSource names an environment variable
(set in .env on the server) that holds the connection URL.
"""
from django.conf import settings
from django.db import models

from apps.core.models import TimeStamped
from apps.orgs.managers import DeEmpresa, EmpresaManager


class DataSource(DeEmpresa, TimeStamped):
    objects = EmpresaManager("organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    class Kind(models.TextChoices):
        POSTGRESQL = "postgresql", "PostgreSQL"
        SQLITE = "sqlite", "Archivo SQLite"
        MSSQL = "mssql", "Microsoft SQL Server (ODBC)"

    name = models.CharField(max_length=120)
    kind = models.CharField(max_length=12, choices=Kind.choices)
    env_var = models.CharField(
        max_length=80,
        help_text="Nombre de la variable de entorno que contiene la URL o ruta de conexión, p. ej. PLEXO_DS_VENTAS",
    )
    description = models.TextField(blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    def __str__(self):
        return self.name

    class Meta:
        verbose_name = "fuente de datos"
        verbose_name_plural = "fuentes de datos"
        constraints = [models.UniqueConstraint(fields=["organization", "name"], name="uniq_datasource_name_por_empresa")]


class Metric(DeEmpresa, TimeStamped):
    objects = EmpresaManager("organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    class Direction(models.TextChoices):
        LOWER = "lower", "Menor es mejor"
        HIGHER = "higher", "Mayor es mejor"

    class Aggregation(models.TextChoices):
        NONE = "none", "Puntos sin agrupar"
        DAY = "day", "Promedio diario"
        WEEK = "week", "Promedio semanal"
        MONTH = "month", "Promedio mensual"

    process = models.ForeignKey("processes.Process", on_delete=models.CASCADE, related_name="metrics")
    name = models.CharField(max_length=150)
    unit = models.CharField(max_length=30, blank=True)
    direction = models.CharField(max_length=6, choices=Direction.choices, default=Direction.LOWER)
    target = models.FloatField(null=True, blank=True)
    source = models.ForeignKey(DataSource, null=True, blank=True, on_delete=models.SET_NULL, related_name="metrics")
    query = models.TextField(
        blank=True,
        help_text="SELECT de solo lectura que devuelve dos columnas: una fecha (o fecha y hora) y un número. Déjalo vacío para capturar los puntos a mano.",
    )
    aggregation = models.CharField(max_length=6, choices=Aggregation.choices, default=Aggregation.NONE)
    description = models.TextField(blank=True)

    class Meta:
        verbose_name = "métrica"
        verbose_name_plural = "métricas"
        ordering = ["process", "name"]

    def __str__(self):
        return f"{self.process.code} {self.name}"


class MetricPoint(models.Model):
    objects = EmpresaManager("metric__organization")
    all_objects = models.Manager()  # sin filtro: solo comandos y administración

    metric = models.ForeignKey(Metric, on_delete=models.CASCADE, related_name="points")
    date = models.DateField()
    value = models.FloatField()
    note = models.CharField(max_length=255, blank=True)

    class Meta:
        verbose_name = "punto de métrica"
        verbose_name_plural = "puntos de métrica"
        ordering = ["date", "id"]

    @property
    def process_id(self):
        return self.metric.process_id
