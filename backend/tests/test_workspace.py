"""06R: Home overview, activity timeline paging/filters, and context events."""

import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.authkit import FakePostgrest, SigningKey, install, mint

client = TestClient(app, base_url="http://127.0.0.1")
NOW = "2026-11-16T10:00:00+00:00"


@pytest.fixture
def env():
    key = SigningKey()
    fake = FakePostgrest()
    me = str(uuid.uuid4())
    active, old = str(uuid.uuid4()), str(uuid.uuid4())
    base = {"user_id": me, "level_code": "ug", "curriculum_id": None, "custom_curriculum": None, "programme_id": None,
            "department_id": None, "stream": None, "term": 3, "institution": None, "created_at": NOW, "updated_at": NOW}
    fake.tables["academic_contexts"] = {
        active: base | {"id": active, "title": "B.Tech IT · Semester 3", "is_active": True, "archived_at": None},
        old: base | {"id": old, "title": "GATE prep", "is_active": False, "archived_at": None},
    }
    summaries: list[dict] = []

    def summary_rpc(args: dict) -> dict:
        summaries.append(args)
        return {"events_total": 3, "events_7d": 2, "active_days_30": 2, "last_activity_at": NOW,
                "daily": [{"day": "2026-11-16", "events": 2}], "by_type": [], "subjects": []}

    fake.rpcs["workspace_summary"] = summary_rpc
    fake.rpcs["curriculum_overview"] = lambda args: [
        {"subject_id": "s1", "name": "Data Structures", "version_id": "v1", "regulation": "R2021", "units": 5, "topics": 40,
         "completed": 3, "in_progress": 1},
        {"subject_id": "s2", "name": "Java", "version_id": None, "units": 0, "topics": 0, "completed": 0, "in_progress": 0}]
    fake.tables["learning_events"] = {
        str(i): {"id": i, "context_id": active, "subject_id": None, "event_type": "context.created",
                 "entity_type": "academic_context", "entity_id": active, "payload": {"title": "x"},
                 "occurred_at": NOW, "subjects": None}
        for i in (5, 4, 3, 2, 1)
    }
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=me)}"}, "active": active, "old": old,
           "summaries": summaries}
    reset()


def test_home_returns_real_aggregates_for_active_context(env) -> None:
    r = client.get("/api/v1/workspace/home", headers=env["h"])
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["context"]["id"] == env["active"]
    assert env["summaries"][0]["p_context_id"] == env["active"]  # aggregates scoped to the active context
    assert body["summary"]["events_total"] == 3
    assert [c["title"] for c in body["other_contexts"]] == ["GATE prep"]
    assert len(body["recent_activity"]) == 5
    assert [(c["name"], c["has_syllabus"]) for c in body["curriculum"]] == [("Data Structures", True), ("Java", False)]


def test_the_current_subject_is_one_small_question(env) -> None:
    get = lambda: client.get("/api/v1/workspace/current-subject", headers=env["h"]).json()  # noqa: E731
    assert get() == {"subject_id": None}  # nothing done in a subject yet
    env["fake"].tables["learning_events"]["9"] = {"id": 9, "context_id": env["active"], "subject_id": "s2"}
    before = len(env["fake"].requests)
    assert get() == {"subject_id": "s2"} and len(env["fake"].requests) - before == 2  # the course and one event
    assert env["fake"].requests[-1].url.params["limit"] == "1" and env["summaries"] == []


def test_home_without_context_is_a_clear_conflict(env) -> None:
    for row in env["fake"].tables["academic_contexts"].values():
        row["is_active"] = False
    r = client.get("/api/v1/workspace/home", headers=env["h"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "NO_ACTIVE_CONTEXT"


def test_activity_paging_and_filters_are_sent_to_postgrest(env) -> None:
    r = client.get("/api/v1/workspace/activity", params={"limit": 2, "group": "context"}, headers=env["h"])
    assert r.status_code == 200
    body = r.json()
    assert [i["id"] for i in body["items"]] == [5, 4]
    assert body["next_before"] == 4
    sent = env["fake"].requests[-1].url.params
    assert sent["event_type"] == "like.context.*" and sent["limit"] == "3" and sent["order"] == "id.desc"

    client.get("/api/v1/workspace/activity", params={"before": 4}, headers=env["h"])
    assert env["fake"].requests[-1].url.params["id"] == "lt.4"


def test_activity_rejects_unknown_group(env) -> None:
    r = client.get("/api/v1/workspace/activity", params={"group": "secrets"}, headers=env["h"])
    assert r.status_code == 422


def test_archive_and_restore_record_events(env) -> None:
    before = len(env["fake"].tables["learning_events"])
    assert client.post(f"/api/v1/academics/contexts/{env['old']}/archive", headers=env["h"]).status_code == 200
    assert client.post(f"/api/v1/academics/contexts/{env['old']}/restore", headers=env["h"]).status_code == 200
    new = list(env["fake"].tables["learning_events"].values())[before:]
    assert [e["event_type"] for e in new] == ["context.archived", "context.restored"]
    assert all(e["context_id"] == env["old"] for e in new)


def test_workspace_requires_auth() -> None:
    assert client.get("/api/v1/workspace/home").status_code == 401


def test_activity_for_one_day_uses_india_time(env) -> None:
    r = client.get("/api/v1/workspace/activity", params={"day": "2026-12-07"}, headers=env["h"])
    assert r.status_code == 200, r.text
    sent = env["fake"].requests[-1].url.params
    assert sent["and"] == "(occurred_at.gte.2026-12-06T18:30:00Z,occurred_at.lt.2026-12-07T18:30:00Z)"


def test_calendar_for_a_year_and_for_the_last_twelve_months(env) -> None:
    calls: list[dict] = []
    env["fake"].rpcs["activity_calendar"] = lambda args: calls.append(args) or {
        "daily": [{"day": "2026-12-07", "events": 3}], "groups": [{"group": "material", "events": 3}], "years": [2026]}
    r = client.get("/api/v1/workspace/calendar", params={"year": 2025}, headers=env["h"])
    assert r.status_code == 200, r.text
    assert calls[-1] == {"p_context_id": env["active"], "p_from": "2025-01-01", "p_to": "2025-12-31"}
    body = client.get("/api/v1/workspace/calendar", headers=env["h"]).json()
    assert body["year"] is None and body["years"] == [2026] and body["groups"][0]["group"] == "material"
    start, end = date.fromisoformat(body["from"]), date.fromisoformat(body["to"])
    assert start.isoweekday() == 7 and 52 * 7 <= (end - start).days < 53 * 7  # starts on a Sunday, 53 weeks
