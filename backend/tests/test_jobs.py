"""10R: durable job queue, the worker's per-student server client, the worker loop, job chaining, the relevance guard
and the background-work / notifications / off-topic-decision API."""

from __future__ import annotations

import asyncio
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from app.db.service_client import ScopedServiceRest, ScopedServiceStorage, ServiceRest
from app.linking import relevance
from app.main import app
from app.worker import handlers, queue
from app.worker.runner import Worker
from tests.authkit import FakePostgrest, SigningKey, install, mint

BASE = "https://test-project.supabase.co"
api = TestClient(app)


def run(coro):
    return asyncio.run(coro)


def fake_client(fake: FakePostgrest) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(fake.handler))


# --------------------------------------------------------------------------------------------- per-student server client
def test_scoped_client_filters_stamps_and_refuses() -> None:
    fake = FakePostgrest()
    me, other = str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["materials"] = {"a": {"id": "a", "user_id": me, "title": "mine"},
                                "b": {"id": "b", "user_id": other, "title": "theirs"}}
    db = ScopedServiceRest(BASE, "sb_secret_x", me, client=fake_client(fake))

    assert [r["title"] for r in run(db.select("materials", {"select": "id,title"}))] == ["mine"]
    run(db.update("materials", {"title": "changed"}, {"id": "eq.b"}))  # someone else's row: untouched
    assert fake.tables["materials"]["b"]["title"] == "theirs"
    run(db.insert("notifications", {"kind": "links_ready", "title": "t", "body": "b"}))
    assert [n["user_id"] for n in fake.tables["notifications"].values()] == [me]
    with pytest.raises(PermissionError):
        run(db.insert("notifications", {"user_id": other, "kind": "links_ready", "title": "t", "body": "b"}))
    with pytest.raises(PermissionError):
        run(db.insert("education_levels", {"code": "x"}))  # shared catalogs are read-only for jobs
    with pytest.raises(PermissionError):
        run(db.select("some_new_table"))  # a table without a rule is refused, not left open
    with pytest.raises(PermissionError):
        run(db.rpc("create_academic_context", {}))
    # the secret key travels only as `apikey` — never as a Bearer token
    request = fake.requests[0]
    assert request.headers["apikey"] == "sb_secret_x" and "authorization" not in request.headers
    assert request.url.params["user_id"] == f"eq.{me}"
    with pytest.raises(ValueError):
        ScopedServiceRest(BASE, "sb_secret_x", "")


def test_scoped_storage_opens_only_the_students_own_files() -> None:
    me = str(uuid.uuid4())
    store = ScopedServiceStorage(BASE, "sb_secret_x", me)
    assert store._key(f"{me}/ctx/mat/v1/file.pdf").endswith("file.pdf")
    with pytest.raises(PermissionError):
        store._key(f"{uuid.uuid4()}/ctx/mat/v1/file.pdf")
    with pytest.raises(PermissionError):
        store._key(f"x{me}/ctx/file.pdf")


# ------------------------------------------------------------------------------------------------------------- the queue
def test_enqueue_builds_the_row_and_a_duplicate_is_not_queued_twice() -> None:
    fake = FakePostgrest()
    db = ServiceRest(BASE, "k", client=fake_client(fake))
    job = run(queue.enqueue(db, "suggest_links", {"material_id": "m"}, dedupe="links:m"))
    assert job["priority"] == 20 and job["kind"] == "suggest_links" and job["dedupe_key"] == "links:m"
    assert [s["name"] for s in job["stages"]] == queue.STAGES["suggest_links"]
    assert all(s["status"] == "waiting" for s in job["stages"])
    with pytest.raises(ValueError):
        run(queue.enqueue(db, "format_disk", {}, dedupe="x"))

    def conflict(request: httpx.Request) -> httpx.Response:
        return httpx.Response(409, json={"code": "23505", "message": "duplicate key"})

    dup = ServiceRest(BASE, "k", client=httpx.AsyncClient(transport=httpx.MockTransport(conflict)))
    assert run(queue.enqueue(dup, "suggest_links", {"material_id": "m"}, dedupe="links:m")) is None


