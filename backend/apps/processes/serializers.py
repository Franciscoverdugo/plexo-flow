from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.accounts.serializers import UserBriefSerializer

from .flow import map_metrics
from .models import Failure, FailureMode, FailurePhoto, PfmeaItem, Process, ProcessLink, ProcessRevision, Proposal, RevisionState
from apps.accounts.serializers import MiembroField


class RevisionBriefSerializer(serializers.ModelSerializer):
    created_by = UserBriefSerializer(read_only=True)
    approved_by = UserBriefSerializer(read_only=True)
    submitted_by = UserBriefSerializer(read_only=True)
    metrics = serializers.SerializerMethodField()

    class Meta:
        model = ProcessRevision
        fields = ["id", "number", "state", "change_summary", "created_by", "created_at", "updated_at", "submitted_by", "submitted_at",
                  "approved_by", "approved_at", "review_comment", "effective_date", "next_review_date", "superseded_at", "metrics",
                  "content_sha256", "signature_meaning"]

    def get_metrics(self, obj):
        c = obj.content or {}
        return {"asis": map_metrics(c.get("asis")), "tobe": map_metrics(c.get("tobe")) if c.get("tobe") else None}


class RevisionSerializer(RevisionBriefSerializer):
    process_code = serializers.CharField(source="process.code", read_only=True)
    process_name = serializers.CharField(source="process.name", read_only=True)

    class Meta(RevisionBriefSerializer.Meta):
        fields = RevisionBriefSerializer.Meta.fields + ["process", "process_code", "process_name", "content"]
        read_only_fields = ["process", "number", "state"]

    def validate_content(self, value):
        if not isinstance(value, dict) or "asis" not in value:
            raise serializers.ValidationError("El contenido debe incluir el mapa actual.")
        for key in ("asis", "tobe"):
            m = value.get(key)
            if m is None:
                continue
            if not isinstance(m, dict) or not isinstance(m.get("nodes", []), list) or not isinstance(m.get("lanes", []), list):
                raise serializers.ValidationError(f"El mapa {'actual' if key == 'asis' else 'propuesto'} no es válido.")
        return value


def _status(proc):
    revs = list(proc.revisions.all())
    approved = next((r for r in revs if r.state == RevisionState.APPROVED), None)
    working = next((r for r in revs if r.state in (RevisionState.DRAFT, RevisionState.IN_REVIEW)), None)
    return approved, working


class ProcessListSerializer(serializers.ModelSerializer):
    owner = UserBriefSerializer(read_only=True)
    level = serializers.IntegerField(read_only=True)
    approved_revision = serializers.SerializerMethodField()
    working_revision = serializers.SerializerMethodField()
    next_review_date = serializers.SerializerMethodField()
    open_kaizens = serializers.IntegerField(read_only=True, default=0)
    open_failures = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Process
        fields = ["id", "code", "name", "parent", "category", "area", "sort_order", "owner", "level", "is_archived",
                  "approved_revision", "working_revision", "next_review_date", "open_kaizens", "open_failures", "updated_at"]

    def get_approved_revision(self, obj):
        a, _ = _status(obj)
        return {"id": a.id, "number": a.number, "approved_at": a.approved_at} if a else None

    def get_working_revision(self, obj):
        if not self.context.get("authenticated", True):
            return None
        _, w = _status(obj)
        return {"id": w.id, "number": w.number, "state": w.state} if w else None

    def get_next_review_date(self, obj):
        a, _ = _status(obj)
        return a.next_review_date if a else None


