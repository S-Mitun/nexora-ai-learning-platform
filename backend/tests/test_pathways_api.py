"""22R: the Pathways API over a fake PostgREST: next steps, order, route, own pathways, exam plans."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.authkit import FakePostgrest, SigningKey, install, mint

api = TestClient(app)
NOW = datetime(2026, 12, 14, 8, 0, tzinfo=UTC)  # 13:30 in India, a Monday
BASE = "/api/v1/pathways"


@pytest.fixture
def site(monkeypatch):
    key, fake = SigningKey(), FakePostgrest()
    fake.keys["topic_progress"] = "topic_id"
    user, ctx, s1, s2, v1, u1, u2 = (str(uuid.uuid4()) for _ in range(7))
    t = [str(uuid.uuid4()) for _ in range(4)]
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True, "title": "BE CSE"}}
    fake.tables["subjects"] = {s1: {"id": s1, "context_id": ctx, "name": "Data Structures", "archived_at": None},
                               s2: {"id": s2, "context_id": ctx, "name": "Networks", "archived_at": None}}
    fake.tables["syllabus_versions"] = {v1: {"id": v1, "subject_id": s1, "is_active": True}}
    fake.tables["syllabus_units"] = {
        u1: {"id": u1, "version_id": v1, "number": 1, "title": "Linear structures", "position": 0},
        u2: {"id": u2, "version_id": v1, "number": 2, "title": "Expressions", "position": 1}}
    fake.tables["syllabus_topics"] = {
        i: {"id": i, "version_id": v1, "unit_id": u, "parent_id": None, "title": title, "position": n,
            "syllabus_versions": {"subject_id": s1}}
        for n, (i, u, title) in enumerate([(t[0], u1, "Stacks"), (t[1], u1, "Queues"), (t[2], u2, "Evaluation using stacks"),
                                           (t[3], u2, "Expression trees")])}

    def replace(args):
        """What the SQL function does: ticked tasks stay, the others are replaced."""
        plan = fake.tables["exam_plans"][args["p_plan_id"]]
        plan.update(planned_on=args["p_planned_on"], summary=args["p_summary"])
        rows = fake.tables.setdefault("exam_plan_tasks", {})
        for i in [i for i, r in rows.items() if r["plan_id"] == plan["id"] and not r.get("done_at")]:
            del rows[i]
        for r in args["p_tasks"]:
            i = str(uuid.uuid4())
            rows[i] = {"id": i, "plan_id": plan["id"], "done_at": None, **r}
        return len(args["p_tasks"])

    fake.rpcs["replace_exam_plan_tasks"] = replace
    clock = {"now": NOW}
    monkeypatch.setattr("app.api.v1.pathways._now", lambda: clock["now"])
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=user)}"}, "ctx": ctx, "s1": s1, "s2": s2,
           "u1": u1, "u2": u2, "t": t, "clock": clock}
    reset()


def set_status(site, topic, status):
    site["fake"].tables["syllabus_topics"][topic]["topic_progress"] = {"status": status}


def answer(site, topic, scores, level="moderate"):
    for minute, s in enumerate(scores):  # one after the other: the order of the answers counts for mastery
        q = str(uuid.uuid4())
        site["fake"].tables.setdefault("practice_questions", {})[q] = {"id": q, "context_id": site["ctx"],
                                                                       "topic_id": topic, "level": level}
        site["fake"].tables.setdefault("practice_answers", {})[q] = {
            "id": q, "question_id": q, "response": "written", "score": s, "graded_by": "auto", "graded_at": f"2026-12-13T10:{minute:02}:00+00:00"}


def test_next_steps_come_from_real_signals_and_are_not_repeated(site) -> None:
    h, t = site["h"], site["t"]
    first = api.get(f"{BASE}/next", headers=h).json()
    assert [(s["kind"], s["topic_id"]) for s in first["suggestions"]] == [("next_topic", t[0])]
    assert first["basis"]["topics"] == 4 and first["basis"]["answers"] == 0
    set_status(site, t[0], "completed")
    answer(site, t[0], [0, 0, 1, 0])
    got = api.get(f"{BASE}/next", params={"focus": site["s1"]}, headers=h).json()["suggestions"]
    assert got[0]["kind"] == "practise_weak" and got[0]["why"][0]["params"] == {"pct": 25, "count": 4}
    assert "focus" in {p["name"] for p in got[0]["parts"]}
    saved = api.post(f"{BASE}/next/feedback", json={"key": got[0]["key"], "status": "dismissed"}, headers=h)
    assert saved.status_code == 200 and saved.json() == {"saved": True}
    again = api.get(f"{BASE}/next", headers=h).json()["suggestions"]
    assert got[0]["key"] not in {s["key"] for s in again} and again[0]["topic_id"] == t[1]
    row = next(iter(site["fake"].tables["pathway_suggestions"].values()))
    assert row["status"] == "dismissed" and row["topic_id"] == t[0] and row["parts"]
    gone = api.post(f"{BASE}/next/feedback", json={"key": "next_topic:nothing:next", "status": "done"}, headers=h)
    assert gone.json() == {"saved": False}
    other = api.get(f"{BASE}/next", params={"subject_id": site["s2"]}, headers=h).json()
    assert other["suggestions"] == [] and other["basis"]["topics"] == 0


def test_files_and_cards_are_signals_too(site) -> None:
    fake, t = site["fake"], site["t"]
    day = (NOW - timedelta(days=1)).isoformat()
    fake.tables["materials"] = {m: {"id": m, "context_id": site["ctx"], "title": f"{m}.pdf", "subject_id": site["s1"],
                                    "deleted_at": None, "relevance_status": "accepted", "created_at": day}
                                for m in ("loose", "linked", "opened")}
    fake.tables["material_topic_mappings"] = {
        m: {"id": m, "material_id": m, "topic_id": t[1], "location_from": 3, "status": "verified", "confidence": 1}
        for m in ("linked", "opened")}
    fake.tables["learning_events"] = {"e": {"id": "e", "context_id": site["ctx"], "event_type": "material.opened",
                                            "entity_id": "opened"}}
    fake.tables["revision_cards"] = {"c": {"id": "c", "context_id": site["ctx"], "subject_id": site["s1"], "due": day,
                                           "reps": 2, "lapses": 5, "difficulty": 9, "state": 2, "suspended": False,
                                           "section": 1}}
    got = {s["kind"]: s for s in api.get(f"{BASE}/next", params={"limit": 20}, headers=site["h"]).json()["suggestions"]}
    assert got["link_file"]["material_id"] == "loose" and got["link_file"]["why"][0]["params"] == {"count": 1}
    assert got["open_file"]["material_id"] == "linked" and got["open_file"]["page"] == 3
    assert got["revise_due"]["count"] == 1 and got["revise_difficult"]["count"] == 1


def test_syllabus_order_shows_done_open_and_what_comes_first(site) -> None:
    t = site["t"]
    set_status(site, t[0], "completed")
    answer(site, t[0], [1, 1])
    body = api.get(f"{BASE}/order", params={"subject_id": site["s1"]}, headers=site["h"]).json()
    assert body["topics"] == 4 and body["done"] == 1 and [u["number"] for u in body["units"]] == [1, 2]
    evaluation = body["units"][1]["topics"][0]
    assert evaluation["needs"] == [{"id": t[0], "title": "Stacks", "done": True}]  # shared words, medium
    stacks, queues = body["units"][0]["topics"]
    assert stacks["mastery"] == {"word": "few", "score": 1.0, "answers": 2, "basis": "model"}
    assert queues["mastery"] is None and queues["needs"] == []  # plain order is not shown as "needed"
    empty = api.get(f"{BASE}/order", params={"subject_id": site["s2"]}, headers=site["h"]).json()
    assert empty["subject"]["has_syllabus"] is False and empty["units"] == []
    assert api.get(f"{BASE}/order", params={"subject_id": str(uuid.uuid4())}, headers=site["h"]).status_code == 422


def test_the_route_of_a_topic_over_the_four_levels(site) -> None:
    t = site["t"]
    answer(site, t[0], [1, 1, 1, 1, 0], "easy")
    answer(site, t[0], [0], "moderate")
    site["fake"].tables["topic_articles"] = {"a": {"id": "a", "topic_id": t[0], "level": "moderate", "status": "ready",
                                                   "language": "en-IN"}}
    body = api.get(f"{BASE}/route/{t[0]}", headers=site["h"]).json()
    assert [x["state"] for x in body["levels"]] == ["reached", "now", "later", "later"]
    assert body["levels"][0]["answers"] == 5 and body["levels"][1]["article"] and body["levels"][3]["score"] is None
    assert api.get(f"{BASE}/route/{uuid.uuid4()}", headers=site["h"]).status_code == 404


def test_my_own_pathway_make_reorder_tick_delete(site) -> None:
    h, t = site["h"], site["t"]
    r = api.post(f"{BASE}/mine", json={"title": " Before the lab ", "subject_id": site["s1"], "steps": [
        {"topic_id": t[0]}, {"title": "Watch the video"}]}, headers=h)
    assert r.status_code == 201, r.text
    path = r.json()["path"]
    assert path["title"] == "Before the lab" and [s["title"] for s in path["steps"]] == ["Stacks", "Watch the video"]
    url = f"{BASE}/mine/{path['id']}"
    path = api.post(f"{url}/steps", json={"title": "Ask the lecturer"}, headers=h).json()["path"]
    ids = [s["id"] for s in path["steps"]]
    path = api.patch(url, json={"order": ids[::-1], "title": "Lab week"}, headers=h).json()["path"]
    assert [s["id"] for s in path["steps"]] == ids[::-1] and path["title"] == "Lab week"
    stale = api.patch(url, json={"order": ids[:2]}, headers=h)
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "STEPS_CHANGED"
    ticked = api.patch(f"{url}/steps/{ids[0]}", json={"done": True}, headers=h).json()["step"]
    assert ticked["done_at"]
    assert api.delete(f"{url}/steps/{ids[1]}", headers=h).status_code == 204
    mine = api.get(f"{BASE}/mine", headers=h).json()["paths"]
    assert len(mine[0]["steps"]) == 2 and mine[0]["steps"][1]["done_at"]
    assert api.post(f"{url}/steps", json={}, headers=h).json()["error"]["code"] == "EMPTY_STEP"
    assert api.post(f"{url}/steps", json={"topic_id": str(uuid.uuid4())}, headers=h).status_code == 404
    assert api.delete(url, headers=h).status_code == 204 and api.get(f"{BASE}/mine", headers=h).json()["paths"] == []


def plan(site, **kw):
    return api.post(f"{BASE}/exams", json={"subject_id": site["s1"], "exam_date": "2026-12-28", "daily_minutes": 60,
                                           "days_off": [6], **kw}, headers=site["h"])


def test_an_exam_plan_is_made_ticked_and_worked_out_again(site) -> None:
    h, t = site["h"], site["t"]
    r = plan(site)
    assert r.status_code == 201, r.text
    body = r.json()
    p, tasks = body["plan"], body["tasks"]
    assert p["title"] == "Data Structures" and p["days_left"] == 14 and p["summary"]["enough"]
    assert tasks[0]["title"] == "Stacks" and tasks[0]["day"] == "2026-12-14"
    assert not any(datetime.fromisoformat(x["day"]).weekday() == 6 for x in tasks)
    assert max(x["day"] for x in tasks) == "2026-12-26"  # the 27th is a Sunday
    url = f"{BASE}/exams/{p['id']}"
    done = api.patch(f"{url}/tasks/{tasks[0]['id']}", json={"done": True}, headers=h).json()
    assert done["topic_status"] == "completed"  # the whole topic was one task
    assert site["fake"].tables["topic_progress"][t[0]]["status"] == "completed"
    set_status(site, t[0], "completed")
    # three days later: the work of two days was missed
    site["clock"]["now"] = NOW + timedelta(days=3)
    late = api.get(url, headers=h).json()
    assert late["missed"] >= 2 and late["missed_days"] >= 2
    new = api.post(f"{url}/replan", headers=h).json()
    assert new["missed"] == 0 and new["plan"]["planned_on"] == "2026-12-17"
    assert [x for x in new["tasks"] if x["done_at"]][0]["id"] == tasks[0]["id"]  # ticked work stays
    open_days = {x["day"] for x in new["tasks"] if not x["done_at"]}
    assert min(open_days) == "2026-12-17" and not any(
        x["topic_id"] == t[0] and x["kind"] == "study" and not x["done_at"] for x in new["tasks"])
    listed = api.get(f"{BASE}/exams", headers=h).json()["plans"][0]
    assert listed["done"] == 1 and listed["today"] >= 1 and listed["missed"] == 0
    # the plan and the exam date are signals for the next step
    suggestions = api.get(f"{BASE}/next", headers=h).json()["suggestions"]
    assert suggestions[0]["kind"] == "plan_today" and "exam" in {p["name"] for p in suggestions[0]["parts"]}
    assert api.delete(url, headers=h).status_code == 204


def test_a_short_plan_says_what_it_left_out_and_changes_are_planned_again(site) -> None:
    h = site["h"]
    body = plan(site, exam_date="2026-12-16", daily_minutes=60).json()
    s = body["plan"]["summary"]
    assert not s["enough"] and [x["title"] for x in s["left_out"]][-1] == "Expression trees" and s["extra_daily"] > 0
    url = f"{BASE}/exams/{body['plan']['id']}"
    more = api.patch(url, json={"exam_date": "2027-01-10", "daily_minutes": 90}, headers=h).json()
    assert more["plan"]["summary"]["enough"] and more["plan"]["daily_minutes"] == 90
    only = plan(site, unit_ids=[site["u2"]], exam_date="2026-12-30").json()
    rescued = only["plan"]["summary"]["rescued"]
    assert [(x["title"], x["for"]) for x in rescued] == [("Stacks", "Evaluation using stacks")]
    assert "Queues" not in {x["title"] for x in only["tasks"]}


def test_exam_plans_refuse_what_cannot_be_planned(site) -> None:
    assert plan(site, exam_date="2026-12-14").json()["error"]["code"] == "EXAM_DATE"
    assert plan(site, exam_date="2029-01-01").json()["error"]["code"] == "EXAM_DATE"
    assert plan(site, subject_id=site["s2"]).json()["error"]["code"] == "NO_SYLLABUS"
    assert plan(site, days_off=[7]).status_code == 422
    assert plan(site, daily_minutes=5).status_code == 422
    assert plan(site, unit_ids=[str(uuid.uuid4())]).status_code == 404


def test_a_weak_finished_topic_keeps_its_status_when_its_repair_is_ticked(site) -> None:
    h, t = site["h"], site["t"]
    set_status(site, t[0], "completed")
    answer(site, t[0], [0, 0, 0, 0])
    body = plan(site, unit_ids=[site["u2"]]).json()
    repair = next(x for x in body["tasks"] if x["kind"] == "rescue")
    assert repair["topic_id"] == t[0] and repair["reason"]["key"] == "rescue_weak"
    done = api.patch(f"{BASE}/exams/{body['plan']['id']}/tasks/{repair['id']}", json={"done": True}, headers=h).json()
    assert done["topic_status"] is None and "topic_progress" not in site["fake"].tables
