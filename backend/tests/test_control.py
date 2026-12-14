from datetime import date, timedelta

from apps.control import engine
from apps.control.models import Indicator

from .test_api import PWD, new_process


def test_performance_rules():
    up = Indicator(direction="up")
    down = Indicator(direction="down")
    rng = Indicator(direction="range", range_low=30, range_high=40)
    assert engine.performance(up, 18, 14) == 77.8          # cumulative example: 14 of 18
    assert engine.performance(down, 11, 13) == 84.6        # lead time: plan / actual
    assert engine.performance(rng, 35, 42) == 80.0         # 2 above a 10-wide range
    assert engine.performance(rng, 35, 33) == 100.0
    assert engine.status_for(up, 100) == "green" and engine.status_for(up, 95) == "amber" and engine.status_for(up, 80) == "red"


def test_control_chart_rules():
    base = date(2026, 1, 2)
    stable = [(base + timedelta(weeks=i), 10 + (0.5 if i % 2 else -0.5)) for i in range(20)]
    r = engine.control_chart(stable)
    assert r["in_control"] is True and r["ucl"] > r["cl"] > r["lcl"]
    shifted = stable + [(base + timedelta(weeks=20 + i), 25) for i in range(3)]
    r = engine.control_chart(shifted)
    assert r["in_control"] is False and any(s["rule"] == "1" for s in r["signals"])
    r = engine.control_chart(shifted, limits_from=base + timedelta(weeks=20))
    assert r["history_points"] == 20


def test_scorecard_and_permissions(users, client_for):
    owner, viewer, editor = client_for(users["owner"]), client_for(users["viewer"]), client_for(users["editor"])
    p = new_process(owner)
    assert viewer.post("/api/v1/indicators/", {"process": p["id"], "name": "Lead time"}, format="json").status_code == 403
    r = owner.post("/api/v1/indicators/", {"process": p["id"], "name": "Lead time", "direction": "down", "area": "Ops",
                                           "owner_id": users["viewer"].id}, format="json")
    assert r.status_code == 201
    i = r.data["id"]
    rows = [{"month": m, "plan": 10, "actual": 10 if m < 3 else 13} for m in range(1, 5)]
    assert editor.post(f"/api/v1/indicators/{i}/months/", {"year": 2025, "rows": rows}, format="json").status_code == 403  # plan is owner's
    assert owner.post(f"/api/v1/indicators/{i}/months/", {"year": 2025, "rows": rows}, format="json").status_code == 200
    # the indicator owner (a viewer) can report results and comments, not plans
    assert viewer.post(f"/api/v1/indicators/{i}/months/", {"year": 2025, "rows": [{"month": 4, "comment": "Cause: x"}]}, format="json").status_code == 200
    assert viewer.post(f"/api/v1/indicators/{i}/observations/", {"csv": "2025-01-03,10\n2025-01-10,11"}, format="json").data["saved"] == 2
    d = owner.get(f"/api/v1/control/scorecard/?process={p['id']}&year=2025").data
    row = d["groups"][0]["sub_areas"][0]["indicators"][0]
    assert [m["status"] for m in row["months"][:4]] == ["green", "green", "red", "red"]
    assert any(e["flag"] == "red_twice" for e in d["exceptions"])
    a = viewer.post("/api/v1/pdca-actions/", {"indicator": i, "year": 2025, "month": 4, "problem": "Lead time 13"}, format="json")
    assert a.status_code == 201
    assert viewer.patch(f"/api/v1/pdca-actions/{a.data['id']}/", {"stage": "closed"}, format="json").status_code == 400
    k = viewer.post(f"/api/v1/pdca-actions/{a.data['id']}/to-kaizen/")
    assert k.status_code == 201 and k.data["kaizen_code"].startswith("KZN-")
    card = owner.get(f"/api/v1/indicators/{i}/card/?year=2025").data
    assert card["bowler"]["months"][3]["comment"] == "Cause: x" and len(card["actions"]) == 1
