from django.db.models import Q
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.accounts.models import Role, has_role, is_ci_reviewer
from apps.accounts.esign import require_signature
from apps.audit import service as audit
from apps.processes.views import can_manage_process, can_review_change

from .models import ActionItem, ImprovementTarget, Kaizen
from .serializers import ActionItemSerializer, ImprovementTargetSerializer, KaizenSerializer
from apps.orgs.auth import sin_agentes

KAIZEN_FIELDS = ["kind", "title", "problem", "root_cause", "countermeasure", "waste", "ecrs", "changes_flow", "stage", "owner", "due_date",
                 "time_before", "time_after", "time_unit", "annual_volume", "labor_rate", "other_savings_annual", "currency",
                 "savings_type", "savings_status", "planned_start", "actual_finish", "budget", "actual_cost", "scope_planned",
                 "scope_delivered_pct", "implemented_on", "metric", "standardization", "node_id"]


def _can_edit_kaizen(user, k):
    return (has_role(user, Role.EDITOR) or k.owner_id == user.id or k.created_by_id == user.id
            or can_review_change(user, k.process))


class KaizenViewSet(viewsets.ModelViewSet):
    """
    Anyone signed in can submit a Kaizen (viewer and up). A Black Belt (or the process owner)
    accepts it, verifies effectiveness and validates the savings it claims.
    """
    serializer_class = KaizenSerializer
    write_role = Role.VIEWER
    filterset_fields = ["process", "stage", "owner", "effectiveness", "node_id", "waste", "ecrs", "kind", "review_status", "savings_status"]
    search_fields = ["code", "title", "problem", "countermeasure", "node_label"]
    ordering_fields = ["created_at", "due_date", "code"]
    http_method_names = ["get", "post", "patch", "delete"]

    def get_queryset(self):
        qs = Kaizen.objects.select_related("process", "owner__profile", "created_by__profile", "verified_by", "reviewed_by",
                                           "savings_validated_by", "implemented_in_revision").prefetch_related("actions__owner")
        tree = self.request.query_params.get("tree")
        if tree:
            from apps.processes.models import Process

            root = Process.objects.filter(pk=tree).first()
            if root:
                qs = qs.filter(process_id__in=[root.pk] + root.descendant_ids())
        return qs

    def perform_create(self, serializer):
        u = self.request.user
        extra = {}
        if can_review_change(u, serializer.validated_data["process"]):
            extra = {"review_status": Kaizen.Review.ACCEPTED, "reviewed_by": u, "reviewed_at": timezone.now(),
                     "review_comment": "Abierto por un revisor"}
        k = serializer.save(created_by=u, owner=serializer.validated_data.get("owner") or u, **extra)
        audit.log("kaizen_created", k, changes={"title": k.title, "review_status": k.review_status})

    def perform_update(self, serializer):
        if not _can_edit_kaizen(self.request.user, serializer.instance):
            raise PermissionDenied("Solo el responsable del Kaizen, su autor, un editor o un revisor pueden modificarlo.")
        if serializer.instance.savings_status == Kaizen.SavingsStatus.VALIDATED:
            locked = {"time_before", "time_after", "time_unit", "annual_volume", "labor_rate", "other_savings_annual", "currency"}
            changed = [f for f in locked if f in serializer.validated_data and serializer.validated_data[f] != getattr(serializer.instance, f)]
            if changed:
                raise ValidationError({f: "Los ahorros ya se validaron; pide al Black Belt que reabra la validación." for f in changed})
        ch = audit.diff(serializer.instance, serializer.validated_data, KAIZEN_FIELDS)
        k = serializer.save()
        if ch:
            audit.log("kaizen_updated", k, changes=ch)

    def perform_destroy(self, instance):
        if not can_manage_process(self.request.user, instance.process):
            raise PermissionDenied("Solo el dueño del proceso o un administrador pueden eliminar un Kaizen.")
        if instance.implemented_in_revision_id:
            raise ValidationError("Este Kaizen forma parte de una revisión aprobada; cancélalo en lugar de eliminarlo.")
        audit.log("kaizen_deleted", instance, changes={"title": instance.title})
        instance.delete()

    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        """Black Belt review of a submitted Kaizen: accepted, returned (needs information) or rejected."""
        sin_agentes(request, "revisar Kaizen")
        k = self.get_object()
        if not can_review_change(request.user, k.process):
            raise PermissionDenied("Las propuestas de Kaizen las revisa un Black Belt o el dueño del proceso.")
        decision = request.data.get("decision")
        if decision not in (Kaizen.Review.ACCEPTED, Kaizen.Review.RETURNED, Kaizen.Review.REJECTED, Kaizen.Review.SUBMITTED):
            raise ValidationError("El valor de decision debe ser accepted, returned, rejected o submitted.")
        comment = (request.data.get("comment") or "").strip()
        if decision in (Kaizen.Review.RETURNED, Kaizen.Review.REJECTED) and not comment:
            raise ValidationError("Escribe un comentario para que el autor sepa qué cambiar.")
        before = k.review_status
        k.review_status, k.review_comment = decision, comment
        k.reviewed_by, k.reviewed_at = request.user, timezone.now()
        if decision == Kaizen.Review.REJECTED:
            k.stage = Kaizen.Stage.CANCELLED
        k.save()
        audit.log("kaizen_reviewed", k, changes={"review_status": {"from": before, "to": decision}, "comment": comment})
        return Response(KaizenSerializer(k).data)

    @action(detail=True, methods=["post"])
    def resubmit(self, request, pk=None):
        k = self.get_object()
        if not _can_edit_kaizen(request.user, k):
            raise PermissionDenied("Solo el responsable o el autor pueden volver a enviarlo.")
        if k.review_status != Kaizen.Review.RETURNED:
            raise ValidationError("Solo se puede volver a enviar un Kaizen que fue regresado.")
        k.review_status = Kaizen.Review.SUBMITTED
        k.save(update_fields=["review_status", "updated_at"])
        audit.log("kaizen_resubmitted", k)
        return Response(KaizenSerializer(k).data)

    @action(detail=True, methods=["post"], url_path="validate-savings")
    def validate_savings(self, request, pk=None):
        """
        Black Belt validation of the claimed savings (time and money), signed with the password.
        Body: decision validated|rejected, hours_annual, savings_annual (defaults: the estimate), notes, password.
        """
        sin_agentes(request, "validar ahorros")
        k = self.get_object()
        if not is_ci_reviewer(request.user):
            raise PermissionDenied("Los ahorros los valida un Black Belt (o un administrador).")
        if k.created_by_id == request.user.id and k.owner_id == request.user.id and not has_role(request.user, Role.ADMIN):
            raise PermissionDenied("Los ahorros los debe validar alguien distinto al autor del Kaizen.")
        decision = request.data.get("decision", Kaizen.SavingsStatus.VALIDATED)
        if decision not in (Kaizen.SavingsStatus.VALIDATED, Kaizen.SavingsStatus.REJECTED, Kaizen.SavingsStatus.CLAIMED):
            raise ValidationError("El valor de decision debe ser validated, rejected o claimed (reabrir).")
        if decision != Kaizen.SavingsStatus.CLAIMED and k.savings_status not in (Kaizen.SavingsStatus.CLAIMED, Kaizen.SavingsStatus.REJECTED):
            raise ValidationError("Solo se pueden validar ahorros declarados.")
        notes = (request.data.get("notes") or "").strip()
        if not notes:
            raise ValidationError("Escribe cómo se comprobaron los ahorros (fuente de datos, periodo, supuestos).")
        require_signature(request)

        def num(key, default):
            v = request.data.get(key)
            if v in (None, ""):
                return default
            try:
                return float(v)
            except (TypeError, ValueError):
                raise ValidationError({key: "Captura un número."})

        before = {"status": k.savings_status, "hours": k.validated_hours_annual,
                  "savings": None if k.validated_savings_annual is None else float(k.validated_savings_annual)}
        k.savings_status, k.savings_notes = decision, notes
        if decision == Kaizen.SavingsStatus.VALIDATED:
            k.validated_hours_annual = num("hours_annual", k.est_hours_annual)
            sv = num("savings_annual", k.est_savings_annual)
            k.validated_savings_annual = None if sv is None else round(sv, 2)
            k.savings_validated_by, k.savings_validated_at = request.user, timezone.now()
        else:
            k.validated_hours_annual = k.validated_savings_annual = None
            k.savings_validated_by, k.savings_validated_at = (request.user, timezone.now()) if decision == Kaizen.SavingsStatus.REJECTED else (None, None)
        k.save()
        audit.log("kaizen_savings_" + decision, k, changes={"before": before, "hours_annual": k.validated_hours_annual,
                  "savings_annual": None if k.validated_savings_annual is None else float(k.validated_savings_annual),
                  "currency": k.currency, "notes": notes})
        return Response(KaizenSerializer(k).data)

    @action(detail=True, methods=["post"])
    def verify(self, request, pk=None):
        """Check step: record whether the improvement was effective (ISO 9001 10.2.1 d)."""
        k = self.get_object()
        if not (can_review_change(request.user, k.process) or has_role(request.user, Role.OWNER)):
            raise PermissionDenied("La eficacia la verifica un Black Belt, un dueño de proceso o un administrador.")
        result = request.data.get("effectiveness")
        if result not in (Kaizen.Effectiveness.EFFECTIVE, Kaizen.Effectiveness.NOT_EFFECTIVE, Kaizen.Effectiveness.PENDING):
            raise ValidationError("El valor de effectiveness debe ser effective, not_effective o pending.")
        require_signature(request)
        notes = (request.data.get("notes") or "").strip()
        if result != Kaizen.Effectiveness.PENDING and not notes:
            raise ValidationError("Escribe la evidencia con la que se juzgó la eficacia.")
        before = k.effectiveness
        k.effectiveness, k.effectiveness_notes = result, notes
        k.verified_by, k.verified_at = (request.user, timezone.now()) if result != Kaizen.Effectiveness.PENDING else (None, None)
        if result == Kaizen.Effectiveness.EFFECTIVE and k.stage in (Kaizen.Stage.PLAN, Kaizen.Stage.DO, Kaizen.Stage.CHECK):
            k.stage = Kaizen.Stage.ACT
        k.save()
        audit.log("kaizen_verified", k, changes={"effectiveness": {"from": before, "to": result}, "notes": notes})
        return Response(KaizenSerializer(k).data)


