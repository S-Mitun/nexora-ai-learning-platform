"""Task 7: a school class's official syllabus (NCERT, Tamil Nadu SCERT) is copied into each picked subject.

A class or subject with no official syllabus says so: nothing is copied, the student is told and can upload one.
Before the migration that adds `official_syllabi` is applied, every subject simply has none.
"""

from __future__ import annotations

import asyncio
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from app.academics import official
from app.db.supabase import SupabaseRest
from app.main import app
from tests.authkit import FakePostgrest, SigningKey, install, mint

client = TestClient(app, base_url="http://127.0.0.1")

PRIMARY, CBSE = str(uuid.uuid4()), str(uuid.uuid4())
MATHS, ENGLISH, WORLD = (str(uuid.uuid4()) for _ in range(3))
NOW = "2026-12-15T10:00:00+00:00"

MATHS_3 = {
    "course_title": "Maths Mela",
    "units": [{"number": 1, "title": "Maths Mela", "topics": [
        {"title": "What's in a Name?", "official_key": "ncert:cemm1:1"},
        {"title": "Toy Joy", "official_key": "ncert:cemm1:2"},
    ]}],
    "resources": [{"kind": "textbook", "text": "NCERT, Maths Mela, Class 3", "url": "https://ncert.nic.in/textbook.php"}],
}