def test_failures_back_off_then_give_up() -> None:
    fake = FakePostgrest()
    fake.tables["processing_jobs"] = {"j": {"id": "j", "status": "running", "attempts": 1, "max_attempts": 4}}
    db = ServiceRest(BASE, "k", client=fake_client(fake))
    row = fake.tables["processing_jobs"]["j"]
    assert run(queue.fail(db, row.copy(), "network")) is True
    assert row["status"] == "queued" and row["worker"] is None and row["error"] == "network"
    assert run(queue.fail(db, {**row, "attempts": 4}, "still broken")) is False
    assert row["status"] == "failed" and row["finished_at"]
    row["status"] = "running"
    assert run(queue.fail(db, {**row, "attempts": 1}, "bad file", permanent=True)) is False
    assert row["status"] == "failed"


def test_progress_marks_stages_and_renews_the_lease() -> None:
    fake = FakePostgrest()
    job = {"id": "j", "stages": [{"name": "layout", "status": "waiting"}, {"name": "save", "status": "waiting"}]}
    fake.tables["processing_jobs"] = {"j": dict(job)}
    p = queue.Progress(ServiceRest(BASE, "k", client=fake_client(fake)), job)
    run(p.stage("layout"))
    run(p.stage("layout", "done", note="12 pages"))
    saved = fake.tables["processing_jobs"]["j"]
    assert saved["stages"][0]["status"] == "done" and saved["stages"][0]["note"] == "12 pages"
    assert saved["stages"][1]["status"] == "waiting" and saved["lease_until"]


# -------------------------------------------------------------------------------------------------------- the worker loop
@pytest.fixture
def worker_env(monkeypatch):
    fake = FakePostgrest()
    user = str(uuid.uuid4())
    claimed: list[dict] = []

    def claim(args: dict) -> list[dict]:
        jobs = [j for j in fake.tables.get("processing_jobs", {}).values() if j["status"] == "queued"
                and (args.get("p_kinds") is None or j["kind"] in args["p_kinds"])]
        if not jobs:
            return []
        jobs.sort(key=lambda j: j["priority"])
        j = jobs[0]
        j.update({"status": "running", "attempts": j.get("attempts", 0) + 1, "worker": args["p_worker"]})
        claimed.append(dict(j))
        return [dict(j)]

    fake.rpcs["claim_next_job"] = claim
    w = Worker(BASE, "sb_secret_x", build_gap=60, client=fake_client(fake))

    def add(kind: str, target: dict, **extra) -> str:
        jid = str(uuid.uuid4())
        fake.tables.setdefault("processing_jobs", {})[jid] = {
            "id": jid, "user_id": user, "kind": kind, "target": target, "status": "queued", "attempts": 0,
            "max_attempts": 4, "priority": queue.PRIORITY[kind],
            "stages": [{"name": s, "status": "waiting"} for s in queue.STAGES[kind]], **extra}
        return jid

    return {"fake": fake, "user": user, "worker": w, "add": add, "claimed": claimed}


def test_worker_runs_a_job_for_its_student_and_records_the_result(worker_env, monkeypatch) -> None:
    seen = {}

    async def handler(db, storage, job, progress):
        seen["user"] = db.user_id
        seen["storage"] = storage.user_id
        await progress.stage("score pages", "done")
        return {"suggested": 2}

    monkeypatch.setitem(handlers.HANDLERS, "suggest_links", handler)
    monkeypatch.setattr("app.worker.runner.HANDLERS", handlers.HANDLERS)
    jid = worker_env["add"]("suggest_links", {"material_id": "m"})
    assert run(worker_env["worker"].run_once()) is True
    job = worker_env["fake"].tables["processing_jobs"][jid]
    assert job["status"] == "done" and job["result"] == {"suggested": 2} and job["lease_until"] is None
    assert seen == {"user": worker_env["user"], "storage": worker_env["user"]}
    assert job["stages"][0]["status"] == "done"
    assert run(worker_env["worker"].run_once()) is False  # nothing left


def test_a_failing_job_is_retried_later_and_finally_reported(worker_env, monkeypatch) -> None:
    async def broken(db, storage, job, progress):
        raise RuntimeError("the file is damaged")

    monkeypatch.setitem(handlers.HANDLERS, "check_relevance", broken)
    jid = worker_env["add"]("check_relevance", {"material_id": "m"})
    fake = worker_env["fake"]
    run(worker_env["worker"].run_once())
    job = fake.tables["processing_jobs"][jid]
    assert job["status"] == "queued" and "damaged" in job["error"] and job["run_after"]
    assert not fake.tables.get("notifications")
    job["attempts"] = 3  # the next claim is the 4th and last attempt
    run(worker_env["worker"].run_once())
    assert job["status"] == "failed"
    [note] = fake.tables["notifications"].values()
    assert note["kind"] == "job_failed" and note["user_id"] == worker_env["user"]
    # the student reads what to do, not the technical error (that stays in the job record)
    assert "Read again" in note["body"] and "damaged" not in note["body"]
    assert "damaged" in job["error"]