class ImprovementTargetViewSet(viewsets.ModelViewSet):
    serializer_class = ImprovementTargetSerializer
    queryset = ImprovementTarget.objects.all()
    http_method_names = ["get", "post", "patch", "delete"]
    write_role = Role.VIEWER  # checked below: Black Belt or administrator

    def _check(self):
        if not is_ci_reviewer(self.request.user):
            raise PermissionDenied("Las metas de mejora las define un Black Belt o un administrador.")

    def perform_create(self, serializer):
        self._check()
        t = serializer.save()
        audit.log("ci_target_created", t, changes={"year": t.year, "savings_target": float(t.savings_target)})

    def perform_update(self, serializer):
        self._check()
        ch = audit.diff(serializer.instance, serializer.validated_data, ["savings_target", "hours_target", "kaizen_target", "currency"])
        t = serializer.save()
        audit.log("ci_target_updated", t, changes=ch)

    def perform_destroy(self, instance):
        self._check()
        audit.log("ci_target_deleted", instance)
        instance.delete()


class ActionItemViewSet(viewsets.ModelViewSet):
    serializer_class = ActionItemSerializer
    write_role = Role.VIEWER
    filterset_fields = ["kaizen", "owner", "status"]
    search_fields = ["description", "kaizen__code", "kaizen__title"]
    http_method_names = ["get", "post", "patch", "delete"]

    def get_queryset(self):
        qs = ActionItem.objects.select_related("kaizen__process", "owner")
        p = self.request.query_params
        if p.get("mine") == "1":
            qs = qs.filter(owner=self.request.user)
        if p.get("open") == "1":
            qs = qs.filter(status__in=["open", "in_progress"])
        if p.get("overdue") == "1":
            qs = qs.filter(status__in=["open", "in_progress"], due_date__lt=timezone.localdate())
        if p.get("process"):
            qs = qs.filter(kaizen__process_id=p["process"])
        return qs

    def _check(self, kaizen, action=None):
        u = self.request.user
        if _can_edit_kaizen(u, kaizen) or (action is not None and action.owner_id == u.id):
            return
        raise PermissionDenied("Solo el equipo del Kaizen, un editor o un revisor pueden modificar sus acciones.")

    def perform_create(self, serializer):
        self._check(serializer.validated_data["kaizen"])
        a = serializer.save()
        audit.log("action_created", a, changes={"description": a.description, "due_date": str(a.due_date)})

    def perform_update(self, serializer):
        self._check(serializer.instance.kaizen, serializer.instance)
        ch = audit.diff(serializer.instance, serializer.validated_data, ["description", "owner", "due_date", "status", "notes"])
        a = serializer.save()
        if ch:
            audit.log("action_updated", a, changes=ch)

    def perform_destroy(self, instance):
        self._check(instance.kaizen)
        audit.log("action_deleted", instance, changes={"description": instance.description})
        instance.delete()


