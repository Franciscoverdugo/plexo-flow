"""Bowler chart rules and individuals (I-MR) control chart with Western Electric rules."""
from datetime import date
from statistics import mean

from django.utils import timezone

D2 = 1.128  # d2 constant for moving range of 2


def performance(ind, plan, actual):
    """Percent of plan achieved, following the direction of the indicator."""
    if actual is None:
        return None
    if ind.direction == "range" and ind.range_low is not None and ind.range_high is not None:
        lo, hi = ind.range_low, ind.range_high
        if lo <= actual <= hi:
            return 100.0
        width = (hi - lo) or abs(hi) or 1.0
        dist = lo - actual if actual < lo else actual - hi
        return round(max(0.0, 100.0 * (1 - dist / width)), 1)
    if plan is None:
        return None
    if ind.direction == "down":
        if actual <= 0:
            return 100.0 if plan >= 0 else None
        return round(100.0 * plan / actual, 1)
    if plan == 0:
        return 100.0 if actual >= 0 else 0.0
    return round(100.0 * actual / plan, 1)


def status_for(ind, perf):
    if perf is None:
        return None
    return "green" if perf >= ind.green_at else "amber" if perf >= ind.amber_at else "red"


def judged_until(year, today=None):
    today = today or timezone.localdate()
    if year < today.year:
        return 12
    if year > today.year:
        return 0
    return today.month


def bowler(ind, year, months=None, today=None):
    """12 bowler rows for the year plus the YTD column."""
    rows = {m.month: m for m in (months if months is not None else ind.months.filter(year=year))}
    until = judged_until(year, today)
    out = []
    for mth in range(1, 13):
        r = rows.get(mth)
        plan = r.plan if r else None
        actual = r.actual if r else None
        judged = mth <= until and mth >= ind.first_judged_month and actual is not None
        perf = performance(ind, plan, actual) if judged else None
        out.append({"month": mth, "plan": plan, "actual": actual, "performance": perf, "status": status_for(ind, perf),
                    "judged": judged, "comment": r.comment if r else "", "id": r.id if r else None})
    judged_rows = [r for r in out if r["judged"] and r["performance"] is not None]
    actual_rows = [r for r in out if r["actual"] is not None and r["month"] <= max(until, 0)]
    if ind.kind == "cumulative":
        ytd_actual = actual_rows[-1]["actual"] if actual_rows else None
        ytd_perf = judged_rows[-1]["performance"] if judged_rows else None
    else:
        ytd_actual = round(mean(r["actual"] for r in actual_rows), 4) if actual_rows else None
        ytd_perf = round(mean(r["performance"] for r in judged_rows), 1) if judged_rows else None
    last = actual_rows[-1]["month"] if actual_rows else None
    return {"months": out, "ytd": {"actual": ytd_actual, "performance": ytd_perf, "status": status_for(ind, ytd_perf)}, "last_month": last}