def test_rate_limited_article_builds_wait_and_bulk_builds_are_paced(worker_env, monkeypatch) -> None:
    async def busy(db, storage, job, progress):
        raise handlers.RetryLater("Groq rate limit", 90)

    monkeypatch.setitem(handlers.HANDLERS, "build_article", busy)
    a = worker_env["add"]("build_article", {"topic_id": "t1", "level": "easy"})
    b = worker_env["add"]("build_article", {"topic_id": "t2", "level": "easy"})
    w = worker_env["worker"]
    run(w.run_once())
    jobs = worker_env["fake"].tables["processing_jobs"]
    assert jobs[a]["status"] == "queued" and jobs[a]["error"] == "Groq rate limit"
    # a second build within the gap is not claimed — the student's own work goes first
    assert run(w.run_once()) is False and jobs[b]["status"] == "queued"
    assert len(worker_env["claimed"]) == 1
    w._last_build = 0.0  # once the gap has passed, builds are claimed again
    assert run(w.run_once()) is True and len(worker_env["claimed"]) == 2


# ------------------------------------------------------------------------------------------------------ job chaining
def scoped(fake: FakePostgrest, user: str) -> ScopedServiceRest:
    return ScopedServiceRest(BASE, "sb_secret_x", user, client=fake_client(fake))


def test_relevance_quarantine_notifies_and_acceptance_queues_links(monkeypatch) -> None:
    fake, user = FakePostgrest(), str(uuid.uuid4())
    m1, m2 = str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["materials"] = {
        m1: {"id": m1, "user_id": user, "title": "Cricket rules", "link_mode": "suggest", "deleted_at": None},
        m2: {"id": m2, "user_id": user, "title": "Search algorithms", "link_mode": "suggest", "deleted_at": None}}
    fake.tables["processing_jobs"] = {"j": {"id": "j", "stages": []}}
    verdicts = {m1: {"status": "quarantined", "reason": "It is about sport.",
                     "move_to": {"context_id": "c2", "title": "Hobbies"}},
                m2: {"status": "accepted", "reason": "Matches AI topics."}}

    async def check(db, material_id):
        return verdicts[str(material_id)]

    monkeypatch.setattr(relevance, "check", check)
    db = scoped(fake, user)
    progress = queue.Progress(ServiceRest(BASE, "k", client=fake_client(fake)), {"id": "j", "stages": []})
    for m in (m1, m2):
        run(handlers.check_relevance(db, None, {"target": {"material_id": m}}, progress))
    [note] = fake.tables["notifications"].values()
    assert note["kind"] == "off_topic" and note["title"] == "Not related to your subjects"
    assert "Cricket rules" in note["body"] and "Hobbies" in note["body"] and note["data"]["file"] == "Cricket rules"
    assert note["data"]["material_id"] == m1 and note["link"] == f"/subjects?tab=files&open={m1}"
    queued = [j for j in fake.tables["processing_jobs"].values() if j.get("kind")]
    assert [(j["kind"], j["target"]) for j in queued] == [("suggest_links", {"material_id": m2})]


def test_manual_link_mode_and_quarantine_stop_link_suggestions(monkeypatch) -> None:
    fake, user = FakePostgrest(), str(uuid.uuid4())
    m = str(uuid.uuid4())
    fake.tables["materials"] = {m: {"id": m, "user_id": user, "title": "Notes", "link_mode": "manual",
                                    "deleted_at": None, "relevance_status": "accepted"}}
    fake.tables["processing_jobs"] = {"j": {"id": "j", "stages": []}}

    async def check(db, material_id):
        return {"status": "accepted"}

    monkeypatch.setattr(relevance, "check", check)
    db = scoped(fake, user)
    progress = queue.Progress(ServiceRest(BASE, "k", client=fake_client(fake)), {"id": "j", "stages": []})
    run(handlers.check_relevance(db, None, {"target": {"material_id": m}}, progress))
    assert not [j for j in fake.tables["processing_jobs"].values() if j.get("kind")]  # student maps by hand
    fake.tables["materials"][m]["relevance_status"] = "quarantined"
    out = run(handlers.suggest_links(db, None, {"target": {"material_id": m}}, progress))
    assert out == {"skipped": "quarantined or removed"}