def _extras(k):
    from apps.metrics.engine import before_after
    from apps.metrics.views import series_for
    from apps.processes.models import FailurePhoto

    from .pptx_export import _fecha

    analysis = series = None
    if k.metric_id:
        try:
            pts = series_for(k.metric)
            series = {"name": k.metric.name, "unit": k.metric.unit, "points": pts}
            if k.implemented_on:
                analysis = before_after(pts, k.implemented_on, k.metric.direction)
                analysis["metric_name"] = k.metric.name
        except Exception:
            series = None
    photos = []
    if k.node_id:
        for ph in FailurePhoto.objects.filter(failure__process=k.process, failure__node_id=k.node_id).select_related("failure")[:4]:
            try:
                with ph.image.open("rb") as fh:
                    photos.append((fh.read(), f"{_fecha(ph.failure.occurred_on)} {ph.caption or ph.failure.description}"))
            except Exception:
                continue
    return analysis, series, photos


def _pptx_response(data, filename):
    from django.http import HttpResponse

    resp = HttpResponse(data, content_type="application/vnd.openxmlformats-officedocument.presentationml.presentation")
    resp["Content-Disposition"] = f'attachment; filename="{filename}"'
    return resp


def pptx(self, request, pk=None):
    from .pptx_export import build_deck

    k = self.get_object()
    audit.log("kaizen_exported", k, changes={"format": "pptx"})
    return _pptx_response(build_deck([k], f"{k.code} {k.title}", _extras), f"{k.code}.pptx")


def deck(self, request):
    from .pptx_export import build_deck

    ks = list(self.filter_queryset(self.get_queryset()).exclude(stage="cancelled").order_by("process__code", "code")[:60])
    title = request.query_params.get("title") or "Reporte Kaizen"
    audit.log("kaizen_deck_exported", None, object_type="Kaizen", object_repr=f"{len(ks)} kaizens")
    return _pptx_response(build_deck(ks, title, _extras), "reporte-kaizen.pptx")


KaizenViewSet.pptx = action(detail=True, methods=["get"])(pptx)
KaizenViewSet.deck = action(detail=False, methods=["get"])(deck)
