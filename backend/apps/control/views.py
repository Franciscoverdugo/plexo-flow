from collections import OrderedDict

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import viewsets
from rest_framework.decorators import action, api_view
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.accounts.models import Role, has_role, is_ci_reviewer
from apps.audit import service as audit
from apps.processes.models import Process
from apps.processes.views import can_manage_process

from . import engine
from .models import Indicator, IndicatorMonth, Observation, PdcaAction
from .serializers import IndicatorMonthSerializer, IndicatorSerializer, ObservationSerializer, PdcaActionSerializer

IND_FIELDS = ["code", "area", "sub_area", "name", "definition", "unit", "owner", "direction", "kind", "lead_lag", "target", "range_low",
              "range_high", "previous_year", "green_at", "amber_at", "first_judged_month", "limits_from", "decimals", "sort_order", "is_active", "metric"]


def _can_define(user, process):
    """Who defines indicators and targets: the process owner chain, a Black Belt or an administrator."""
    return can_manage_process(user, process) or is_ci_reviewer(user)


def _can_report(user, ind):
    """Who enters results: the indicator owner, an editor or anyone who can define it."""
    return ind.owner_id == user.id or has_role(user, Role.EDITOR) or _can_define(user, ind.process)


def _year(request):
    try:
        return int(request.query_params.get("year") or timezone.localdate().year)
    except ValueError:
        raise ValidationError("El año debe ser un número.")


def _tree_ids(process_id):
    root = get_object_or_404(Process, pk=process_id)
    return root, [root.pk] + root.descendant_ids()


def _row(ind, year, months, actions_open):
    b = engine.bowler(ind, year, months)
    ch = engine.chart_for(ind, year)
    last_upd = max([m.updated_at for m in months] + [o for o in [ind.observations.order_by("-updated_at").values_list("updated_at", flat=True).first()] if o],
                   default=None)
    return {
        "id": ind.id, "code": ind.code, "name": ind.name, "unit": ind.unit, "area": ind.area or "General", "sub_area": ind.sub_area or "",
        "process": ind.process_id, "process_code": ind.process.code, "process_name": ind.process.name,
        "owner": ind.owner.get_full_name() if ind.owner else "", "owner_id": ind.owner_id, "direction": ind.direction, "kind": ind.kind,
        "target": ind.target, "range_low": ind.range_low, "range_high": ind.range_high, "previous_year": ind.previous_year,
        "decimals": ind.decimals, "last_update": last_upd, "months": b["months"], "ytd": b["ytd"], "last_month": b["last_month"],
        "weeks": engine.weekly(ind, year),
        "control": {"in_control": ch["in_control"], "signals": len({s["index"] for s in ch["signals"] if s["index"] >= ch["n"] - 8}), "message": ch["message"]},
        "open_actions": actions_open.get(ind.id, 0),
    }


_COLOR = {"red": "Rojo", "amber": "Ámbar", "green": "Verde"}


def _exceptions(rows):
    out = []
    for r in rows:
        judged = [m for m in r["months"] if m["judged"]]
        if not judged:
            out.append({**_brief(r), "flag": "not_judged", "text": "Aún sin evaluar", "this": None, "last": None, "comment": ""})
            continue
        this, last = judged[-1], (judged[-2] if len(judged) > 1 else None)
        flags = []
        if this["status"] == "red" and last and last["status"] == "red":
            flags.append(("red_twice", "Rojo dos meses seguidos: abre un A3 o Kaizen"))
        if this["status"] in ("red", "amber") and not this["comment"] and not r["open_actions"]:
            flags.append(("no_countermeasure", f"{_COLOR[this['status']]} sin comentario ni acción PHVA"))
        if r["control"]["in_control"] is False:
            flags.append(("out_of_control", "Señal de causa especial en la gráfica de control"))
        if not flags and this["status"] in ("red", "amber"):
            flags.append(("covered", f"{_COLOR[this['status']]}: contramedida implementada"))
        for code, text in flags:
            out.append({**_brief(r), "flag": code, "text": text, "this": this["status"], "last": last["status"] if last else None,
                        "month": this["month"], "comment": this["comment"]})
    order = {"red_twice": 0, "out_of_control": 1, "no_countermeasure": 2, "covered": 3, "not_judged": 4}
    return sorted(out, key=lambda e: order.get(e["flag"], 9))


