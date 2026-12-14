from rest_framework.exceptions import PermissionDenied
from django.conf import settings
import csv
import io
from datetime import date

from django.shortcuts import get_object_or_404
from django.utils.dateparse import parse_date
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.accounts.models import Role
from apps.audit import service as audit

from .engine import QueryError, aggregate, before_after, run_query
from .models import DataSource, Metric, MetricPoint
from .serializers import DataSourceSerializer, MetricPointSerializer, MetricSerializer


def series_for(metric):
    if metric.query and metric.source:
        pts = run_query(metric.source, metric.query)
    else:
        pts = [(p.date, p.value) for p in metric.points.all()]
    return aggregate(pts, metric.aggregation)


class DataSourceViewSet(viewsets.ModelViewSet):
    queryset = DataSource.objects.all().order_by("name")
    serializer_class = DataSourceSerializer
    write_role = Role.ADMIN
    read_role = Role.EDITOR
    http_method_names = ["get", "post", "patch", "delete"]

    def _solo_si_activas(self):
        if not settings.EXTERNAL_DATASOURCES_ENABLED:
            raise PermissionDenied("Las conexiones a bases de datos externas están desactivadas en este servicio.")

    def create(self, request, *args, **kwargs):
        self._solo_si_activas()  # antes de validar: la respuesta es "desactivado", no un error de datos
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        self._solo_si_activas()
        return super().update(request, *args, **kwargs)

    def perform_create(self, serializer):
        ds = serializer.save(created_by=self.request.user)
        audit.log("datasource_created", ds, changes={"kind": ds.kind, "env_var": ds.env_var})

    def perform_update(self, serializer):
        ch = audit.diff(serializer.instance, serializer.validated_data, ["name", "kind", "env_var"])
        ds = serializer.save()
        audit.log("datasource_updated", ds, changes=ch)

    def perform_destroy(self, instance):
        audit.log("datasource_deleted", instance)
        instance.delete()

    @action(detail=True, methods=["post"])
    def test(self, request, pk=None):
        ds = self.get_object()
        sql = request.data.get("query") or "SELECT CURRENT_DATE, 1"
        if ds.kind == "sqlite" and not request.data.get("query"):
            sql = "SELECT date('now'), 1"
        try:
            rows = run_query(ds, sql)
        except QueryError as e:
            return Response({"ok": False, "detail": str(e)}, status=400)
        except Exception as e:  # driver errors: show the message, never the connection string
            return Response({"ok": False, "detail": f"{type(e).__name__}: {str(e)[:300]}"}, status=400)
        return Response({"ok": True, "rows": len(rows), "sample": [[d.isoformat(), v] for d, v in rows[:10]]})


class MetricViewSet(viewsets.ModelViewSet):
    queryset = Metric.objects.select_related("source", "process")
    serializer_class = MetricSerializer
    filterset_fields = ["process", "source"]
    http_method_names = ["get", "post", "patch", "delete"]

    def perform_create(self, serializer):
        m = serializer.save()
        audit.log("metric_created", m, changes={"name": m.name, "source": m.source_id})

    def perform_update(self, serializer):
        ch = audit.diff(serializer.instance, serializer.validated_data, ["name", "unit", "direction", "target", "source", "query", "aggregation"])
        m = serializer.save()
        audit.log("metric_updated", m, changes=ch)

    def perform_destroy(self, instance):
        audit.log("metric_deleted", instance)
        instance.delete()

    @action(detail=True, methods=["get"])
    def series(self, request, pk=None):
        from apps.kaizen.models import Kaizen

        m = self.get_object()
        try:
            pts = series_for(m)
        except QueryError as e:
            return Response({"detail": str(e)}, status=400)
        except Exception as e:
            return Response({"detail": f"{type(e).__name__}: {str(e)[:300]}"}, status=400)
        markers = [
            {"kaizen": k.id, "code": k.code, "title": k.title, "date": k.implemented_on}
            for k in Kaizen.objects.filter(process=m.process).exclude(implemented_on=None).order_by("implemented_on")
        ]
        return Response({"metric": MetricSerializer(m).data, "points": [{"date": d, "value": v} for d, v in pts], "markers": markers})

    @action(detail=True, methods=["get"])
    def analysis(self, request, pk=None):
        from apps.kaizen.models import Kaizen

        m = self.get_object()
        split = None
        kz = request.query_params.get("kaizen")
        if kz:
            k = get_object_or_404(Kaizen, pk=kz, process=m.process)
            split = k.implemented_on
            if not split:
                raise ValidationError("Primero captura la fecha de implementación del Kaizen.")
        elif request.query_params.get("date"):
            split = parse_date(request.query_params["date"])
        if not split:
            raise ValidationError("Envía ?kaizen=<id> o ?date=AAAA-MM-DD.")
        try:
            pts = series_for(m)
        except (QueryError, Exception) as e:
            return Response({"detail": str(e)[:300]}, status=400)
        res = before_after(pts, split, m.direction)
        if m.target is not None and res["mean_after"] is not None:
            res["meets_target"] = res["mean_after"] <= m.target if m.direction == "lower" else res["mean_after"] >= m.target
        return Response(res)

    @action(detail=True, methods=["post"], url_path="import")
    def import_points(self, request, pk=None):
        """Paste or upload CSV with two columns: date,value (header optional)."""
        m = self.get_object()
        text = request.data.get("csv")
        if not text and request.FILES.get("file"):
            text = request.FILES["file"].read().decode("utf-8-sig", errors="replace")
        if not text:
            raise ValidationError("Envía el texto CSV o un archivo.")
        added, errors = 0, []
        for i, row in enumerate(csv.reader(io.StringIO(text))):
            if len(row) < 2 or not row[0].strip():
                continue
            d = parse_date(row[0].strip()[:10])
            try:
                v = float(row[1].strip().replace(",", ""))
            except ValueError:
                v = None
            if d is None or v is None:
                if i > 0:
                    errors.append(i + 1)
                continue
            MetricPoint.objects.create(metric=m, date=d, value=v, note=(row[2].strip()[:255] if len(row) > 2 else ""))
            added += 1
        audit.log("metric_points_imported", m, changes={"added": added, "bad_rows": errors[:20]})
        return Response({"added": added, "bad_rows": errors})


class MetricPointViewSet(viewsets.ModelViewSet):
    queryset = MetricPoint.objects.select_related("metric")
    serializer_class = MetricPointSerializer
    filterset_fields = ["metric"]
    http_method_names = ["get", "post", "patch", "delete"]
