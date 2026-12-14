"""
Continuous improvement dashboard (ISO 9001 9.1.3 analysis and evaluation, 10.3 continual improvement).

Layout follows the usual CI / Lean Six Sigma program review:
  1. KPI row: validated savings vs target, hours freed, Kaizens closed vs target, effectiveness,
     on-time, cost performance, scope delivered, ROI, items waiting for the Black Belt.
  2. Bowler: monthly savings plan vs actual (green when cumulative actual >= cumulative plan).
  3. Pipeline by PDCA stage and review status, savings by waste and by kind.
  4. Triple constraint (time, cost, scope) per improvement.
  5. Process KPIs from the approved flow revisions: lead time, %VA, handoffs, first pass yield,
     baseline (first approved revision) vs current.
"""
from collections import defaultdict
from datetime import date, timedelta

from django.db.models import Q
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.accounts.models import belt_of
from apps.kaizen.models import Kaizen, ImprovementTarget
from apps.processes.flow import map_metrics
from apps.processes.models import Failure, Process, ProcessRevision, Proposal, RevisionState


def _f(v):
    return None if v is None else float(v)


def _snapshot(rev):
    snap = (rev.metrics_snapshot or {}).get("asis") if rev.metrics_snapshot else None
    return snap or map_metrics((rev.content or {}).get("asis"))


def _fpy(process, start, end):
    """First pass yield = 1 - failures / volume over the window (needs the process monthly volume)."""
    if not process.monthly_volume:
        return None
    days = (end - start).days or 1
    volume = process.monthly_volume * days / 30.0
    n = Failure.objects.filter(process=process, occurred_on__gte=start, occurred_on__lt=end).count()
    return round(max(0.0, 1 - n / volume) * 100, 1) if volume else None


