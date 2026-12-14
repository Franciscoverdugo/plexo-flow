import copy

from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.models import Role, has_role, is_ci_reviewer, role_of
from apps.accounts.esign import require_signature, sha256_json
from apps.audit import service as audit

from .flow import diff_maps, map_metrics
from .models import (Failure, FailureMode, FailurePhoto, PfmeaItem, Process, ProcessLink, ProcessRevision, Proposal, RevisionState,
                     empty_content, suggested_occurrence)
from apps.orgs.auth import sin_agentes
from .serializers import (
    FailureModeSerializer,
    FailurePhotoSerializer,
    FailureSerializer,
    PfmeaItemSerializer,
    ProcessDetailSerializer,
    ProcessLinkSerializer,
    ProcessListSerializer,
    ProposalSerializer,
    RevisionSerializer,
)

PROCESS_FIELDS = ["name", "parent", "category", "area", "description", "purpose", "owner", "review_interval_months", "monthly_volume",
                  "sort_order", "is_archived"]


def can_manage_process(user, process):
    """Owner of the process (or of any parent process) or an administrator."""
    if has_role(user, Role.ADMIN):
        return True
    if not has_role(user, Role.OWNER):
        return False
    p = process
    while p is not None:
        if p.owner_id == user.id:
            return True
        p = p.parent
    return False


def can_review_change(user, process):
    """Who approves flow changes and improvement proposals: the process owner chain, a Black Belt
    (continuous improvement reviewer) or an administrator."""
    return can_manage_process(user, process) or is_ci_reviewer(user)


class ProcessViewSet(viewsets.ModelViewSet):
    guest_readable = True
    filterset_fields = ["parent", "category", "is_archived", "owner"]
    search_fields = ["code", "name", "area", "description"]
    http_method_names = ["get", "post", "patch"]

    def get_queryset(self):
        qs = Process.objects.select_related("owner", "parent").prefetch_related("revisions").annotate(
            open_kaizens=Count("kaizens", filter=~Q(kaizens__stage__in=["closed", "cancelled"]), distinct=True),
            open_failures=Count("failures", filter=~Q(failures__status="closed"), distinct=True),
        )
        if not self.request.user.is_authenticated:
            qs = qs.filter(is_archived=False, revisions__state=RevisionState.APPROVED).distinct()
        return qs

    def get_serializer_class(self):
        return ProcessListSerializer if self.action in ("list", "tree") else ProcessDetailSerializer

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["authenticated"] = self.request.user.is_authenticated
        return ctx

    @transaction.atomic
    def perform_create(self, serializer):
        parent = serializer.validated_data.get("parent")
        if parent is None and not has_role(self.request.user, Role.OWNER):
            raise PermissionDenied("Solo los dueños de proceso o los administradores pueden crear macroprocesos.")
        proc = serializer.save(owner=serializer.validated_data.get("owner") or self.request.user)
        content = empty_content()
        content["sipoc"]["process"] = proc.name
        rev = ProcessRevision.objects.create(process=proc, number=1, content=content, created_by=self.request.user,
                                             change_summary="Versión inicial")
        audit.log("process_created", proc, changes={"name": proc.name, "parent": proc.parent_id})
        audit.log("revision_created", rev, process_id=proc.pk)

    def perform_update(self, serializer):
        proc = serializer.instance
        data = serializer.validated_data
        if ("owner" in data or "parent" in data or "is_archived" in data) and not can_manage_process(self.request.user, proc):
            raise PermissionDenied("Solo el dueño del proceso o un administrador pueden cambiar el dueño, el proceso superior o archivarlo.")
        changes = audit.diff(proc, data, PROCESS_FIELDS)
        serializer.save()
        if changes:
            audit.log("process_updated", proc, changes=changes)

    @action(detail=False, methods=["get"])
    def tree(self, request):
        procs = list(self.get_queryset().filter(is_archived=False))
        data = {p["id"]: {**p, "children": []} for p in ProcessListSerializer(procs, many=True, context=self.get_serializer_context()).data}
        roots = []
        for p in sorted(data.values(), key=lambda x: (x["sort_order"], x["code"])):
            parent = data.get(p["parent"])
            (parent["children"] if parent else roots).append(p)
        return Response(roots)

    @action(detail=True, methods=["post"], url_path="new-revision")
    @transaction.atomic
    def new_revision(self, request, pk=None):
        proc = self.get_object()
        if proc.draft_revision:
            raise ValidationError("Este proceso ya tiene una revisión en borrador o en revisión.")
        base = proc.approved_revision or proc.revisions.order_by("-number").first()
        content = copy.deepcopy(base.content) if base else empty_content()
        if request.data.get("promote_tobe") and content.get("tobe"):
            content["asis"], content["tobe"] = content["tobe"], None
        number = (proc.revisions.order_by("-number").values_list("number", flat=True).first() or 0) + 1
        rev = ProcessRevision.objects.create(process=proc, number=number, content=content, created_by=request.user,
                                             change_summary=request.data.get("change_summary", ""))
        audit.log("revision_created", rev, process_id=proc.pk, changes={"from_revision": base.number if base else None})
        return Response(RevisionSerializer(rev).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["get"])
    def evolution(self, request, pk=None):
        proc = self.get_object()
        revs = proc.revisions.filter(state__in=[RevisionState.APPROVED, RevisionState.SUPERSEDED]).order_by("number")
        out = []
        for r in revs:
            out.append({
                "id": r.id, "number": r.number, "state": r.state, "approved_at": r.approved_at, "effective_date": r.effective_date,
                "change_summary": r.change_summary, "metrics": map_metrics((r.content or {}).get("asis")),
                "kaizens": [{"id": k.id, "code": k.code, "title": k.title} for k in r.kaizens.all()],
            })
        return Response(out)