def _brief(r):
    return {"id": r["id"], "name": r["name"], "owner": r["owner"], "process_code": r["process_code"]}


@api_view(["GET"])
def scorecard(request):
    """Scorecard for a process and everything under it: Area > Sub-area > indicators, monthly bowler status, weeks, control."""
    year = _year(request)
    pid = request.query_params.get("process")
    if pid:
        root, ids = _tree_ids(pid)
        qs = Indicator.objects.filter(process_id__in=ids)
    else:
        root, qs = None, Indicator.objects.all()
    qs = qs.filter(is_active=True).select_related("process", "owner").order_by("area", "sub_area", "process__code", "sort_order", "id")
    inds = list(qs)
    months = {}
    for m in IndicatorMonth.objects.filter(indicator__in=inds, year=year):
        months.setdefault(m.indicator_id, []).append(m)
    open_actions = {}
    for a in PdcaAction.objects.filter(indicator__in=inds).exclude(stage="closed").values_list("indicator_id", flat=True):
        open_actions[a] = open_actions.get(a, 0) + 1
    rows = [_row(i, year, months.get(i.id, []), open_actions) for i in inds]
    groups = OrderedDict()
    for r in rows:
        groups.setdefault(r["area"], OrderedDict()).setdefault(r["sub_area"], []).append(r)
    ytd = [r["ytd"]["status"] for r in rows]
    until = engine.judged_until(year)
    latest = []
    for r in rows:
        j = [m for m in r["months"] if m["judged"]]
        latest.append(j[-1]["status"] if j else None)
    summary = {
        "indicators": len(rows), "green": latest.count("green"), "amber": latest.count("amber"), "red": latest.count("red"),
        "not_judged": latest.count(None), "in_control": sum(1 for r in rows if r["control"]["in_control"] is True),
        "out_of_control": sum(1 for r in rows if r["control"]["in_control"] is False),
        "open_actions": sum(open_actions.values()),
        "overdue_actions": PdcaAction.objects.filter(indicator__in=inds, due_date__lt=timezone.localdate()).exclude(stage="closed").count(),
        "ytd_green": ytd.count("green"),
    }
    if not rows:
        verdict = None
    elif summary["out_of_control"] == 0 and summary["red"] == 0:
        verdict = "in_control"
    elif summary["out_of_control"] == 0:
        verdict = "stable_off_target"
    else:
        verdict = "out_of_control"
    return Response({
        "year": year, "judged_until": until, "process": {"id": root.id, "code": root.code, "name": root.name} if root else None,
        "summary": summary, "verdict": verdict,
        "groups": [{"area": a, "sub_areas": [{"name": s, "indicators": v} for s, v in subs.items()]} for a, subs in groups.items()],
        "exceptions": _exceptions(rows),
    })