class NoOfficialTable(FakePostgrest):
    """The database before the Task 7 migration: the table is unknown to PostgREST."""

    def handler(self, request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/rest/v1/official_syllabi"):
            return httpx.Response(404, json={"code": "PGRST205", "message": "Could not find the table"})
        return super().handler(request)


def build(fake: FakePostgrest) -> dict:
    key = SigningKey()
    me = str(uuid.uuid4())
    fake.tables["education_levels"] = {"school": {"code": "school", "name": "School"}}
    fake.tables["programmes"] = {PRIMARY: {
        "id": PRIMARY, "code": "SCHOOL_PRIMARY", "level_code": "school", "name": "Classes 1-5", "term_kind": "class",
        "term_min": 1, "term_max": 5, "streams": []}}
    fake.tables["curricula"] = {CBSE: {"id": CBSE, "code": "CBSE", "level_code": "school", "name": "CBSE (NCERT)"}}
    fake.tables["catalog_sources"] = {"ncert_2026": {
        "id": "ncert_2026", "title": "NCERT textbooks, classes 1 to 6", "url": "https://ncert.nic.in/textbook.php",
        "academic_year": "2026-27", "regulation": None, "verified_on": "2026-12-15", "note": None}}

    def subject(sid: str, name: str, term: tuple[int, int]) -> dict:
        return {"id": sid, "curriculum_id": CBSE, "programme_id": PRIMARY, "department_id": None, "stream": None,
                "term_from": term[0], "term_to": term[1], "name": name, "code": None, "kind": "core",
                "source_id": "ncert_2026", "retired_at": None}

    fake.tables["catalog_subjects"] = {MATHS: subject(MATHS, "Mathematics", (1, 5)),
                                       ENGLISH: subject(ENGLISH, "English", (1, 5)),
                                       WORLD: subject(WORLD, "The World Around Us", (3, 5))}
    # Mathematics has an official syllabus for class 3 only; English and The World Around Us have none here
    fake.tables["official_syllabi"] = {"m3": {"catalog_subject_id": MATHS, "class": 3, "payload": MATHS_3,
                                              "source_id": "ncert_2026"}}
    saved: list[dict] = []

    def create_rpc(args: dict) -> dict:
        cid = str(uuid.uuid4())
        fake.tables.setdefault("academic_contexts", {})[cid] = {
            "id": cid, "user_id": me, "level_code": args["p_level_code"], "curriculum_id": args["p_curriculum_id"],
            "custom_curriculum": None, "programme_id": args["p_programme_id"], "department_id": None, "stream": None,
            "term": args["p_term"], "institution": None, "title": args["p_title"], "is_active": True,
            "archived_at": None, "created_at": NOW, "updated_at": NOW}
        picked = sorted((fake.tables["catalog_subjects"][s] for s in args["p_catalog_subject_ids"]),
                        key=lambda r: r["name"])  # the real RPC inserts them by name
        for pos, row in enumerate(picked):
            sid = str(uuid.uuid4())
            fake.tables.setdefault("subjects", {})[sid] = {
                "id": sid, "context_id": cid, "name": row["name"], "code": None, "catalog_subject_id": row["id"],
                "color": None, "position": pos, "archived_at": None, "created_at": NOW}
        return fake.tables["academic_contexts"][cid]

    def save_rpc(args: dict) -> dict:
        saved.append(args)
        return {"id": str(uuid.uuid4()), "subject_id": args["p_subject_id"], "version_no": 1,
                "source": args["p_payload"]["source"], "is_active": True}

    fake.rpcs["create_academic_context"] = create_rpc
    fake.rpcs["save_syllabus_version"] = save_rpc
    reset = install(app, [key], fake)
    db = SupabaseRest("https://test-project.supabase.co", "sb_publishable_test", mint(key, sub=me),
                      client=httpx.AsyncClient(transport=httpx.MockTransport(fake.handler)))
    return {"fake": fake, "db": db, "saved": saved, "reset": reset,
            "headers": {"Authorization": f"Bearer {mint(key, sub=me)}"}}


@pytest.fixture
def env():
    e = build(FakePostgrest())
    yield e
    e["reset"]()


@pytest.fixture
def before_migration():
    e = build(NoOfficialTable())
    yield e
    e["reset"]()


def create(e: dict, term: int, picked: list[str]) -> httpx.Response:
    return client.post("/api/v1/academics/contexts", headers=e["headers"], json={
        "level_code": "school", "title": f"Classes 1-5 · Class {term}", "curriculum_id": CBSE,
        "programme_id": PRIMARY, "term": term, "catalog_subject_ids": picked})


def test_class_without_an_official_syllabus_says_so(env) -> None:
    assert asyncio.run(official.copy_into(env["db"], str(uuid.uuid4()), MATHS, 4)) is None  # maths: class 3 only
    assert asyncio.run(official.copy_into(env["db"], str(uuid.uuid4()), ENGLISH, 3)) is None
    r = create(env, 4, [MATHS, ENGLISH])
    assert r.status_code == 201
    # the workspace and both subjects are made; onboarding says that neither has an official syllabus
    assert [(o["name"], o["status"], o["version_id"]) for o in r.json()["official"]] == [
        ("English", "none", None), ("Mathematics", "none", None)]
    assert len(env["fake"].tables["subjects"]) == 2
    assert env["saved"] == []  # nothing empty is saved as a syllabus


def test_copy_into_saves_the_official_syllabus_with_its_keys(env) -> None:
    sid = str(uuid.uuid4())
    version = asyncio.run(official.copy_into(env["db"], sid, MATHS, 3))
    assert version
    [call] = env["saved"]
    assert call["p_subject_id"] == sid
    payload = call["p_payload"]
    assert payload["source"] == "official" and payload["activate"] is True
    assert payload["course_title"] == "Maths Mela"
    assert [(t["title"], t["official_key"]) for t in payload["units"][0]["topics"]] == [
        ("What's in a Name?", "ncert:cemm1:1"), ("Toy Joy", "ncert:cemm1:2")]


def test_onboarding_copies_the_official_syllabus_into_each_picked_subject(env) -> None:
    r = create(env, 3, [MATHS, ENGLISH])
    assert r.status_code == 201
    out = {o["name"]: o for o in r.json()["official"]}
    assert out["Mathematics"]["status"] == "copied" and out["Mathematics"]["version_id"]
    assert (out["English"]["status"], out["English"]["version_id"]) == ("none", None)
    [call] = env["saved"]
    maths = next(s for s in env["fake"].tables["subjects"].values() if s["name"] == "Mathematics")
    assert call["p_subject_id"] == maths["id"]
    assert r.json()["title"] == "Classes 1-5 · Class 3"


def test_suggested_subjects_say_which_have_an_official_syllabus(env) -> None:
    r = client.get("/api/v1/academics/catalog/subjects", headers=env["headers"],
                   params={"programme_id": PRIMARY, "curriculum_id": CBSE, "term": 3})
    assert r.status_code == 200
    assert {s["name"]: s["official"] for s in r.json()["subjects"]} == {
        "Mathematics": True, "English": False, "The World Around Us": False}
    r = client.get("/api/v1/academics/catalog/subjects", headers=env["headers"],
                   params={"programme_id": PRIMARY, "curriculum_id": CBSE, "term": 2})
    assert {s["name"]: s["official"] for s in r.json()["subjects"]} == {"Mathematics": False, "English": False}


def test_before_the_migration_no_subject_has_an_official_syllabus(before_migration) -> None:
    e = before_migration
    assert asyncio.run(official.copy_into(e["db"], str(uuid.uuid4()), MATHS, 3)) is None
    r = client.get("/api/v1/academics/catalog/subjects", headers=e["headers"],
                   params={"programme_id": PRIMARY, "curriculum_id": CBSE, "term": 3})
    assert r.status_code == 200
    assert {s["name"]: s["official"] for s in r.json()["subjects"]}["Mathematics"] is False
    r = create(e, 3, [MATHS])
    assert r.status_code == 201
    assert [(o["name"], o["status"]) for o in r.json()["official"]] == [("Mathematics", "none")]
    assert e["saved"] == []


def test_a_copy_that_fails_keeps_the_workspace_and_says_so(env) -> None:
    env["fake"].rpcs.pop("save_syllabus_version")  # the fake answers 404 for an unknown function
    r = create(env, 3, [MATHS])
    assert r.status_code == 201
    assert [(o["name"], o["status"], o["version_id"]) for o in r.json()["official"]] == [
        ("Mathematics", "failed", None)]


def test_the_largest_official_syllabus_can_be_edited_and_saved() -> None:
    """The subject editor sends a copied official syllabus back whole on "Save as new version". The largest counts and
    lengths of the official payloads built on 2026-12-15: 20 units, 15 topics in a unit, 17 subtopics in a topic, 78
    outcomes (Environmental Science, class 2), a unit title of 438 characters, a topic of 418, a subtopic of 176 and an
    outcome of 375."""
    from app.api.v1.subjects import SyllabusIn

    units = [{"number": n, "title": f"Unit {n}", "hours": None, "tools": [], "topics": [{"title": "Topic", "subtopics": []}]}
             for n in range(1, 21)]
    units[0]["title"] = "C-1.1 " + "u" * 432
    units[0]["topics"] = [{"title": "t" * 418 if n == 0 else f"Topic {n}",
                           "subtopics": ["s" * 176] + [f"Subtopic {k}" for k in range(16)] if n == 0 else []}
                          for n in range(15)]
    outcomes = [{"code": f"{n // 6 + 1}.{n % 6 + 1}", "description": "o" * 375, "level": None} for n in range(78)]
    body = SyllabusIn.model_validate({"course_title": "Environmental Science, Class 2", "source": "manual",
                                      "units": units, "outcomes": outcomes})
    assert (len(body.units), len(body.units[0].topics), len(body.units[0].topics[0].subtopics), len(body.outcomes)) == (
        20, 15, 17, 78)
    assert len(body.units[0].title) == 438 and len(body.units[0].topics[0].title) == 418