# ------------------------------------------------------------------------------------------------- the relevance guard
@pytest.fixture
def rel_env(monkeypatch):
    fake, user = FakePostgrest(), str(uuid.uuid4())
    m, v, ctx = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["materials"] = {m: {"id": m, "user_id": user, "title": "Deck", "context_id": ctx,
                                    "current_version_id": v, "deleted_at": None, "relevance_status": "pending"}}
    fake.tables["material_pages"] = {"p1": {"id": "p1", "user_id": user, "material_version_id": v, "material_id": m, "page_no": 1,
                                            "text": "Breadth first search uses a queue"}}

    async def profile(db, context_id):
        return ["Artificial Intelligence"], ["Artificial Intelligence — Uninformed search"]

    monkeypatch.setattr(relevance, "context_profile", profile)
    return {"fake": fake, "db": scoped(fake, user), "m": m}


@pytest.mark.parametrize(("score", "verdict", "expected"), [
    (0.60, None, "accepted"),                                   # clearly related: no language model needed
    (0.30, {"verdict": "unrelated", "reason": "A recipe."}, "quarantined"),
    (0.30, {"verdict": "related", "reason": "Search notes."}, "accepted"),
    (0.30, None, "accepted"),                                   # borderline and unchecked: never quarantined
    (0.10, None, "quarantined"),                                # almost nothing in common
])
def test_relevance_decisions(rel_env, monkeypatch, score, verdict, expected) -> None:
    monkeypatch.setattr(relevance, "similarity_score", lambda texts, prof: score)

    async def llm(*a):
        return verdict

    async def nowhere(*a):
        return None

    monkeypatch.setattr(relevance, "llm_verdict", llm)
    monkeypatch.setattr(relevance, "best_other_context", nowhere)
    out = run(relevance.check(rel_env["db"], uuid.UUID(rel_env["m"])))
    row = rel_env["fake"].tables["materials"][rel_env["m"]]
    assert out["status"] == expected == row["relevance_status"]
    assert row["relevance_score"] == round(score, 3) and row["relevance_reason"] and row["relevance_checked_at"]
    if verdict:
        assert row["relevance_reason"] == verdict["reason"]


def test_a_material_the_student_kept_is_not_judged_again(rel_env) -> None:
    rel_env["fake"].tables["materials"][rel_env["m"]]["relevance_status"] = "kept"
    assert run(relevance.check(rel_env["db"], uuid.UUID(rel_env["m"]))) == {"status": "kept"}


# ------------------------------------------------------------------------------------------------------------- the API
@pytest.fixture
def env():
    key, fake = SigningKey(), FakePostgrest()
    reset = install(app, [key], fake)
    yield {"h": {"Authorization": f"Bearer {mint(key)}"}, "fake": fake}
    reset()


def test_jobs_list_and_cancel(env) -> None:
    fake = env["fake"]
    fake.tables["processing_jobs"] = {
        "a": {"id": "a", "kind": "read_document", "status": "running", "target": {"material_id": "m1"}},
        "b": {"id": "b", "kind": "build_article", "status": "queued", "target": {"topic_id": "t"}},
        "c": {"id": "c", "kind": "suggest_links", "status": "failed", "target": {"material_id": "m1"}}}
    body = api.get("/api/v1/jobs", headers=env["h"]).json()
    assert body["counts"] == {"queued": 1, "running": 1, "done": 0, "failed": 1} and len(body["jobs"]) == 3
    assert api.post("/api/v1/jobs/b/cancel", headers=env["h"]).status_code == 422  # not a uuid
    b = str(uuid.uuid4())
    fake.tables["processing_jobs"][b] = {"id": b, "kind": "build_article", "status": "queued", "target": {}}
    assert api.post(f"/api/v1/jobs/{b}/cancel", headers=env["h"]).json() == {"status": "cancelled"}
    assert fake.tables["processing_jobs"][b]["status"] == "cancelled"
    assert api.post(f"/api/v1/jobs/{b}/cancel", headers=env["h"]).status_code == 409  # only waiting jobs
    assert api.get("/api/v1/jobs").status_code == 401


def test_notifications_inbox_and_marking_read(env) -> None:
    fake = env["fake"]
    a, b = str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["notifications"] = {
        a: {"id": a, "kind": "links_ready", "title": "x", "body": "y", "read_at": None},
        b: {"id": b, "kind": "off_topic", "title": "x", "body": "y", "read_at": None}}
    assert api.get("/api/v1/notifications", headers=env["h"]).json()["unread"] == 2
    api.post(f"/api/v1/notifications/{a}/read", headers=env["h"])
    assert api.get("/api/v1/notifications", headers=env["h"]).json()["unread"] == 1
    api.post("/api/v1/notifications/read-all", headers=env["h"])
    assert api.get("/api/v1/notifications", headers=env["h"]).json()["unread"] == 0


