from rest_framework import serializers

from .models import DataSource, Metric, MetricPoint


class DataSourceSerializer(serializers.ModelSerializer):
    configured = serializers.SerializerMethodField()

    class Meta:
        model = DataSource
        fields = ["id", "name", "kind", "env_var", "description", "configured", "created_at"]

    def get_configured(self, obj):
        import os

        return bool(os.environ.get(obj.env_var or ""))

    def validate_env_var(self, v):
        import re

        if not re.fullmatch(r"PLEXO_DS_[A-Z0-9_]{1,60}", v or ""):
            raise serializers.ValidationError("Usa un nombre como PLEXO_DS_MI_FUENTE (prefijo PLEXO_DS_, mayúsculas, dígitos y guiones bajos).")
        return v


class MetricSerializer(serializers.ModelSerializer):
    source_name = serializers.CharField(source="source.name", read_only=True, default=None)
    points_count = serializers.SerializerMethodField()

    class Meta:
        model = Metric
        fields = ["id", "process", "name", "unit", "direction", "target", "source", "source_name", "query", "aggregation",
                  "description", "points_count", "created_at"]

    def get_points_count(self, obj):
        return obj.points.count()

    def validate(self, data):
        from .engine import QueryError, validate_query

        q = data.get("query", getattr(self.instance, "query", ""))
        src = data.get("source", getattr(self.instance, "source", None))
        if q:
            if not src:
                raise serializers.ValidationError({"source": "Elige una fuente de datos para la consulta."})
            try:
                validate_query(q)
            except QueryError as e:
                raise serializers.ValidationError({"query": str(e)})
        return data


class MetricPointSerializer(serializers.ModelSerializer):
    class Meta:
        model = MetricPoint
        fields = ["id", "metric", "date", "value", "note"]