class IndicatorViewSet(viewsets.ModelViewSet):
    serializer_class = IndicatorSerializer
    filterset_fields = ["process", "area", "is_active", "owner"]
    search_fields = ["name", "code", "area", "sub_area"]
    http_method_names = ["get", "post", "patch", "delete"]
    write_role = Role.VIEWER  # object rules below

    def get_queryset(self):
        return Indicator.objects.select_related("process", "owner")

    def perform_create(self, serializer):
        if not _can_define(self.request.user, serializer.validated_data["process"]):
            raise PermissionDenied("Los indicadores los define el dueño del proceso, un Black Belt o un administrador.")
        i = serializer.save()
        audit.log("indicator_created", i, process_id=i.process_id, changes={"name": i.name, "target": i.target})

    def perform_update(self, serializer):
        if not _can_define(self.request.user, serializer.instance.process):
            raise PermissionDenied("Los indicadores los define el dueño del proceso, un Black Belt o un administrador.")
        ch = audit.diff(serializer.instance, serializer.validated_data, IND_FIELDS)
        i = serializer.save()
        if ch:
            audit.log("indicator_updated", i, process_id=i.process_id, changes=ch)

    def perform_destroy(self, instance):
        if not _can_define(self.request.user, instance.process):
            raise PermissionDenied("Solo el dueño del proceso, un Black Belt o un administrador pueden eliminar un indicador.")
        if instance.months.exclude(actual=None).exists():
            raise ValidationError("Este indicador tiene resultados; desactívalo en lugar de eliminarlo (los registros se conservan).")
        audit.log("indicator_deleted", instance, process_id=instance.process_id, changes={"name": instance.name})
        instance.delete()

    @action(detail=True, methods=["get"])
    def card(self, request, pk=None):
        """Bowler rows, control chart and PDCA log for one indicator."""
        ind = self.get_object()
        year = _year(request)
        b = engine.bowler(ind, year)
        prev = engine.bowler(ind, year - 1)
        return Response({
            "indicator": IndicatorSerializer(ind).data, "year": year, "judged_until": engine.judged_until(year),
            "bowler": b, "previous_year_months": [m["actual"] for m in prev["months"]],
            "chart": engine.chart_for(ind, year),
            "observations": ObservationSerializer(ind.observations.filter(date__year=year), many=True).data,
            "actions": PdcaActionSerializer(ind.actions.select_related("owner", "kaizen", "indicator__process"), many=True).data,
            "can_define": _can_define(request.user, ind.process), "can_report": _can_report(request.user, ind),
        })

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def months(self, request, pk=None):
        """Save plan / actual / comment for several months: {year, rows: [{month, plan?, actual?, comment?}]}."""
        ind = self.get_object()
        year = int(request.data.get("year") or timezone.localdate().year)
        rows = request.data.get("rows") or []
        define = _can_define(request.user, ind.process)
        if not _can_report(request.user, ind):
            raise PermissionDenied("Solo el responsable del indicador, un editor o el dueño del proceso pueden capturar resultados.")
        changes = {}
        for r in rows:
            mth = int(r.get("month", 0))
            if not 1 <= mth <= 12:
                raise ValidationError("El mes debe estar entre 1 y 12.")
            obj, _ = IndicatorMonth.objects.get_or_create(indicator=ind, year=year, month=mth)
            for f in ("plan", "actual", "comment"):
                if f not in r:
                    continue
                if f == "plan" and not define and r[f] != obj.plan:
                    raise PermissionDenied("El plan lo define el dueño del proceso o un Black Belt.")
                v = r[f]
                if f != "comment":
                    v = None if v in (None, "") else float(v)
                else:
                    v = (v or "").strip()
                if getattr(obj, f) != v:
                    changes[f"{mth}.{f}"] = {"from": getattr(obj, f), "to": v}
                    setattr(obj, f, v)
            obj.updated_by = request.user
            obj.save()
        if changes:
            audit.log("indicator_results_saved", ind, process_id=ind.process_id, changes={"year": year, **changes})
        return Response({"saved": len(changes)})

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def observations(self, request, pk=None):
        """Add observations: {rows: [{date, value, note?}]} or {csv: "date,value\\n..."}; same date replaces."""
        ind = self.get_object()
        if not _can_report(request.user, ind):
            raise PermissionDenied("Solo el responsable del indicador, un editor o el dueño del proceso pueden capturar datos.")
        items = list(request.data.get("rows") or [])
        for line in (request.data.get("csv") or "").splitlines():
            parts = [p.strip() for p in line.replace(";", ",").split(",")]
            if len(parts) >= 2 and parse_date(parts[0]):
                items.append({"date": parts[0], "value": parts[1], "note": parts[2] if len(parts) > 2 else ""})
        n = 0
        for it in items:
            d = parse_date(str(it.get("date")))
            try:
                v = float(it.get("value"))
            except (TypeError, ValueError):
                raise ValidationError(f"Valor no válido en {it.get('date')}.")
            if not d:
                raise ValidationError(f"Fecha no válida: {it.get('date')}.")
            Observation.objects.update_or_create(indicator=ind, date=d, defaults={"value": v, "note": it.get("note", "")[:255]})
            n += 1
        audit.log("indicator_observations_added", ind, process_id=ind.process_id, changes={"count": n})
        return Response({"saved": n})

    @action(detail=True, methods=["post"], url_path=r"observations/(?P<obs_id>\d+)/exclude")
    def exclude(self, request, pk=None, obs_id=None):
        ind = self.get_object()
        if not _can_define(request.user, ind.process):
            raise PermissionDenied("Solo el dueño del proceso o un Black Belt pueden excluir puntos de los límites de control.")
        o = get_object_or_404(Observation, pk=obs_id, indicator=ind)
        reason = (request.data.get("reason") or "").strip()
        if not o.excluded and not reason:
            raise ValidationError("Escribe la causa asignable que justifica excluir el punto.")
        o.excluded = not o.excluded
        if reason:
            o.note = reason[:255]
        o.save()
        audit.log("observation_excluded" if o.excluded else "observation_included", ind, process_id=ind.process_id,
                  changes={"date": str(o.date), "value": o.value, "reason": reason})
        return Response(ObservationSerializer(o).data)


