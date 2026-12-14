from django.test import override_settings
from datetime import date, timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.kaizen.models import Kaizen
from apps.metrics.engine import QueryError, before_after, validate_query
from apps.processes.flow import diff_maps, map_metrics
from apps.processes.models import Process, action_priority

from .conftest import PWD

pytestmark = pytest.mark.django_db


def new_process(c, **kw):
    r = c.post("/api/v1/processes/", {"name": "Test process", "category": "core", **kw}, format="json")
    assert r.status_code == 201, r.data
    return r.data


def approve_first_revision(c_editor, c_owner, pid):
    proc = c_owner.get(f"/api/v1/processes/{pid}/").data
    rid = proc["revisions"][0]["id"]
    assert c_editor.post(f"/api/v1/revisions/{rid}/submit/", {"change_summary": "first"}, format="json").status_code == 200
    r = c_owner.post(f"/api/v1/revisions/{rid}/approve/", {"password": PWD}, format="json")
    assert r.status_code == 200, r.data
    return rid


def test_login_lockout_and_me(users, client_for):
    c = client_for()
    for _ in range(5):
        assert c.post("/api/v1/auth/login/", {"username": "viewer", "password": "wrong"}, format="json").status_code == 400
    r = c.post("/api/v1/auth/login/", {"username": "viewer", "password": PWD}, format="json")
    assert r.status_code == 400 and "espera" in r.data["detail"]  # bloqueada, sin revelar que la cuenta existe
    assert c.get("/api/v1/auth/me/").data["authenticated"] is False


def test_login_ok(users, client_for):
    c = client_for()
    r = c.post("/api/v1/auth/login/", {"username": "editor", "password": PWD}, format="json")
    assert r.status_code == 200 and r.data["role"] == "editor"


def test_roles(users, client_for):
    assert client_for(users["viewer"]).post("/api/v1/processes/", {"name": "x"}, format="json").status_code == 403
    assert client_for(users["editor"]).post("/api/v1/processes/", {"name": "x"}, format="json").status_code == 403  # macro needs owner
    macro = new_process(client_for(users["owner"]))
    r = client_for(users["editor"]).post("/api/v1/processes/", {"name": "sub", "parent": macro["id"]}, format="json")
    assert r.status_code == 201 and r.data["code"].startswith("PRC-")


@override_settings(GUEST_MODE_ENABLED=True)
def test_guest_sees_nothing_even_if_enabled(users, client_for):
    """Con varias empresas, un visitante anónimo no pertenece a ninguna: no ve nada aunque el modo invitado esté encendido."""
    owner, editor = client_for(users["owner"]), client_for(users["editor"])
    a = new_process(owner, name="Approved one")
    approve_first_revision(editor, owner, a["id"])
    guest = client_for()
    r = guest.get("/api/v1/processes/")
    assert r.status_code in (401, 403) or r.data == []
    assert guest.post("/api/v1/processes/", {"name": "x"}, format="json").status_code in (401, 403)


def test_revision_workflow_and_diff(users, client_for):
    owner, editor = client_for(users["owner"]), client_for(users["editor"])
    p = new_process(owner)
    rid = owner.get(f"/api/v1/processes/{p['id']}/").data["revisions"][0]["id"]
    content = owner.get(f"/api/v1/revisions/{rid}/").data["content"]
    content["asis"]["nodes"] = [{"id": "n1", "type": "process", "lane": "l1", "row": 0, "col": 0, "text": "A", "time": 2, "vt": "VA"}]
    assert editor.patch(f"/api/v1/revisions/{rid}/", {"content": content}, format="json").status_code == 200
    editor.patch(f"/api/v1/revisions/{rid}/", {"change_summary": ""}, format="json")
    assert editor.post(f"/api/v1/revisions/{rid}/submit/", {}, format="json").status_code == 400  # needs summary
    editor.post(f"/api/v1/revisions/{rid}/submit/", {"change_summary": "v1"}, format="json")
    assert owner.post(f"/api/v1/revisions/{rid}/approve/", {"password": "bad"}, format="json").status_code == 400
    assert editor.post(f"/api/v1/revisions/{rid}/approve/", {"password": PWD}, format="json").status_code == 403
    r = owner.post(f"/api/v1/revisions/{rid}/approve/", {"password": PWD}, format="json")
    assert r.data["state"] == "approved" and len(r.data["content_sha256"]) == 64
    assert editor.patch(f"/api/v1/revisions/{rid}/", {"content": content}, format="json").status_code == 400  # locked
    r2 = editor.post(f"/api/v1/processes/{p['id']}/new-revision/", {}, format="json")
    assert r2.status_code == 201 and r2.data["number"] == 2
    c2 = r2.data["content"]
    c2["asis"]["nodes"][0]["time"] = 1
    c2["asis"]["nodes"].append({"id": "n2", "type": "process", "lane": "l1", "row": 0, "col": 1, "text": "B", "time": 1, "vt": "NVA"})
    editor.patch(f"/api/v1/revisions/{r2.data['id']}/", {"content": c2}, format="json")
    d = editor.get(f"/api/v1/revisions/{r2.data['id']}/diff/").data
    assert [x["text"] for x in d["added"]] == ["B"]
    assert d["changed"][0]["changes"]["time"] == {"from": 2, "to": 1}
    editor.post(f"/api/v1/revisions/{r2.data['id']}/submit/", {"change_summary": "v2"}, format="json")
    owner.post(f"/api/v1/revisions/{r2.data['id']}/approve/", {"password": PWD}, format="json")
    states = [r["state"] for r in owner.get(f"/api/v1/processes/{p['id']}/").data["revisions"]]
    assert states == ["approved", "superseded"]
    evo = owner.get(f"/api/v1/processes/{p['id']}/evolution/").data
    assert [e["metrics"]["lead_time"] for e in evo] == [2, 2]


