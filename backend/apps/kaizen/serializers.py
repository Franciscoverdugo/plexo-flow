from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.accounts.serializers import UserBriefSerializer

from .models import ActionItem, ImprovementTarget, Kaizen
from apps.accounts.serializers import MiembroField

User = get_user_model()


class ActionItemSerializer(serializers.ModelSerializer):
    owner = UserBriefSerializer(read_only=True)
    owner_id = MiembroField(source="owner", allow_null=True, required=False, write_only=True)
    is_overdue = serializers.BooleanField(read_only=True)
    kaizen_code = serializers.CharField(source="kaizen.code", read_only=True)
    kaizen_title = serializers.CharField(source="kaizen.title", read_only=True)
    process = serializers.IntegerField(source="kaizen.process_id", read_only=True)
    process_code = serializers.CharField(source="kaizen.process.code", read_only=True)

    class Meta:
        model = ActionItem
        fields = ["id", "kaizen", "kaizen_code", "kaizen_title", "process", "process_code", "description", "owner", "owner_id",
                  "due_date", "status", "completed_at", "notes", "is_overdue", "created_at"]
        read_only_fields = ["completed_at"]


class KaizenSerializer(serializers.ModelSerializer):
    owner = UserBriefSerializer(read_only=True)
    owner_id = MiembroField(source="owner", allow_null=True, required=False, write_only=True)
    created_by = UserBriefSerializer(read_only=True)
    verified_by = UserBriefSerializer(read_only=True)
    reviewed_by = UserBriefSerializer(read_only=True)
    savings_validated_by = UserBriefSerializer(read_only=True)
    process_code = serializers.CharField(source="process.code", read_only=True)
    process_name = serializers.CharField(source="process.name", read_only=True)
    revision_number = serializers.IntegerField(source="implemented_in_revision.number", read_only=True, default=None)
    savings = serializers.FloatField(read_only=True)
    est_hours_annual = serializers.FloatField(read_only=True)
    est_savings_annual = serializers.FloatField(read_only=True)
    schedule_variance_days = serializers.IntegerField(read_only=True)
    on_time = serializers.BooleanField(read_only=True, allow_null=True)
    cost_variance = serializers.FloatField(read_only=True)
    cpi = serializers.FloatField(read_only=True)
    roi = serializers.FloatField(read_only=True)
    triple_constraint = serializers.JSONField(read_only=True)
    actions = ActionItemSerializer(many=True, read_only=True)
    open_actions = serializers.SerializerMethodField()

    class Meta:
        model = Kaizen
        fields = ["id", "code", "kind", "process", "process_code", "process_name", "node_id", "node_label", "title", "problem", "root_cause",
                  "countermeasure", "waste", "ecrs", "changes_flow", "stage", "owner", "owner_id", "created_by", "due_date", "time_before",
                  "time_after", "time_unit", "savings", "annual_volume", "labor_rate", "other_savings_annual", "currency", "savings_type",
                  "est_hours_annual", "est_savings_annual", "savings_status", "validated_hours_annual", "validated_savings_annual",
                  "savings_validated_by", "savings_validated_at", "savings_notes",
                  "planned_start", "actual_finish", "budget", "actual_cost", "scope_planned", "scope_delivered_pct",
                  "schedule_variance_days", "on_time", "cost_variance", "cpi", "roi", "triple_constraint",
                  "review_status", "reviewed_by", "reviewed_at", "review_comment",
                  "implemented_on", "implemented_in_revision", "revision_number", "metric", "effectiveness",
                  "effectiveness_notes", "verified_by", "verified_at", "standardization", "actions", "open_actions", "created_at",
                  "updated_at", "closed_at"]
        read_only_fields = ["code", "effectiveness", "verified_by", "verified_at", "implemented_in_revision", "closed_at",
                            "review_status", "reviewed_at", "review_comment", "validated_hours_annual", "validated_savings_annual",
                            "savings_validated_at", "charter"]

    def get_open_actions(self, obj):
        return sum(1 for a in obj.actions.all() if a.status in ("open", "in_progress"))

    def validate_scope_delivered_pct(self, v):
        if v is not None and not 0 <= v <= 100:
            raise serializers.ValidationError("Usa un porcentaje entre 0 y 100.")
        return v

    def validate_savings_status(self, v):
        # The author can claim savings (or withdraw a claim); only the Black Belt validates.
        if v not in (Kaizen.SavingsStatus.NOT_CLAIMED, Kaizen.SavingsStatus.CLAIMED):
            raise serializers.ValidationError("Los ahorros los valida un Black Belt con la acción de validar ahorros.")
        if self.instance and self.instance.savings_status == Kaizen.SavingsStatus.VALIDATED and v != Kaizen.SavingsStatus.VALIDATED:
            raise serializers.ValidationError("Los ahorros ya están validados.")
        return v

    def validate(self, data):
        inst = self.instance
        stage = data.get("stage", getattr(inst, "stage", Kaizen.Stage.PLAN))
        review = getattr(inst, "review_status", Kaizen.Review.SUBMITTED)
        if stage not in (Kaizen.Stage.PLAN, Kaizen.Stage.CANCELLED) and review != Kaizen.Review.ACCEPTED:
            raise serializers.ValidationError({"stage": "Un Black Belt debe aceptar el Kaizen antes de que pase de la etapa Planear."})
        if stage == Kaizen.Stage.CLOSED:
            eff = getattr(inst, "effectiveness", Kaizen.Effectiveness.PENDING)
            if eff == Kaizen.Effectiveness.PENDING:
                raise serializers.ValidationError({"stage": "Verifica la eficacia (etapa Verificar) antes de cerrar el Kaizen."})
            open_actions = inst.actions.filter(status__in=["open", "in_progress"]).count() if inst else 0
            if open_actions:
                raise serializers.ValidationError({"stage": f"Todavía hay {open_actions} acción(es) abierta(s)."})
            if getattr(inst, "savings_status", None) == Kaizen.SavingsStatus.CLAIMED:
                raise serializers.ValidationError({"stage": "Los ahorros declarados están esperando la validación del Black Belt."})
        if data.get("savings_status") == Kaizen.SavingsStatus.CLAIMED:
            merged = {f: data.get(f, getattr(inst, f, None)) for f in ("time_before", "time_after", "annual_volume", "other_savings_annual")}
            has_time = None not in (merged["time_before"], merged["time_after"]) and merged["annual_volume"]
            if not has_time and merged["other_savings_annual"] is None:
                raise serializers.ValidationError({"savings_status": "Antes de declarar ahorros, captura el tiempo antes/después con el volumen anual, u otros ahorros anuales."})
        return data


class ImprovementTargetSerializer(serializers.ModelSerializer):
    class Meta:
        model = ImprovementTarget
        fields = ["id", "year", "savings_target", "hours_target", "kaizen_target", "currency"]