class PdcaActionViewSet(viewsets.ModelViewSet):
    serializer_class = PdcaActionSerializer
    filterset_fields = ["indicator", "stage", "owner", "year"]
    http_method_names = ["get", "post", "patch", "delete"]
    write_role = Role.VIEWER

    def get_queryset(self):
        qs = PdcaAction.objects.select_related("indicator__process", "owner", "kaizen")
        p = self.request.query_params
        if p.get("process"):
            _, ids = _tree_ids(p["process"])
            qs = qs.filter(indicator__process_id__in=ids)
        if p.get("open") == "1":
            qs = qs.exclude(stage="closed")
        return qs

    def _check(self, ind, action=None):
        u = self.request.user
        if _can_report(u, ind) or (action is not None and action.owner_id == u.id):
            return
        raise PermissionDenied("Solo el responsable del indicador, un editor o el dueño del proceso pueden modificar acciones PHVA.")

    def perform_create(self, serializer):
        self._check(serializer.validated_data["indicator"])
        a = serializer.save(created_by=self.request.user)
        audit.log("pdca_action_created", a, process_id=a.indicator.process_id, changes={"problem": a.problem, "month": f"{a.year}-{a.month}"})

    def perform_update(self, serializer):
        self._check(serializer.instance.indicator, serializer.instance)
        ch = audit.diff(serializer.instance, serializer.validated_data, ["problem", "cause", "countermeasure", "owner", "due_date", "stage", "result"])
        a = serializer.save()
        if ch:
            audit.log("pdca_action_updated", a, process_id=a.indicator.process_id, changes=ch)

    def perform_destroy(self, instance):
        if not _can_define(self.request.user, instance.indicator.process):
            raise PermissionDenied("Solo el dueño del proceso o un Black Belt pueden eliminar una acción PHVA.")
        audit.log("pdca_action_deleted", instance, process_id=instance.indicator.process_id, changes={"problem": instance.problem})
        instance.delete()

    @action(detail=True, methods=["post"], url_path="to-kaizen")
    @transaction.atomic
    def to_kaizen(self, request, pk=None):
        """Escalate to a Kaizen / A3 (e.g. red two months running, or stable but off target)."""
        from apps.kaizen.models import Kaizen
        from apps.processes.views import can_review_change

        a = self.get_object()
        self._check(a.indicator, a)
        if a.kaizen_id:
            raise ValidationError("Esta acción ya tiene un Kaizen.")
        ind = a.indicator
        reviewer = can_review_change(request.user, ind.process)
        k = Kaizen.objects.create(process=ind.process, title=f"Recover {ind.name}"[:200], problem=a.problem, root_cause=a.cause,
                                  countermeasure=a.countermeasure, created_by=request.user, owner=a.owner or request.user,
                                  due_date=a.due_date,
                                  review_status=Kaizen.Review.ACCEPTED if reviewer else Kaizen.Review.SUBMITTED,
                                  reviewed_by=request.user if reviewer else None, reviewed_at=timezone.now() if reviewer else None)
        a.kaizen = k
        a.save(update_fields=["kaizen", "updated_at"])
        audit.log("kaizen_created", k, changes={"from_pdca_action": a.pk, "indicator": ind.name})
        return Response(PdcaActionSerializer(a).data, status=201)