def test_tree_and_parent_cycle(users, client_for):
    owner = client_for(users["owner"])
    a = new_process(owner, name="A")
    b = new_process(owner, name="B", parent=a["id"])
    r = owner.patch(f"/api/v1/processes/{a['id']}/", {"parent": b["id"]}, format="json")
    assert r.status_code == 400
    tree = owner.get("/api/v1/processes/tree/").data
    assert tree[0]["name"] == "A" and tree[0]["children"][0]["name"] == "B"


def test_kaizen_close_needs_verification(users, client_for):
    owner, editor = client_for(users["owner"]), client_for(users["editor"])
    p = new_process(owner)
    k = editor.post("/api/v1/kaizens/", {"process": p["id"], "title": "Cut wait"}, format="json").data
    assert k["code"].startswith("KZN-") and k["review_status"] == "submitted"
    assert editor.patch(f"/api/v1/kaizens/{k['id']}/", {"stage": "do"}, format="json").status_code == 400
    assert editor.post(f"/api/v1/kaizens/{k['id']}/review/", {"decision": "accepted"}, format="json").status_code == 403
    assert owner.post(f"/api/v1/kaizens/{k['id']}/review/", {"decision": "accepted"}, format="json").status_code == 200
    assert editor.patch(f"/api/v1/kaizens/{k['id']}/", {"stage": "closed"}, format="json").status_code == 400
    assert editor.post(f"/api/v1/kaizens/{k['id']}/verify/", {"effectiveness": "effective", "notes": "x", "password": PWD}, format="json").status_code == 403
    r = owner.post(f"/api/v1/kaizens/{k['id']}/verify/", {"effectiveness": "effective", "notes": "Lead time -30%", "password": PWD}, format="json")
    assert r.status_code == 200 and r.data["stage"] == "act"
    assert editor.patch(f"/api/v1/kaizens/{k['id']}/", {"stage": "closed"}, format="json").status_code == 200


def test_kaizen_pptx(users, client_for):
    owner = client_for(users["owner"])
    p = new_process(owner)
    k = owner.post("/api/v1/kaizens/", {"process": p["id"], "title": "Cut wait", "time_before": 3, "time_after": 1}, format="json").data
    owner.post("/api/v1/actions/", {"kaizen": k["id"], "description": "Do it"}, format="json")
    r = owner.get(f"/api/v1/kaizens/{k['id']}/pptx/")
    assert r.status_code == 200 and r.content[:2] == b"PK"
    r = owner.get(f"/api/v1/kaizens/deck/?process={p['id']}")
    assert r.status_code == 200 and r.content[:2] == b"PK"


