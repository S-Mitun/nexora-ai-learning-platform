"""04R: catalog-validated academic contexts, switching/archiving rules, learning preferences."""

import uuid

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.academics import subject_applies
from tests.authkit import FakePostgrest, SigningKey, install, mint

client = TestClient(app, base_url="http://127.0.0.1")

UG, BE, CSE, ECE = "ug", str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
SCHOOL_HS = str(uuid.uuid4())
S_DS, S_ECE, S_SEM1, S_SEM3 = (str(uuid.uuid4()) for _ in range(4))
NOW = "2026-11-16T10:00:00+00:00"


@pytest.fixture
def env():
    key = SigningKey()
    fake = FakePostgrest()
    me = str(uuid.uuid4())
    fake.tables["education_levels"] = {"ug": {"code": "ug", "name": "Undergraduate"},
                                       "school": {"code": "school", "name": "School"}}
    fake.tables["programmes"] = {
        BE: {"id": BE, "code": "BE_BTECH", "level_code": "ug", "name": "B.E. / B.Tech", "term_kind": "semester",
             "term_min": 1, "term_max": 8, "streams": []},
        SCHOOL_HS: {"id": SCHOOL_HS, "code": "SCHOOL_HIGHER_SEC", "level_code": "school", "name": "Classes 11–12",
                    "term_kind": "class", "term_min": 11, "term_max": 12, "streams": ["Commerce"]},
    }
    fake.tables["departments"] = {CSE: {"id": CSE, "programme_id": BE, "code": "CSE", "name": "CSE"},
                                  ECE: {"id": ECE, "programme_id": str(uuid.uuid4()), "code": "ECE", "name": "ECE"}}
    fake.tables["catalog_subjects"] = {
        S_SEM1: {"id": S_SEM1, "programme_id": BE, "department_id": None, "stream": None, "term_from": 1,
                 "term_to": 1, "name": "Engineering Physics", "code": None},
        S_SEM3: {"id": S_SEM3, "programme_id": BE, "department_id": CSE, "stream": None, "term_from": 3,
                 "term_to": 3, "name": "Data Structures", "code": None},
        S_DS: {"id": S_DS, "programme_id": BE, "department_id": CSE, "stream": None, "term_from": 5,
               "term_to": 8, "name": "Deep Learning", "code": None},
        S_ECE: {"id": S_ECE, "programme_id": str(uuid.uuid4()), "department_id": None, "stream": None,
                "term_from": None, "term_to": None, "name": "Signals", "code": None},
    }
    calls: list[dict] = []

    def create_rpc(args: dict) -> dict:
        calls.append(args)
        for row in fake.tables.setdefault("academic_contexts", {}).values():
            row["is_active"] = False
        cid = str(uuid.uuid4())
        fake.tables["academic_contexts"][cid] = {
            "id": cid, "user_id": me, "level_code": args["p_level_code"], "curriculum_id": None,
            "custom_curriculum": None, "programme_id": args["p_programme_id"], "department_id": args["p_department_id"],
            "stream": None, "term": args["p_term"], "institution": None, "title": args["p_title"],
            "is_active": True, "archived_at": None, "created_at": NOW, "updated_at": NOW,
        }
        return fake.tables["academic_contexts"][cid]

    def activate_rpc(args: dict) -> dict:
        for row in fake.tables["academic_contexts"].values():
            row["is_active"] = row["id"] == args["p_context_id"]
        return fake.tables["academic_contexts"][args["p_context_id"]]

    fake.rpcs["create_academic_context"] = create_rpc
    fake.rpcs["activate_academic_context"] = activate_rpc
    reset = install(app, [key], fake)
    yield {"fake": fake, "headers": {"Authorization": f"Bearer {mint(key, sub=me)}"}, "calls": calls, "me": me}
    reset()


def valid_body(**overrides) -> dict:
    body = {"level_code": "ug", "title": "B.E. CSE · Semester 5", "programme_id": BE, "department_id": CSE,
            "term": 5, "catalog_subject_ids": [S_DS], "custom_subjects": ["  Compiler Lab  "]}
    body.update(overrides)
    return body