def test_keep_or_move_an_off_topic_material(env) -> None:
    fake = env["fake"]
    m, ctx2, n = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["materials"] = {m: {"id": m, "title": "Cricket", "context_id": "c1", "subject_id": "s1",
                                    "relevance_status": "quarantined", "deleted_at": None, "created_at": "x",
                                    "updated_at": "x"}}
    fake.tables["material_topic_mappings"] = {"k": {"id": "k", "material_id": m, "status": "suggested"}}
    fake.tables["notifications"] = {n: {"id": n, "kind": "off_topic", "data": {"material_id": m}, "read_at": None}}
    url = f"/api/v1/materials/{m}/relevance"
    assert api.post(url, json={"decision": "move"}, headers=env["h"]).status_code == 422  # where to?
    assert api.post(url, json={"decision": "move", "context_id": ctx2}, headers=env["h"]).status_code == 404
    fake.tables["academic_contexts"] = {ctx2: {"id": ctx2, "title": "Hobbies"}}
    assert api.post(url, json={"decision": "move", "context_id": ctx2}, headers=env["h"]).json() == {
        "status": "moved"}
    row = fake.tables["materials"][m]
    assert row["context_id"] == ctx2 and row["subject_id"] is None and row["relevance_status"] == "pending"
    assert not fake.tables["material_topic_mappings"]  # old workspace's links removed
    jobs = list(fake.tables["processing_jobs"].values())
    assert [(j["kind"], j["target"]) for j in jobs] == [("check_relevance", {"material_id": m})]

    fake.tables["processing_jobs"].clear()
    assert api.post(url, json={"decision": "keep"}, headers=env["h"]).json() == {"status": "kept"}
    assert fake.tables["materials"][m]["relevance_status"] == "kept"
    assert [j["kind"] for j in fake.tables["processing_jobs"].values()] == ["suggest_links"]
    assert api.post(url, json={"decision": "delete"}, headers=env["h"]).status_code == 422
    assert api.post(f"/api/v1/materials/{uuid.uuid4()}/relevance", json={"decision": "keep"},
                    headers=env["h"]).status_code == 404


def test_prepare_all_queues_only_missing_articles_cheapest_level_first(env) -> None:
    fake = env["fake"]
    ctx, subj, ver = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    t1, t2 = str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True}}
    fake.tables["subjects"] = {subj: {"id": subj, "context_id": ctx, "name": "AI", "archived_at": None}}
    fake.tables["syllabus_versions"] = {ver: {"id": ver, "subject_id": subj, "is_active": True}}
    fake.tables["syllabus_units"] = {}
    fake.tables["syllabus_topics"] = {t1: {"id": t1, "version_id": ver, "title": "Search"},
                                      t2: {"id": t2, "version_id": ver, "title": "Logic"}}
    fake.tables["topic_articles"] = {"a": {"id": "a", "topic_id": t1, "level": "easy", "status": "ready",
                                           "language": "en-IN"}}
    body = api.post("/api/v1/syllabus/prepare-all", json={}, headers=env["h"]).json()
    assert body["topics"] == 2 and body["already_ready"] == 1 and body["queued"] == 7
    jobs = list(fake.tables["processing_jobs"].values())
    assert {(j["target"]["topic_id"], j["target"]["level"]) for j in jobs} == {
        (t, lv) for t in (t1, t2) for lv in ("easy", "moderate", "difficult", "advanced")} - {(t1, "easy")}
    assert min(j["priority"] for j in jobs if j["target"]["level"] == "advanced") > max(
        j["priority"] for j in jobs if j["target"]["level"] == "easy")
    one = api.post("/api/v1/syllabus/prepare-all", json={"levels": ["easy"], "subject_id": str(uuid.uuid4())},
                   headers=env["h"]).json()
    assert one["topics"] == 0 and one["queued"] == 0


def test_export_link_labels_is_queued_once(env) -> None:
    assert api.post("/api/v1/jobs/export-link-labels", headers=env["h"]).json() == {"status": "queued"}
    [job] = env["fake"].tables["processing_jobs"].values()
    assert job["kind"] == "export_link_labels" and job["priority"] == 90