def control_chart(values, limits_from=None):
    """
    values: list of (date, value). Individuals chart: CL = mean, sigma = MR-bar / 1.128, limits = CL +/- 3 sigma.
    Western Electric rules: 1) a point beyond 3 sigma; 2) 2 of 3 beyond 2 sigma on one side;
    3) 4 of 5 beyond 1 sigma on one side; 4) 8 in a row on one side of the center line; plus 6 points in a row
    steadily rising or falling (trend).
    """
    history = []
    if limits_from:
        history = [{"date": d, "value": v, "signals": [], "history": True} for d, v in values if d < limits_from]
        values = [(d, v) for d, v in values if d >= limits_from]
    xs = [v for _, v in values]
    n = len(xs)
    if n < 5:
        return {"n": n, "points": history + [{"date": d, "value": v, "signals": []} for d, v in values], "history_points": len(history), "cl": None, "ucl": None, "lcl": None,
                "sigma": None, "signals": [], "in_control": None, "message": "Se necesitan al menos 5 datos para calcular los límites de control."}
    cl = mean(xs)
    mr = [abs(xs[i] - xs[i - 1]) for i in range(1, n)]
    mrbar = mean(mr)
    s = mrbar / D2 if mrbar else 0.0
    pts = [{"date": d, "value": v, "mr": (mr[i - 1] if i else None), "signals": []} for i, (d, v) in enumerate(values)]
    z = [((x - cl) / s) if s else 0.0 for x in xs]
    found = []

    def flag(i, rule):
        if rule not in pts[i]["signals"]:
            pts[i]["signals"].append(rule)

    for i in range(n):
        if abs(z[i]) > 3:
            flag(i, "1")
        if i >= 2:
            for side in (1, -1):
                w = [k for k in range(i - 2, i + 1) if z[k] * side > 2]
                if len(w) >= 2 and z[i] * side > 2:
                    flag(i, "2")
        if i >= 4:
            for side in (1, -1):
                w = [k for k in range(i - 4, i + 1) if z[k] * side > 1]
                if len(w) >= 4 and z[i] * side > 1:
                    flag(i, "3")
        if i >= 7:
            seg = z[i - 7:i + 1]
            if all(v > 0 for v in seg) or all(v < 0 for v in seg):
                flag(i, "4")
        if i >= 5:
            seg = xs[i - 5:i + 1]
            if all(seg[k] < seg[k + 1] for k in range(5)) or all(seg[k] > seg[k + 1] for k in range(5)):
                flag(i, "T")
    for i, p in enumerate(pts):
        for r in p["signals"]:
            found.append({"index": i, "date": p["date"], "rule": r})
    names = {"1": "Punto fuera de los límites de control", "2": "2 de 3 puntos más allá de 2 sigma", "3": "4 de 5 puntos más allá de 1 sigma",
             "4": "8 puntos seguidos del mismo lado de la línea central", "T": "6 puntos seguidos subiendo o bajando (tendencia)"}
    recent = [f for f in found if f["index"] >= n - 8]
    return {
        "n": n, "points": history + pts, "history_points": len(history), "limits_from": limits_from, "cl": round(cl, 4), "ucl": round(cl + 3 * s, 4), "lcl": round(cl - 3 * s, 4), "sigma": round(s, 4),
        "mr_bar": round(mrbar, 4), "mr_ucl": round(3.267 * mrbar, 4), "signals": found, "rule_names": names,
        "in_control": not recent,
        "message": "Sin señales de causa especial en los últimos 8 puntos." if not recent else
        f"{len({f['index'] for f in recent})} de los últimos 8 puntos muestran señales de causa especial: " + ", ".join(sorted({names[f['rule']] for f in recent})) + ".",
    }


def observations_for(ind, start=None, end=None):
    qs = ind.observations.filter(excluded=False)
    if start:
        qs = qs.filter(date__gte=start)
    if end:
        qs = qs.filter(date__lte=end)
    return [(o.date, o.value) for o in qs.order_by("date")]


def chart_for(ind, year):
    """Control chart over the last 52 observations up to the end of ``year``, or the monthly actuals if there are none."""
    obs = observations_for(ind, end=date(year, 12, 31))[-52:]
    source = "observations"
    if len(obs) < 5:
        obs = [(date(m.year, m.month, 1), m.actual) for m in ind.months.filter(year__lte=year).exclude(actual=None).order_by("year", "month")][-24:]
        source = "monthly actuals"
    res = control_chart(obs, ind.limits_from)
    res["source"] = source
    return res


def weekly(ind, year):
    """ISO week -> mean of the observations in that week (scorecard weekly columns)."""
    buckets = {}
    for o in ind.observations.filter(date__year=year, excluded=False):
        wk = o.date.isocalendar()[1]
        buckets.setdefault(wk, []).append(o.value)
    return {wk: round(mean(v), 4) for wk, v in buckets.items()}