class RevisionViewSet(mixins.RetrieveModelMixin, mixins.UpdateModelMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = RevisionSerializer
    guest_readable = True
    filterset_fields = ["process", "state"]
    http_method_names = ["get", "patch", "post"]

    def get_queryset(self):
        qs = ProcessRevision.objects.select_related("process", "created_by", "approved_by", "submitted_by")
        if not self.request.user.is_authenticated:
            qs = qs.filter(state=RevisionState.APPROVED, process__is_archived=False)
        return qs

    def perform_update(self, serializer):
        rev = serializer.instance
        if not rev.is_editable:
            raise ValidationError("Solo se pueden editar revisiones en borrador. Primero crea una nueva revisión.")
        serializer.save()
        audit.log("revision_saved", rev, process_id=rev.process_id,
                  changes={"metrics": map_metrics((rev.content or {}).get("asis"))} if "content" in serializer.validated_data else {})

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        rev = self.get_object()
        if rev.state != RevisionState.DRAFT:
            raise ValidationError("Solo un borrador se puede enviar a revisión.")
        summary = (request.data.get("change_summary") or rev.change_summary or "").strip()
        if not summary:
            raise ValidationError("Describe qué cambió en esta revisión antes de enviarla.")
        rev.change_summary = summary
        rev.state = RevisionState.IN_REVIEW
        rev.submitted_by, rev.submitted_at = request.user, timezone.now()
        rev.save()
        audit.log("revision_submitted", rev, process_id=rev.process_id, changes={"change_summary": summary})
        return Response(RevisionSerializer(rev).data)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def approve(self, request, pk=None):
        sin_agentes(request, "aprobar revisiones")
        from apps.kaizen.models import Kaizen

        rev = self.get_object()
        if rev.state != RevisionState.IN_REVIEW:
            raise ValidationError("Solo se puede aprobar una revisión que esté en revisión.")
        if not can_review_change(request.user, rev.process):
            raise PermissionDenied("Solo el dueño del proceso, un Black Belt o un administrador pueden aprobar.")
        if rev.submitted_by_id == request.user.id and role_of(request.user) != Role.ADMIN and rev.process.owner_id != request.user.id:
            raise PermissionDenied("Quien envió una revisión no puede aprobarla.")
        require_signature(request)
        now = timezone.now()
        for old in rev.process.revisions.filter(state=RevisionState.APPROVED):
            old.state, old.superseded_at = RevisionState.SUPERSEDED, now
            old.save(update_fields=["state", "superseded_at", "updated_at"])
            audit.log("revision_superseded", old, process_id=rev.process_id)
        rev.state = RevisionState.APPROVED
        rev.approved_by, rev.approved_at = request.user, now
        rev.review_comment = request.data.get("comment", rev.review_comment)
        rev.effective_date = request.data.get("effective_date") or timezone.localdate()
        rev.next_review_date = rev.compute_next_review()
        c = rev.content or {}
        rev.metrics_snapshot = {"asis": map_metrics(c.get("asis")), "tobe": map_metrics(c.get("tobe")) if c.get("tobe") else None}
        rev.content_sha256 = sha256_json(c)
        rev.signature_meaning = ("Aprobado como dueño del proceso" if can_manage_process(request.user, rev.process)
                                 else "Aprobado como Black Belt (revisor de mejora continua)")
        rev.save()
        kz_ids = request.data.get("kaizen_ids") or []
        for k in Kaizen.objects.filter(pk__in=kz_ids, process=rev.process):
            k.implemented_in_revision = rev
            k.implemented_on = k.implemented_on or rev.effective_date
            k.save(update_fields=["implemented_in_revision", "implemented_on", "updated_at"])
            audit.log("kaizen_implemented", k, changes={"revision": rev.number})
        audit.log("revision_approved", rev, process_id=rev.process_id, changes={"comment": rev.review_comment, "kaizens": kz_ids})
        return Response(RevisionSerializer(rev).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        sin_agentes(request, "rechazar revisiones")
        rev = self.get_object()
        if rev.state != RevisionState.IN_REVIEW:
            raise ValidationError("Solo se puede regresar una revisión que esté en revisión.")
        if not can_review_change(request.user, rev.process):
            raise PermissionDenied("Solo el dueño del proceso, un Black Belt o un administrador pueden regresar una revisión.")
        comment = (request.data.get("comment") or "").strip()
        if not comment:
            raise ValidationError("Explica por qué se regresa la revisión.")
        rev.state, rev.review_comment = RevisionState.DRAFT, comment
        rev.save()
        audit.log("revision_returned", rev, process_id=rev.process_id, changes={"comment": comment})
        return Response(RevisionSerializer(rev).data)

    @action(detail=True, methods=["get"])
    def diff(self, request, pk=None):
        rev = self.get_object()
        other_id = request.query_params.get("against")
        which = request.query_params.get("map", "asis")
        if other_id:
            other = get_object_or_404(self.get_queryset(), pk=other_id, process=rev.process)
        else:
            other = rev.process.revisions.filter(number__lt=rev.number, state__in=[RevisionState.APPROVED, RevisionState.SUPERSEDED]).order_by("-number").first()
        if other is None:
            return Response({"against": None, "detail": "No hay una revisión aprobada anterior para comparar."})
        if which == "tobe":  # compare to-be proposal against as-is of the same revision
            res = diff_maps((rev.content or {}).get("asis"), (rev.content or {}).get("tobe"))
            res["against"] = {"id": rev.id, "number": rev.number, "map": "asis"}
            return Response(res)
        res = diff_maps((other.content or {}).get("asis"), (rev.content or {}).get("asis"))
        res["against"] = {"id": other.id, "number": other.number}
        return Response(res)


class ProcessLinkViewSet(viewsets.ModelViewSet):
    queryset = ProcessLink.objects.select_related("supplier", "customer")
    serializer_class = ProcessLinkSerializer
    filterset_fields = ["supplier", "customer"]
    http_method_names = ["get", "post", "patch", "delete"]

    def perform_create(self, serializer):
        link = serializer.save()
        audit.log("process_link_created", link, process_id=link.customer_id)

    def perform_destroy(self, instance):
        audit.log("process_link_deleted", instance, process_id=instance.customer_id)
        instance.delete()


class FailureViewSet(viewsets.ModelViewSet):
    serializer_class = FailureSerializer
    filterset_fields = ["process", "node_id", "status", "mode"]
    search_fields = ["description", "findings", "reference", "node_label", "mode__name"]
    http_method_names = ["get", "post", "patch", "delete"]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        return Failure.objects.select_related("created_by", "mode").prefetch_related("photos")

    @action(detail=False, methods=["get"])
    def stats(self, request):
        """Pareto by failure mode and weekly trend for one process."""
        from collections import Counter
        from datetime import date

        qs = self.filter_queryset(self.get_queryset())
        pareto = Counter((f.mode.name if f.mode else "Unclassified") for f in qs)
        weeks = Counter(date.fromisocalendar(*f.occurred_on.isocalendar()[:2], 1).isoformat() for f in qs)
        steps = Counter(f.node_label or "Todo el proceso" for f in qs)
        return Response({
            "total": qs.count(),
            "open": qs.exclude(status="closed").count(),
            "pareto": [{"mode": k, "count": v} for k, v in pareto.most_common()],
            "by_step": [{"step": k, "count": v} for k, v in steps.most_common()],
            "weekly": [{"week": k, "count": weeks[k]} for k in sorted(weeks)],
        })

    def perform_create(self, serializer):
        f = serializer.save(created_by=self.request.user)
        audit.log("failure_logged", f, changes={"node": f.node_label, "status": f.status})

    def perform_update(self, serializer):
        ch = audit.diff(serializer.instance, serializer.validated_data, ["status", "description", "findings", "occurred_on", "reference"])
        f = serializer.save()
        audit.log("failure_updated", f, changes=ch)

    def perform_destroy(self, instance):
        if not can_manage_process(self.request.user, instance.process):
            raise PermissionDenied("Solo el dueño del proceso o un administrador pueden eliminar un registro de falla.")
        audit.log("failure_deleted", instance, changes={"description": instance.description})
        instance.delete()

    @action(detail=True, methods=["post"], parser_classes=[MultiPartParser, FormParser])
    def photos(self, request, pk=None):
        f = self.get_object()
        files = request.FILES.getlist("image") or request.FILES.getlist("images")
        if not files:
            raise ValidationError("Adjunta al menos una imagen.")
        created = []
        for up in files:
            if up.size > 15 * 1024 * 1024:
                raise ValidationError(f"{up.name} pesa más de 15 MB.")
            ph = FailurePhoto(failure=f, caption=request.data.get("caption", ""), uploaded_by=request.user)
            ph.image.save(up.name, up, save=False)
            ph.full_clean(exclude=["failure"])
            ph.save()
            created.append(ph)
        audit.log("failure_photos_added", f, changes={"count": len(created)})
        return Response(FailurePhotoSerializer(created, many=True).data, status=201)

    @action(detail=True, methods=["delete"], url_path=r"photos/(?P<photo_id>\d+)")
    def delete_photo(self, request, pk=None, photo_id=None):
        f = self.get_object()
        ph = get_object_or_404(FailurePhoto, pk=photo_id, failure=f)
        audit.log("failure_photo_removed", f, changes={"photo": ph.image.name})
        ph.image.delete(save=False)
        ph.delete()
        return Response(status=204)


class ProposalViewSet(viewsets.ModelViewSet):
    """Anyone signed in (viewer and up) can propose an improvement on a step; the process owner or a
    Black Belt reviews it (accept / reject) and can turn it into a Kaizen."""
    serializer_class = ProposalSerializer
    filterset_fields = ["process", "node_id", "status"]
    http_method_names = ["get", "post", "patch", "delete"]
    write_role = Role.VIEWER

    def get_queryset(self):
        return Proposal.objects.select_related("created_by", "kaizen", "reviewed_by", "process")

    def _own_or_editor(self, p):
        return p.created_by_id == self.request.user.id or has_role(self.request.user, Role.EDITOR)

    def perform_create(self, serializer):
        p = serializer.save(created_by=self.request.user)
        audit.log("proposal_created", p, changes={"node": p.node_label, "changes_flow": p.changes_flow})

    def perform_update(self, serializer):
        if not self._own_or_editor(serializer.instance):
            raise PermissionDenied("Solo el autor o un editor pueden modificar esta propuesta.")
        if serializer.instance.status != Proposal.Status.OPEN:
            raise ValidationError("Solo se pueden editar propuestas abiertas.")
        ch = audit.diff(serializer.instance, serializer.validated_data, ["text", "changes_flow"])
        p = serializer.save()
        audit.log("proposal_updated", p, changes=ch)

    def perform_destroy(self, instance):
        if not (instance.created_by_id == self.request.user.id and instance.status == Proposal.Status.OPEN) \
                and not can_review_change(self.request.user, instance.process):
            raise PermissionDenied("Solo el autor (mientras esté abierta) o un revisor pueden eliminar una propuesta.")
        audit.log("proposal_deleted", instance, changes={"text": instance.text})
        instance.delete()

    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        sin_agentes(request, "revisar propuestas")
        p = self.get_object()
        if not can_review_change(request.user, p.process):
            raise PermissionDenied("Las propuestas las revisa el dueño del proceso o un Black Belt.")
        decision = request.data.get("decision")
        if decision not in (Proposal.Status.ACCEPTED, Proposal.Status.REJECTED, Proposal.Status.OPEN):
            raise ValidationError("El valor de decision debe ser accepted, rejected u open.")
        comment = (request.data.get("comment") or "").strip()
        if decision == Proposal.Status.REJECTED and not comment:
            raise ValidationError("Explica por qué se rechaza la propuesta para que el autor aprenda de ella.")
        if p.status == Proposal.Status.CONVERTED:
            raise ValidationError("Esta propuesta ya es un Kaizen.")
        before = p.status
        p.status, p.review_comment = decision, comment
        p.reviewed_by, p.reviewed_at = request.user, timezone.now()
        p.save()
        audit.log("proposal_reviewed", p, changes={"status": {"from": before, "to": decision}, "comment": comment})
        return Response(ProposalSerializer(p).data)

    @action(detail=True, methods=["post"], url_path="to-kaizen")
    @transaction.atomic
    def to_kaizen(self, request, pk=None):
        from apps.kaizen.models import Kaizen
        from apps.kaizen.serializers import KaizenSerializer

        p = self.get_object()
        if p.kaizen_id:
            raise ValidationError("Esta propuesta ya está vinculada a un Kaizen.")
        if not (self._own_or_editor(p) or can_review_change(request.user, p.process)):
            raise PermissionDenied("Solo el autor, un editor o un revisor pueden abrir un Kaizen a partir de esta propuesta.")
        reviewer = can_review_change(request.user, p.process)
        failures = Failure.objects.filter(process=p.process, node_id=p.node_id).order_by("-occurred_on")[:10]
        problem = "\n".join(f"{f.occurred_on}: {f.description}" + (f" - Hallazgos: {f.findings}" if f.findings else "") for f in failures)
        k = Kaizen.objects.create(process=p.process, node_id=p.node_id, node_label=p.node_label, title=p.text.split("\n")[0][:200],
                                  countermeasure=p.text, problem=problem, changes_flow=p.changes_flow, created_by=request.user,
                                  owner=p.created_by or request.user,
                                  review_status=Kaizen.Review.ACCEPTED if reviewer else Kaizen.Review.SUBMITTED,
                                  reviewed_by=request.user if reviewer else None, reviewed_at=timezone.now() if reviewer else None)
        p.kaizen, p.status = k, Proposal.Status.CONVERTED
        p.save(update_fields=["kaizen", "status", "updated_at"])
        audit.log("kaizen_created", k, changes={"from_proposal": p.pk})
        return Response(KaizenSerializer(k).data, status=201)


class FailureModeViewSet(viewsets.ModelViewSet):
    serializer_class = FailureModeSerializer
    filterset_fields = ["process"]
    search_fields = ["name"]
    http_method_names = ["get", "post", "patch", "delete"]

    def get_queryset(self):
        since = timezone.localdate().replace(year=timezone.localdate().year - 1)
        return FailureMode.objects.annotate(
            failures_total=Count("failures", distinct=True),
            failures_12m=Count("failures", filter=Q(failures__occurred_on__gte=since), distinct=True),
        )

    def perform_create(self, serializer):
        m = serializer.save()
        audit.log("failure_mode_created", m, changes={"name": m.name})

    def perform_destroy(self, instance):
        if instance.pfmea_items.exists():
            raise ValidationError("Este modo de falla se usa en el AMEF.")
        audit.log("failure_mode_deleted", instance)
        instance.delete()


PFMEA_FIELDS = ["function", "mode", "effect", "severity", "cause", "prevention_controls", "occurrence", "detection_controls",
                "detection", "recommended_action", "severity_after", "occurrence_after", "detection_after", "special_characteristic"]


class PfmeaItemViewSet(viewsets.ModelViewSet):
    serializer_class = PfmeaItemSerializer
    filterset_fields = ["process", "node_id", "mode"]
    http_method_names = ["get", "post", "patch", "delete"]

    def get_queryset(self):
        return PfmeaItem.objects.select_related("mode", "kaizen")

    def perform_create(self, serializer):
        it = serializer.save()
        audit.log("pfmea_item_created", it, changes={"mode": it.mode.name, "ap": it.ap})

    def perform_update(self, serializer):
        before_ap = serializer.instance.ap
        ch = audit.diff(serializer.instance, serializer.validated_data, PFMEA_FIELDS)
        it = serializer.save()
        if before_ap != it.ap:
            ch["ap"] = {"from": before_ap, "to": it.ap}
        if ch:
            audit.log("pfmea_item_updated", it, changes=ch)

    def perform_destroy(self, instance):
        audit.log("pfmea_item_deleted", instance, changes={"mode": instance.mode.name})
        instance.delete()

    @action(detail=True, methods=["get"], url_path="suggest-occurrence")
    def suggest_occurrence(self, request, pk=None):
        it = self.get_object()
        since = timezone.localdate().replace(year=timezone.localdate().year - 1)
        n = Failure.objects.filter(process=it.process, mode=it.mode, occurred_on__gte=since).count()
        return Response({"failures_12m": n, "suggested_occurrence": suggested_occurrence(n)})

    @action(detail=True, methods=["post"], url_path="to-kaizen")
    @transaction.atomic
    def to_kaizen(self, request, pk=None):
        from apps.kaizen.models import Kaizen
        from apps.kaizen.serializers import KaizenSerializer

        it = self.get_object()
        if it.kaizen_id:
            raise ValidationError("Esta línea del AMEF ya tiene un Kaizen.")
        k = Kaizen.objects.create(
            process=it.process, node_id=it.node_id, node_label=it.node_label, created_by=request.user, owner=request.user,
            title=(it.recommended_action or f"Reducir riesgo: {it.mode.name}").split("\n")[0][:200],
            problem=f"PFMEA: {it.mode.name}. Effect: {it.effect}. S{it.severity} O{it.occurrence} D{it.detection} (AP {it.ap}).",
            root_cause=it.cause, countermeasure=it.recommended_action, waste="defects",
        )
        it.kaizen = k
        it.save(update_fields=["kaizen", "updated_at"])
        audit.log("kaizen_created", k, changes={"from_pfmea": it.pk})
        return Response(KaizenSerializer(k).data, status=201)