def test_link_decisions_become_labelled_page_examples(monkeypatch, tmp_path) -> None:
    import json

    fake, user = FakePostgrest(), str(uuid.uuid4())
    fake.tables["material_topic_mappings"] = {
        "a": {"id": "a", "user_id": user, "material_id": "m", "material_version_id": "v", "topic_id": "t1",
              "status": "verified", "method": "corrected", "location_from": 2, "location_to": 3, "evidence": [],
              "syllabus_topics": {"title": "Uninformed search"}},
        "b": {"id": "b", "user_id": user, "material_id": "m", "material_version_id": "v", "topic_id": "t2",
              "status": "rejected", "method": "automatic", "location_from": None, "location_to": None,
              "evidence": [{"page": 5}], "syllabus_topics": {"title": "Logic"}},
        "c": {"id": "c", "user_id": user, "material_id": "m", "material_version_id": "v", "topic_id": "t3",
              "status": "suggested", "method": "automatic", "location_from": 1, "location_to": 1, "evidence": []}}
    fake.tables["material_pages"] = {str(n): {"id": str(n), "user_id": user, "material_version_id": "v",
                                               "material_id": "m", "page_no": n, "text": f"page {n}"} for n in (2, 3, 5)}
    fake.tables["processing_jobs"] = {"j": {"id": "j", "stages": []}}
    monkeypatch.setattr(handlers, "LABELS_DIR", tmp_path)
    progress = queue.Progress(ServiceRest(BASE, "k", client=fake_client(fake)), {"id": "j", "stages": []})
    out = run(handlers.export_link_labels(scoped(fake, user), None, {"user_id": user, "target": {}}, progress))
    assert out == {"examples": 3, "positive": 2}  # suggestions are not decisions: never labels
    rows = [json.loads(line) for line in (tmp_path / f"{user}.jsonl").read_text(encoding="utf-8").splitlines()]
    assert {(r["topic"], r["page"], r["label"]) for r in rows} == {
        ("Uninformed search", 2, 1), ("Uninformed search", 3, 1), ("Logic", 5, 0)}


def test_a_syllabus_change_rechecks_every_file_of_the_workspace() -> None:
    from app.api.v1.subjects import recheck_materials
    from app.db.supabase import SupabaseRest

    fake = FakePostgrest()
    fake.tables["materials"] = {
        "a": {"id": "a", "context_id": "c1", "deleted_at": None},
        "b": {"id": "b", "context_id": "c1", "deleted_at": "2026-11-18T00:00:00Z"},  # in Trash: left alone
        "c": {"id": "c", "context_id": "c2", "deleted_at": None}}  # another workspace
    db = SupabaseRest(BASE, "sb_publishable_test", "jwt", client=fake_client(fake))
    assert run(recheck_materials(db, "c1")) == 1
    [job] = fake.tables["processing_jobs"].values()
    assert (job["kind"], job["target"], job["priority"]) == ("check_relevance", {"material_id": "a"}, 40)


def test_a_slow_heartbeat_never_overwrites_a_newer_step() -> None:
    """Regression: the lease heartbeat sent an older copy of the steps that arrived after "save: done"."""
    stored: dict[str, str] = {}  # like the database row: the write that arrives last wins
    calls: list[int] = []

    class SlowDb:
        async def update(self, table, values, filters):
            calls.append(1)
            status = values["stages"][0]["status"]
            if len(calls) == 1:
                await asyncio.sleep(0.05)  # the heartbeat's request is slow
            stored["save"] = status
            return []

    async def scenario():
        p = queue.Progress(SlowDb(), {"id": "j", "stages": [{"name": "save", "status": "running"}]})
        beat = asyncio.create_task(p.heartbeat())
        await asyncio.sleep(0)
        await p.stage("save", "done")
        await beat

    run(scenario())
    assert stored == {"save": "done"} and len(calls) == 2


def test_a_step_added_after_the_job_was_queued_still_shows() -> None:
    fake = FakePostgrest()
    job = {"id": "j", "stages": [{"name": "make exact view", "status": "waiting"}]}
    fake.tables["processing_jobs"] = {"j": dict(job)}
    p = queue.Progress(ServiceRest(BASE, "k", client=fake_client(fake)), job)
    run(p.stage("slide pictures", "done", note="39 slides"))
    names = [(s["name"], s["status"]) for s in fake.tables["processing_jobs"]["j"]["stages"]]
    assert names == [("make exact view", "waiting"), ("slide pictures", "done")]