@api_view(["GET"])
def improvement_dashboard(request):
    today = timezone.localdate()
    try:
        year = int(request.query_params.get("year") or today.year)
    except ValueError:
        year = today.year
    tree = request.query_params.get("process")

    ks = Kaizen.objects.select_related("process", "owner__profile")
    procs = Process.objects.filter(is_archived=False)
    if tree:
        root = Process.objects.filter(pk=tree).first()
        if root:
            ids = [root.pk] + root.descendant_ids()
            ks, procs = ks.filter(process_id__in=ids), procs.filter(pk__in=ids)
    ks = list(ks)
    active = [k for k in ks if k.stage != Kaizen.Stage.CANCELLED]
    target = ImprovementTarget.objects.filter(year=year).first()
    currency = target.currency if target else (active[0].currency if active else "USD")

    validated_year = [k for k in active if k.savings_status == Kaizen.SavingsStatus.VALIDATED
                      and k.savings_validated_at and k.savings_validated_at.year == year]
    closed_year = [k for k in active if k.stage == Kaizen.Stage.CLOSED and k.closed_at and k.closed_at.year == year]
    claimed = [k for k in active if k.savings_status == Kaizen.SavingsStatus.CLAIMED]
    savings = sum(_f(k.validated_savings_annual) or 0 for k in validated_year)
    hours = sum(k.validated_hours_annual or 0 for k in validated_year)
    eff = [k.effectiveness for k in active if k.effectiveness != Kaizen.Effectiveness.PENDING]
    finished = [k for k in active if k.on_time is not None]
    cpis = [k.cpi for k in active if k.cpi is not None]
    scopes = [k.scope_delivered_pct for k in active if k.scope_delivered_pct is not None
              and k.stage in (Kaizen.Stage.ACT, Kaizen.Stage.CLOSED, Kaizen.Stage.CHECK)]
    cost_spent = sum(_f(k.actual_cost) or 0 for k in validated_year)

    kpis = {
        "currency": currency,
        "validated_savings": round(savings, 2),
        "savings_target": _f(target.savings_target) if target else None,
        "validated_hours": round(hours, 1),
        "hours_target": target.hours_target if target else None,
        "claimed_pending": round(sum(k.est_savings_annual or 0 for k in claimed), 2),
        "claimed_pending_count": len(claimed),
        "kaizens_closed": len(closed_year),
        "kaizen_target": target.kaizen_target if target else None,
        "kaizens_active": sum(1 for k in active if k.stage not in (Kaizen.Stage.CLOSED,)),
        "effectiveness_rate": round(100 * eff.count("effective") / len(eff), 1) if eff else None,
        "on_time_rate": round(100 * sum(1 for k in finished if k.on_time) / len(finished), 1) if finished else None,
        "avg_cpi": round(sum(cpis) / len(cpis), 2) if cpis else None,
        "avg_scope": round(sum(scopes) / len(scopes), 1) if scopes else None,
        "roi": round(savings / cost_spent, 1) if cost_spent else None,
        "implementation_cost": round(cost_spent, 2),
    }

    # Waiting for the Black Belt / approvers
    queue = {
        "kaizen_submissions": sum(1 for k in ks if k.review_status == Kaizen.Review.SUBMITTED and k.stage != Kaizen.Stage.CANCELLED),
        "savings_to_validate": len(claimed),
        "proposals_open": Proposal.objects.filter(status=Proposal.Status.OPEN, process__in=procs).count(),
        "revisions_in_review": ProcessRevision.objects.filter(state=RevisionState.IN_REVIEW, process__in=procs).count(),
    }

    # Bowler: monthly plan vs actual
    monthly_plan = (_f(target.savings_target) / 12.0) if target and target.savings_target else None
    bowler, cum, cum_plan = [], 0.0, 0.0
    for m in range(1, 13):
        actual = sum(_f(k.validated_savings_annual) or 0 for k in validated_year if k.savings_validated_at.month == m)
        hrs = sum(k.validated_hours_annual or 0 for k in validated_year if k.savings_validated_at.month == m)
        closed_m = sum(1 for k in closed_year if k.closed_at.month == m)
        future = date(year, m, 1) > today
        cum += actual
        if monthly_plan is not None:
            cum_plan += monthly_plan
        bowler.append({
            "month": m, "plan": None if monthly_plan is None else round(monthly_plan, 2),
            "actual": None if future else round(actual, 2), "cum_plan": None if monthly_plan is None else round(cum_plan, 2),
            "cum_actual": None if future else round(cum, 2), "hours": None if future else round(hrs, 1),
            "closed": None if future else closed_m,
            "status": None if future or monthly_plan is None else ("green" if cum >= cum_plan else "red"),
        })

    stage_order = [s for s, _ in Kaizen.Stage.choices]
    pipeline = [{"stage": s, "label": label, "count": sum(1 for k in ks if k.stage == s)} for s, label in Kaizen.Stage.choices]
    by_waste = defaultdict(lambda: {"count": 0, "savings": 0.0})
    for k in active:
        w = k.get_waste_display() if k.waste else "Sin clasificar"
        by_waste[w]["count"] += 1
        by_waste[w]["savings"] += _f(k.validated_savings_annual) or 0
    by_kind = [{"kind": kd, "label": label, "count": sum(1 for k in active if k.kind == kd),
                "savings": round(sum(_f(k.validated_savings_annual) or 0 for k in active if k.kind == kd), 2)}
               for kd, label in Kaizen.Kind.choices]

    triple = []
    for k in sorted(active, key=lambda k: (stage_order.index(k.stage), k.code)):
        tc = k.triple_constraint
        if tc["score"] is None and not k.due_date:
            continue
        triple.append({"id": k.id, "code": k.code, "title": k.title, "process_code": k.process.code, "stage": k.stage,
                       "owner": k.owner.get_full_name() if k.owner else "", "due_date": k.due_date, "actual_finish": k.actual_finish,
                       **{f: tc[f] for f in ("time", "cost", "scope", "score")}})

    top = sorted(validated_year, key=lambda k: -(_f(k.validated_savings_annual) or 0))[:8]
    top_rows = [{"id": k.id, "code": k.code, "title": k.title, "process_code": k.process.code, "savings": _f(k.validated_savings_annual),
                 "hours": k.validated_hours_annual, "roi": k.roi, "currency": k.currency} for k in top]

    people = defaultdict(lambda: {"kaizens": 0, "closed": 0, "savings": 0.0, "belt": ""})
    for k in active:
        if not k.owner:
            continue
        row = people[k.owner.get_full_name() or k.owner.username]
        row["kaizens"] += 1
        row["closed"] += 1 if k.stage == Kaizen.Stage.CLOSED else 0
        row["savings"] += (_f(k.validated_savings_annual) or 0) if k in validated_year else 0
        row["belt"] = belt_of(k.owner)
    leaderboard = sorted(({"name": n, **v, "savings": round(v["savings"], 2)} for n, v in people.items()),
                         key=lambda r: (-r["savings"], -r["closed"]))[:10]

    # Process KPIs: baseline (first approved) vs current approved revision
    process_rows = []
    revs = defaultdict(list)
    for r in ProcessRevision.objects.filter(process__in=procs, state__in=[RevisionState.APPROVED, RevisionState.SUPERSEDED]).order_by("number"):
        revs[r.process_id].append(r)
    q90 = today - timedelta(days=90)
    for p in procs.select_related("parent"):
        rs = revs.get(p.id)
        if not rs:
            continue
        base, cur = _snapshot(rs[0]), _snapshot(rs[-1])
        pk_kz = [k for k in active if k.process_id == p.id]
        process_rows.append({
            "id": p.id, "code": p.code, "name": p.name, "level": p.level, "revisions": len(rs), "current_revision": rs[-1].number,
            "lead_time": {"baseline": base["lead_time"], "current": cur["lead_time"]},
            "pct_va": {"baseline": base["pct_va"], "current": cur["pct_va"]},
            "handoffs": {"baseline": base["handoffs"], "current": cur["handoffs"]},
            "steps": {"baseline": base["steps"], "current": cur["steps"]},
            "fpy": {"previous": _fpy(p, q90 - timedelta(days=90), q90), "current": _fpy(p, q90, today + timedelta(days=1))},
            "open_failures": Failure.objects.filter(process=p).filter(~Q(status="closed")).count(),
            "kaizens": len(pk_kz),
            "savings": round(sum(_f(k.validated_savings_annual) or 0 for k in pk_kz if k.savings_status == "validated"), 2),
        })

    years = sorted({k.savings_validated_at.year for k in active if k.savings_validated_at} | {today.year}, reverse=True)
    return Response({
        "year": year, "years": years, "kpis": kpis, "queue": queue, "bowler": bowler, "pipeline": pipeline,
        "review": {r: sum(1 for k in active if k.review_status == r) for r, _ in Kaizen.Review.choices},
        "by_waste": sorted(({"waste": w, "count": v["count"], "savings": round(v["savings"], 2)} for w, v in by_waste.items()),
                           key=lambda r: -r["savings"]),
        "by_kind": by_kind, "triple_constraint": triple, "top_savings": top_rows, "leaderboard": leaderboard,
        "processes": process_rows,
    })
