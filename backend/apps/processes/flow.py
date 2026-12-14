"""Server-side helpers for the flow JSON: metrics (same rules as the editor) and revision diff."""

NUMBERED = {"process", "decision", "inventory", "transport", "inspect"}


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def map_metrics(m):
    r = {"steps": 0, "decisions": 0, "lead_time": 0.0, "va": 0.0, "nva": 0.0, "nnva": 0.0, "unclassified": 0.0,
         "bottlenecks": 0, "manual": 0, "handoffs": 0, "pct_va": 0.0}
    if not m:
        return r
    nodes = m.get("nodes") or []
    by = {n.get("id"): n for n in nodes}
    for n in nodes:
        if n.get("bottleneck"):
            r["bottlenecks"] += 1
        if n.get("manual"):
            r["manual"] += 1
        if n.get("type") not in NUMBERED:
            continue
        r["steps"] += 1
        if n.get("type") == "decision":
            r["decisions"] += 1
        t = _num(n.get("time"))
        r["lead_time"] += t
        key = {"VA": "va", "NVA": "nva", "NNVA": "nnva"}.get(n.get("vt") or "", "unclassified")
        r[key] += t
    for k in m.get("links") or []:
        a, b = by.get(k.get("from")), by.get(k.get("to"))
        if a and b and a.get("lane") != b.get("lane"):
            r["handoffs"] += 1
    r["pct_va"] = round(r["va"] / r["lead_time"] * 100, 2) if r["lead_time"] else 0.0
    for k in ("lead_time", "va", "nva", "nnva", "unclassified"):
        r[k] = round(r[k], 4)
    return r


TRACKED = ["text", "type", "time", "vt", "lane", "manual", "bottleneck", "subprocess"]


def diff_maps(old, new):
    """Step-level differences between two maps, matched by node id."""
    old = old or {"nodes": [], "links": [], "lanes": []}
    new = new or {"nodes": [], "links": [], "lanes": []}
    lanes = {l["id"]: l.get("name", "") for l in (old.get("lanes") or []) + (new.get("lanes") or [])}
    on = {n["id"]: n for n in old.get("nodes") or []}
    nn = {n["id"]: n for n in new.get("nodes") or []}
    brief = lambda n: {"id": n["id"], "text": n.get("text", ""), "type": n.get("type"), "lane": lanes.get(n.get("lane"), ""),
                       "time": n.get("time"), "vt": n.get("vt", "")}
    added = [brief(nn[i]) for i in nn if i not in on]
    removed = [brief(on[i]) for i in on if i not in nn]
    changed = []
    for i in nn:
        if i in on:
            ch = {}
            for f in TRACKED:
                a, b = on[i].get(f), nn[i].get(f)
                if (a or None) != (b or None) and not (f == "time" and _num(a) == _num(b)):
                    if f == "lane":
                        a, b = lanes.get(a, a), lanes.get(b, b)
                    ch[f] = {"from": a, "to": b}
            if ch:
                changed.append({**brief(nn[i]), "changes": ch})
    key = lambda k: (k.get("from"), k.get("to"))
    ol = {key(k): k for k in old.get("links") or []}
    nl = {key(k): k for k in new.get("links") or []}
    text = lambda nid: (nn.get(nid) or on.get(nid) or {}).get("text", nid)
    links_added = [{"from": text(a), "to": text(b), "label": nl[(a, b)].get("label", "")} for (a, b) in nl if (a, b) not in ol]
    links_removed = [{"from": text(a), "to": text(b), "label": ol[(a, b)].get("label", "")} for (a, b) in ol if (a, b) not in nl]
    mo, mn = map_metrics(old), map_metrics(new)
    delta = {k: round(mn[k] - mo[k], 4) for k in mo}
    return {"added": added, "removed": removed, "changed": changed, "links_added": links_added,
            "links_removed": links_removed, "metrics_old": mo, "metrics_new": mn, "metrics_delta": delta}