def test_subject_applicability_rules() -> None:
    common_sem1 = {"department_id": None, "stream": None, "term_from": 1, "term_to": 1}
    cse_elective = {"department_id": CSE, "stream": None, "term_from": 5, "term_to": 8}
    commerce = {"department_id": None, "stream": "Commerce", "term_from": 11, "term_to": 12}
    assert subject_applies(common_sem1, department_id=CSE, stream=None, term=1)
    assert not subject_applies(common_sem1, department_id=CSE, stream=None, term=5)
    assert subject_applies(cse_elective, department_id=CSE, stream=None, term=6)
    assert not subject_applies(cse_elective, department_id=ECE, stream=None, term=6)
    assert subject_applies(commerce, department_id=None, stream="Commerce", term=12)
    assert not subject_applies(commerce, department_id=None, stream="Science (PCM)", term=12)


def test_suggested_subjects_follow_department_and_term(env) -> None:
    r = client.get("/api/v1/academics/catalog/subjects",
                   params={"programme_id": BE, "department_id": CSE, "term": 5}, headers=env["headers"])
    assert r.status_code == 200
    assert [s["name"] for s in r.json()] == ["Deep Learning"]


def test_create_context_calls_rpc_with_clean_arguments(env) -> None:
    r = client.post("/api/v1/academics/contexts", json=valid_body(), headers=env["headers"])
    assert r.status_code == 201, r.text
    args = env["calls"][0]
    assert args["p_catalog_subject_ids"] == [S_DS]
    assert args["p_custom_subjects"] == ["Compiler Lab"]
    assert args["p_term"] == 5
    assert r.json()["is_active"] is True


@pytest.mark.parametrize(
    ("overrides", "fragment"),
    [
        ({"level_code": "school"}, "programme does not belong"),
        ({"department_id": ECE}, "department does not belong"),
        ({"term": 9}, "Term must be between 1 and 8"),
        ({"catalog_subject_ids": [S_ECE]}, "not part of this programme"),
        ({"level_code": "phd"}, "Unknown education level"),
    ],
)
def test_impossible_contexts_are_rejected(env, overrides: dict, fragment: str) -> None:
    r = client.post("/api/v1/academics/contexts", json=valid_body(**overrides), headers=env["headers"])
    assert r.status_code == 422
    assert fragment in r.json()["error"]["message"]
    assert env["calls"] == []


def test_context_needs_at_least_one_subject(env) -> None:
    r = client.post("/api/v1/academics/contexts", json=valid_body(catalog_subject_ids=[], custom_subjects=["  "]),
                    headers=env["headers"])
    assert r.status_code == 422


def test_switching_keeps_history_and_active_context_cannot_be_archived(env) -> None:
    first = client.post("/api/v1/academics/contexts", json=valid_body(), headers=env["headers"]).json()
    second = client.post("/api/v1/academics/contexts", json=valid_body(title="GATE prep", term=7),
                         headers=env["headers"]).json()
    contexts = client.get("/api/v1/academics/contexts", headers=env["headers"]).json()
    assert {c["id"] for c in contexts} == {first["id"], second["id"]}  # history retained
    assert [c["id"] for c in contexts if c["is_active"]] == [second["id"]]

    blocked = client.post(f"/api/v1/academics/contexts/{second['id']}/archive", headers=env["headers"])
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "CONTEXT_ACTIVE"

    archived = client.post(f"/api/v1/academics/contexts/{first['id']}/archive", headers=env["headers"])
    assert archived.status_code == 200 and archived.json()["archived_at"]
    reactivate = client.post(f"/api/v1/academics/contexts/{first['id']}/activate", headers=env["headers"])
    assert reactivate.status_code == 409 and reactivate.json()["error"]["code"] == "CONTEXT_ARCHIVED"

    client.post(f"/api/v1/academics/contexts/{first['id']}/restore", headers=env["headers"])
    switched = client.post(f"/api/v1/academics/contexts/{first['id']}/activate", headers=env["headers"])
    assert switched.status_code == 200 and switched.json()["is_active"] is True


def test_preferences_require_at_least_one_enabled(env) -> None:
    h = env["headers"]
    assert client.put("/api/v1/users/me/preferences", headers=h, json={
        "reading_notes": False, "practice_assessment": False, "interactive_visual": False}).status_code == 422
    ok = client.put("/api/v1/users/me/preferences", headers=h, json={
        "reading_notes": False, "practice_assessment": False, "interactive_visual": True})
    assert ok.status_code == 200 and ok.json()["interactive_visual"] is True
    assert client.get("/api/v1/users/me/preferences", headers=h).json()["reading_notes"] is False


def test_academic_endpoints_require_auth() -> None:
    assert client.get("/api/v1/academics/contexts").status_code == 401
    assert client.get("/api/v1/users/me/preferences").status_code == 401