def test_failure_photos_and_pfmea(users, client_for, tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path
    owner, editor = client_for(users["owner"]), client_for(users["editor"])
    p = new_process(owner)
    mode = editor.post("/api/v1/failure-modes/", {"process": p["id"], "name": "Wrong part"}, format="json").data
    f = editor.post("/api/v1/failures/", {"process": p["id"], "node_id": "n1", "description": "x", "mode": mode["id"]}, format="json").data
    from io import BytesIO

    from PIL import Image

    buf = BytesIO()
    Image.new("RGB", (20, 20), "red").save(buf, "JPEG")
    up = SimpleUploadedFile("e.jpg", buf.getvalue(), content_type="image/jpeg")
    r = editor.post(f"/api/v1/failures/{f['id']}/photos/", {"image": up}, format="multipart")
    assert r.status_code == 201
    url = r.data[0]["url"]
    assert client_for().get(url).status_code in (401, 403)  # guests cannot open evidence
    assert editor.get(url).status_code == 200
    item = editor.post("/api/v1/pfmea/", {"process": p["id"], "mode": mode["id"], "severity": 9, "occurrence": 4, "detection": 7}, format="json").data
    assert item["ap"] == "H" and item["rpn"] == 252
    assert editor.get(f"/api/v1/pfmea/{item['id']}/suggest-occurrence/").data == {"failures_12m": 1, "suggested_occurrence": 2}
    k = editor.post(f"/api/v1/pfmea/{item['id']}/to-kaizen/", {}, format="json")
    assert k.status_code == 201
    st = editor.get(f"/api/v1/failures/stats/?process={p['id']}").data
    assert st["pareto"] == [{"mode": "Wrong part", "count": 1}]


def test_documents_controlled(users, client_for, tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path
    owner, editor = client_for(users["owner"]), client_for(users["editor"])
    p = new_process(owner)
    d = editor.post("/api/v1/documents/", {"process": p["id"], "title": "Repair SOP", "node_id": "n1", "doc_type": "SOP"}, format="json").data
    assert d["code"] == "SOP-0001"
    up = SimpleUploadedFile("sop.pdf", b"%PDF-1.4 test", content_type="application/pdf")
    assert editor.post(f"/api/v1/documents/{d['id']}/upload/", {"file": up}, format="multipart").status_code == 400  # needs description
    up = SimpleUploadedFile("sop.pdf", b"%PDF-1.4 test", content_type="application/pdf")
    v = editor.post(f"/api/v1/documents/{d['id']}/upload/", {"file": up, "change_description": "First issue"}, format="multipart").data
    assert len(v["sha256"]) == 64
    assert editor.post(f"/api/v1/documents/{d['id']}/versions/{v['id']}/approve/", {"password": PWD}, format="json").status_code == 403
    r = owner.post(f"/api/v1/documents/{d['id']}/versions/{v['id']}/approve/", {"password": PWD}, format="json")
    assert r.data["current"]["number"] == 1
    bad = SimpleUploadedFile("x.exe", b"MZ", content_type="application/octet-stream")
    assert editor.post(f"/api/v1/documents/{d['id']}/upload/", {"file": bad, "change_description": "x"}, format="multipart").status_code == 400


def test_metrics_manual_and_analysis(users, client_for):
    owner = client_for(users["owner"])
    p = new_process(owner)
    m = owner.post("/api/v1/metrics/", {"process": p["id"], "name": "Days to close", "direction": "lower"}, format="json").data
    start = date(2026, 1, 1)
    csv = "date,value\n" + "\n".join(f"{start + timedelta(days=i)},{10 if i < 10 else 6}" for i in range(20))
    assert owner.post(f"/api/v1/metrics/{m['id']}/import/", {"csv": csv}, format="json").data["added"] == 20
    r = owner.get(f"/api/v1/metrics/{m['id']}/analysis/?date=2026-01-11").data
    assert r["verdict"] == "improved" and r["mean_before"] == 10 and r["mean_after"] == 6
    bad = owner.post("/api/v1/metrics/", {"process": p["id"], "name": "x", "query": "delete from t"}, format="json")
    assert bad.status_code == 400


def test_engine_units():
    with pytest.raises(QueryError):
        validate_query("select 1; drop table x")
    with pytest.raises(QueryError):
        validate_query("update t set a=1")
    assert validate_query("WITH a AS (select 1) select * from a") 
    assert validate_query("select 'insert' as word, 1")
    pts = [(date(2026, 1, i), 5.0 + (i % 2) * 0.1) for i in range(1, 21)]
    assert before_after(pts, date(2026, 1, 11), "lower")["verdict"] == "no_significant_change"
    assert action_priority(9, 4, 7) == "H" and action_priority(2, 2, 2) == "L" and action_priority(7, 4, 5) == "M"


def test_map_metrics_and_diff():
    m = {"lanes": [{"id": "a"}, {"id": "b"}], "nodes": [
        {"id": "1", "type": "process", "lane": "a", "time": 2, "vt": "VA"},
        {"id": "2", "type": "decision", "lane": "b", "time": 1, "vt": "NVA", "bottleneck": True},
        {"id": "3", "type": "end", "lane": "b"}], "links": [{"from": "1", "to": "2"}, {"from": "2", "to": "3"}]}
    r = map_metrics(m)
    assert r["lead_time"] == 3 and r["pct_va"] == pytest.approx(66.67) and r["handoffs"] == 1 and r["bottlenecks"] == 1
    assert diff_maps(m, m)["changed"] == []


def test_audit_trail_append_only(users, client_for):
    from apps.audit.models import AuditEntry

    owner = client_for(users["owner"])
    new_process(owner)
    e = AuditEntry.objects.filter(action="process_created").first()
    assert e is not None and e.username == "owner"
    with pytest.raises(RuntimeError):
        e.save()
    assert client_for(users["editor"]).get("/api/v1/audit/").status_code == 403
    assert owner.get("/api/v1/audit/").status_code == 200


def test_black_belt_flow_savings_and_dashboard(users, client_for):
    from apps.accounts.models import Profile

    bb_user = users["editor"].__class__.objects.create_user("bb", password=PWD)
    prof = Profile.objects.get(user=bb_user)
    prof.role, prof.belt = "editor", "black"
    prof.save()
    from apps.orgs.models import Membership, Organization
    Membership.objects.create(organization=Organization.objects.get(slug="empresa-a"), user=bb_user, role="editor", belt="black")
    bb_user = bb_user.__class__.objects.get(pk=bb_user.pk)
    owner, viewer, bb = client_for(users["owner"]), client_for(users["viewer"]), client_for(bb_user)
    p = new_process(owner)
    # A viewer can propose an improvement on a step and submit a Kaizen
    pr = viewer.post("/api/v1/proposals/", {"process": p["id"], "node_id": "a1", "node_label": "Step", "text": "Remove re-typing"}, format="json")
    assert pr.status_code == 201
    assert viewer.post(f"/api/v1/proposals/{pr.data['id']}/review/", {"decision": "accepted"}, format="json").status_code == 403
    assert bb.post(f"/api/v1/proposals/{pr.data['id']}/review/", {"decision": "rejected"}, format="json").status_code == 400
    assert bb.post(f"/api/v1/proposals/{pr.data['id']}/review/", {"decision": "accepted", "comment": "Go"}, format="json").status_code == 200
    k = viewer.post(f"/api/v1/proposals/{pr.data['id']}/to-kaizen/").data
    assert k["review_status"] == "submitted"
    # Returned, then resubmitted, then accepted by the Black Belt
    assert bb.post(f"/api/v1/kaizens/{k['id']}/review/", {"decision": "returned", "comment": "Add data"}, format="json").status_code == 200
    assert viewer.post(f"/api/v1/kaizens/{k['id']}/resubmit/").status_code == 200
    assert bb.post(f"/api/v1/kaizens/{k['id']}/review/", {"decision": "accepted"}, format="json").status_code == 200
    # Savings claim needs data
    assert viewer.patch(f"/api/v1/kaizens/{k['id']}/", {"savings_status": "claimed"}, format="json").status_code == 400
    r = viewer.patch(f"/api/v1/kaizens/{k['id']}/", {"time_before": 30, "time_after": 10, "time_unit": "min", "annual_volume": 1200,
                     "labor_rate": "25.00", "budget": "1000", "actual_cost": "800", "due_date": "2026-01-31", "actual_finish": "2026-01-20",
                     "scope_delivered_pct": 100, "savings_status": "claimed"}, format="json")
    assert r.status_code == 200, r.data
    assert r.data["est_hours_annual"] == 400.0 and r.data["est_savings_annual"] == 10000.0
    assert r.data["triple_constraint"]["score"] == 100 and r.data["cpi"] == 1.25
    assert viewer.patch(f"/api/v1/kaizens/{k['id']}/", {"savings_status": "validated"}, format="json").status_code == 400
    # Only a Black Belt validates, with the password
    assert owner.post(f"/api/v1/kaizens/{k['id']}/validate-savings/", {"notes": "x", "password": PWD}, format="json").status_code == 403
    assert bb.post(f"/api/v1/kaizens/{k['id']}/validate-savings/", {"notes": "Checked 3 months of tickets"}, format="json").status_code in (400, 403)
    r = bb.post(f"/api/v1/kaizens/{k['id']}/validate-savings/", {"notes": "Checked 3 months of tickets", "savings_annual": 9000, "password": PWD}, format="json")
    assert r.status_code == 200 and r.data["savings_status"] == "validated" and float(r.data["validated_savings_annual"]) == 9000
    assert viewer.patch(f"/api/v1/kaizens/{k['id']}/", {"time_after": 5}, format="json").status_code == 400
    d = owner.get("/api/v1/dashboard/improvement/").data
    assert d["kpis"]["validated_savings"] == 9000 and d["kpis"]["roi"] == 11.2
    assert any(row["code"] == k["code"] for row in d["triple_constraint"])


def test_idioma_del_perfil(users, client_for):
    c = client_for(users["viewer"])
    assert c.get("/api/v1/auth/me/").data["idioma"] == ""
    assert c.patch("/api/v1/auth/idioma/", {"idioma": "en"}, format="json").status_code == 200
    assert c.get("/api/v1/auth/me/").data["idioma"] == "en"
    assert c.patch("/api/v1/auth/idioma/", {"idioma": "fr"}, format="json").status_code == 400