class ProcessLinkSerializer(serializers.ModelSerializer):
    supplier_code = serializers.CharField(source="supplier.code", read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    customer_code = serializers.CharField(source="customer.code", read_only=True)
    customer_name = serializers.CharField(source="customer.name", read_only=True)

    class Meta:
        model = ProcessLink
        fields = ["id", "supplier", "supplier_code", "supplier_name", "customer", "customer_code", "customer_name", "item", "notes"]

    def validate(self, data):
        s = data.get("supplier", getattr(self.instance, "supplier", None))
        c = data.get("customer", getattr(self.instance, "customer", None))
        if s and c and s.pk == c.pk:
            raise serializers.ValidationError("Un proceso no puede alimentarse a sí mismo.")
        return data


class ProcessDetailSerializer(ProcessListSerializer):
    owner_id = MiembroField(source="owner",
                                                  allow_null=True, required=False, write_only=True)
    ancestors = serializers.SerializerMethodField()
    children = serializers.SerializerMethodField()
    feeds = serializers.SerializerMethodField()
    fed_by = serializers.SerializerMethodField()
    revisions = serializers.SerializerMethodField()

    class Meta(ProcessListSerializer.Meta):
        fields = ProcessListSerializer.Meta.fields + ["owner_id", "description", "purpose", "review_interval_months", "monthly_volume", "ancestors",
                                                      "children", "feeds", "fed_by", "revisions", "created_at"]

    def get_ancestors(self, obj):
        return [{"id": p.id, "code": p.code, "name": p.name} for p in obj.ancestors()]

    def get_children(self, obj):
        guest = not self.context.get("authenticated", True)
        out = []
        for c in obj.children.filter(is_archived=False).order_by("sort_order", "code"):
            if guest and not c.revisions.filter(state=RevisionState.APPROVED).exists():
                continue
            out.append({"id": c.id, "code": c.code, "name": c.name, "category": c.category})
        return out

    def get_feeds(self, obj):
        return ProcessLinkSerializer(obj.feeds.select_related("supplier", "customer"), many=True).data

    def get_fed_by(self, obj):
        return ProcessLinkSerializer(obj.fed_by.select_related("supplier", "customer"), many=True).data

    def get_revisions(self, obj):
        qs = obj.revisions.select_related("created_by", "approved_by", "submitted_by").order_by("-number")
        if not self.context.get("authenticated", True):
            qs = qs.filter(state=RevisionState.APPROVED)
        return RevisionBriefSerializer(qs, many=True).data

    def validate_parent(self, parent):
        if parent and self.instance:
            if parent.pk == self.instance.pk or parent.pk in self.instance.descendant_ids():
                raise serializers.ValidationError("Un proceso no puede quedar debajo de sí mismo ni de uno de sus subprocesos.")
        return parent


class FailurePhotoSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = FailurePhoto
        fields = ["id", "url", "caption", "uploaded_at"]

    def get_url(self, obj):
        return f"{settings.BASE_PATH}/api/v1/media/{obj.image.name}" if obj.image else None


class FailureSerializer(serializers.ModelSerializer):
    photos = FailurePhotoSerializer(many=True, read_only=True)
    created_by = UserBriefSerializer(read_only=True)

    class Meta:
        model = Failure
        fields = ["id", "process", "node_id", "node_label", "occurred_on", "status", "description", "findings", "reference",
                  "mode", "mode_name", "photos", "created_by", "created_at", "updated_at"]

    mode_name = serializers.CharField(source="mode.name", read_only=True, default=None)

    def validate(self, data):
        mode = data.get("mode")
        proc = data.get("process", getattr(self.instance, "process", None))
        if mode and proc and mode.process_id != proc.pk:
            raise serializers.ValidationError({"mode": "El modo de falla pertenece a otro proceso."})
        return data


class ProposalSerializer(serializers.ModelSerializer):
    created_by = UserBriefSerializer(read_only=True)
    kaizen_code = serializers.CharField(source="kaizen.code", read_only=True, default=None)
    reviewed_by = UserBriefSerializer(read_only=True)
    process_code = serializers.CharField(source="process.code", read_only=True)
    process_name = serializers.CharField(source="process.name", read_only=True)

    class Meta:
        model = Proposal
        fields = ["id", "process", "process_code", "process_name", "node_id", "node_label", "text", "changes_flow", "status", "kaizen",
                  "kaizen_code", "created_by", "created_at", "reviewed_by", "reviewed_at", "review_comment"]
        read_only_fields = ["kaizen", "status", "reviewed_by", "reviewed_at", "review_comment"]


class FailureModeSerializer(serializers.ModelSerializer):
    failures_total = serializers.IntegerField(read_only=True, default=0)
    failures_12m = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = FailureMode
        fields = ["id", "process", "name", "description", "failures_total", "failures_12m"]


class PfmeaItemSerializer(serializers.ModelSerializer):
    mode_name = serializers.CharField(source="mode.name", read_only=True)
    ap = serializers.CharField(read_only=True)
    ap_after = serializers.CharField(read_only=True)
    rpn = serializers.IntegerField(read_only=True)
    kaizen_code = serializers.CharField(source="kaizen.code", read_only=True, default=None)
    kaizen_stage = serializers.CharField(source="kaizen.stage", read_only=True, default=None)

    class Meta:
        model = PfmeaItem
        fields = ["id", "process", "node_id", "node_label", "function", "mode", "mode_name", "effect", "severity", "cause",
                  "prevention_controls", "occurrence", "detection_controls", "detection", "special_characteristic",
                  "recommended_action", "kaizen", "kaizen_code", "kaizen_stage", "severity_after", "occurrence_after",
                  "detection_after", "ap", "ap_after", "rpn", "sort_order", "updated_at"]
        read_only_fields = ["kaizen"]

    def validate(self, data):
        mode = data.get("mode", getattr(self.instance, "mode", None))
        proc = data.get("process", getattr(self.instance, "process", None))
        if mode and proc and mode.process_id != proc.pk:
            raise serializers.ValidationError({"mode": "El modo de falla pertenece a otro proceso."})
        return data
