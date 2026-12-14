from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.accounts.serializers import UserBriefSerializer

from .models import Indicator, IndicatorMonth, Observation, PdcaAction
from apps.accounts.serializers import MiembroField

User = get_user_model()


class IndicatorSerializer(serializers.ModelSerializer):
    owner = UserBriefSerializer(read_only=True)
    owner_id = MiembroField(source="owner", allow_null=True, required=False, write_only=True)
    process_code = serializers.CharField(source="process.code", read_only=True)
    process_name = serializers.CharField(source="process.name", read_only=True)

    class Meta:
        model = Indicator
        fields = ["id", "process", "process_code", "process_name", "code", "area", "sub_area", "name", "definition", "unit", "owner",
                  "owner_id", "direction", "kind", "lead_lag", "target", "range_low", "range_high", "previous_year", "green_at", "amber_at",
                  "first_judged_month", "limits_from", "decimals", "sort_order", "is_active", "metric", "updated_at"]

    def validate(self, data):
        d = data.get("direction", getattr(self.instance, "direction", "up"))
        lo = data.get("range_low", getattr(self.instance, "range_low", None))
        hi = data.get("range_high", getattr(self.instance, "range_high", None))
        if d == "range" and (lo is None or hi is None or lo > hi):
            raise serializers.ValidationError({"range_low": "Un indicador de rango necesita un límite inferior y uno superior (inferior <= superior)."})
        ga = data.get("green_at", getattr(self.instance, "green_at", 100))
        aa = data.get("amber_at", getattr(self.instance, "amber_at", 90))
        if aa > ga:
            raise serializers.ValidationError({"amber_at": "El umbral ámbar debe ser menor o igual al umbral verde."})
        fj = data.get("first_judged_month", getattr(self.instance, "first_judged_month", 1))
        if not 1 <= fj <= 12:
            raise serializers.ValidationError({"first_judged_month": "Usa un mes del 1 al 12."})
        return data


class IndicatorMonthSerializer(serializers.ModelSerializer):
    class Meta:
        model = IndicatorMonth
        fields = ["id", "indicator", "year", "month", "plan", "actual", "comment", "updated_at"]

    def validate_month(self, v):
        if not 1 <= v <= 12:
            raise serializers.ValidationError("El mes debe estar entre 1 y 12.")
        return v


class ObservationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Observation
        fields = ["id", "indicator", "date", "value", "note", "excluded"]


class PdcaActionSerializer(serializers.ModelSerializer):
    owner = UserBriefSerializer(read_only=True)
    owner_id = MiembroField(source="owner", allow_null=True, required=False, write_only=True)
    indicator_name = serializers.CharField(source="indicator.name", read_only=True)
    process = serializers.IntegerField(source="indicator.process_id", read_only=True)
    process_code = serializers.CharField(source="indicator.process.code", read_only=True)
    kaizen_code = serializers.CharField(source="kaizen.code", read_only=True, default=None)
    is_overdue = serializers.BooleanField(read_only=True)

    class Meta:
        model = PdcaAction
        fields = ["id", "indicator", "indicator_name", "process", "process_code", "year", "month", "problem", "cause", "countermeasure",
                  "owner", "owner_id", "due_date", "stage", "result", "kaizen", "kaizen_code", "closed_on", "is_overdue", "created_at"]
        read_only_fields = ["closed_on", "kaizen"]

    def validate(self, data):
        stage = data.get("stage", getattr(self.instance, "stage", "plan"))
        result = data.get("result", getattr(self.instance, "result", ""))
        if stage == PdcaAction.Stage.CLOSED and not (result or "").strip():
            raise serializers.ValidationError({"result": "Registra el resultado (etapa Verificar) antes de cerrar la acción."})
        return data
