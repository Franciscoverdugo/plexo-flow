from django.db.models import Count, Q
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.kaizen.models import ActionItem, Kaizen
from apps.processes.models import Failure, Process, ProcessRevision, RevisionState


@api_view(["GET"])
def dashboard(request):
    today = timezone.localdate()
    procs = Process.objects.filter(is_archived=False)
    approved_ids = set(ProcessRevision.objects.filter(state=RevisionState.APPROVED).values_list("process_id", flat=True))
    in_review = ProcessRevision.objects.filter(state=RevisionState.IN_REVIEW).select_related("process")
    reviews_due = ProcessRevision.objects.filter(state=RevisionState.APPROVED, next_review_date__lte=today).select_related("process")
    kz = Kaizen.objects.all()
    open_actions = ActionItem.objects.filter(status__in=["open", "in_progress"])
    return Response({
        "processes": procs.count(),
        "approved": len(approved_ids & set(procs.values_list("id", flat=True))),
        "in_review": [{"process": r.process_id, "code": r.process.code, "name": r.process.name, "revision": r.id, "number": r.number} for r in in_review],
        "reviews_due": [{"process": r.process_id, "code": r.process.code, "name": r.process.name, "due": r.next_review_date} for r in reviews_due],
        "kaizen_by_stage": {row["stage"]: row["n"] for row in kz.values("stage").annotate(n=Count("id"))},
        "kaizen_effectiveness": {row["effectiveness"]: row["n"] for row in kz.exclude(stage="cancelled").values("effectiveness").annotate(n=Count("id"))},
        "open_actions": open_actions.count(),
        "overdue_actions": open_actions.filter(due_date__lt=today).count(),
        "my_open_actions": open_actions.filter(owner=request.user).count() if request.user.is_authenticated else 0,
        "open_failures": Failure.objects.filter(~Q(status="closed")).count(),
    })
