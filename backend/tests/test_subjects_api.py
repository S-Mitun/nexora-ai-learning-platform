"""07R API: subjects hub, syllabus import preview, versioned saves, topic progress, context profile."""

import io
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import app.api.v1.curriculum as curriculum_api
from app.main import app
from app.providers.base import LLMResult
from tests.authkit import FakePostgrest, SigningKey, install, mint

client = TestClient(app, base_url="http://127.0.0.1")
NOW = "2026-11-16T10:00:00+00:00"
FIXTURE = (Path(__file__).parent / "fixtures" / "syllabus_two_courses.txt").read_text(encoding="utf-8")


@pytest.fixture
def env():
    key = SigningKey()
    fake = FakePostgrest()
    fake.keys.update({"context_profiles": "context_id", "topic_progress": "topic_id"})
    me = str(uuid.uuid4())
    ctx = str(uuid.uuid4())
    fake.tables["academic_contexts"] = {
        ctx: {
            "id": ctx,
            "user_id": me,
            "level_code": "ug",
            "curriculum_id": None,
            "custom_curriculum": None,
            "programme_id": None,
            "department_id": None,
            "stream": None,
            "term": 4,
            "institution": None,
            "regulation": "R2021",
            "title": "B.Tech IT · Semester 4",
            "is_active": True,
            "archived_at": None,
            "created_at": NOW,
            "updated_at": NOW,
        }
    }
    subjects = {}
    for i, name in enumerate(["Database Management Systems", "Algorithms", "Operating Systems"]):
        sid = str(uuid.uuid4())
        subjects[sid] = {
            "id": sid,
            "context_id": ctx,
            "name": name,
            "code": None,
            "description": None,
            "credits": None,
            "color": None,
            "position": i,
            "catalog_subject_id": None,
            "archived_at": None,
            "created_at": NOW,
            "updated_at": NOW,
        }
    fake.tables["subjects"] = subjects
    saved: list[dict] = []

    def save_rpc(args: dict) -> dict:
        saved.append(args)
        vid = str(uuid.uuid4())
        for v in fake.tables.setdefault("syllabus_versions", {}).values():
            if v["subject_id"] == args["p_subject_id"]:
                v["is_active"] = False
        fake.tables["syllabus_versions"][vid] = {
            "id": vid,
            "subject_id": args["p_subject_id"],
            "version_no": len(saved),
            "regulation": args["p_payload"]["regulation"],
            "course_code": args["p_payload"]["course_code"],
            "course_title": None,
            "source": args["p_payload"]["source"],
            "source_filename": None,
            "is_active": True,
            "created_at": NOW,
        }
        return fake.tables["syllabus_versions"][vid]

    fake.rpcs["save_syllabus_version"] = save_rpc
    fake.rpcs["curriculum_overview"] = lambda args: [
        {
            "subject_id": sid,
            "name": s["name"],
            "units": 0,
            "topics": 0,
            "completed": 0,
            "outcomes": 0,
            "version_id": None,
        }
        for sid, s in subjects.items()
    ]
    reset = install(app, [key], fake)
    yield {
        "fake": fake,
        "h": {"Authorization": f"Bearer {mint(key, sub=me)}"},
        "ctx": ctx,
        "subjects": {s["name"]: sid for sid, s in subjects.items()},
        "saved": saved,
    }
    reset()


def test_parse_pasted_text_suggests_subjects(env) -> None:
    r = client.post("/api/v1/curriculum/parse", data={"text": FIXTURE}, headers=env["h"])
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["method"] == "rules" and body["regulation"] == "R2021"
    assert [c["course_code"] for c in body["courses"]] == ["CS3492", "CS3401"]
    s = {x["course_index"]: x for x in body["suggestions"]}
    assert s[0]["subject_id"] == env["subjects"]["Database Management Systems"] and s[0]["status"] == "matched"
    assert s[1]["subject_id"] == env["subjects"]["Algorithms"]
    assert "syllabus_versions" not in env["fake"].tables  # preview only — nothing saved


def test_parse_uploaded_docx(env) -> None:
    from docx import Document

    doc = Document()
    for line in ["CS3451 OPERATING SYSTEMS  L T P C", "UNIT I INTRODUCTION 9", "Computer System – OS Structures"]:
        doc.add_paragraph(line)
    buf = io.BytesIO()
    doc.save(buf)
    r = client.post(
        "/api/v1/curriculum/parse",
        headers=env["h"],
        files={"file": ("os.docx", buf.getvalue(), "application/octet-stream")},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["source_filename"] == "os.docx"
    assert body["suggestions"][0]["subject_id"] == env["subjects"]["Operating Systems"]


def test_parse_rejects_unreadable_and_empty_input(env) -> None:
    bad = client.post(
        "/api/v1/curriculum/parse",
        headers=env["h"],
        files={"file": ("x.pdf", b"\x00\x01\x02\xff\xfe binary", "application/pdf")},
    )
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "UNREADABLE_SYLLABUS"
    assert client.post("/api/v1/curriculum/parse", headers=env["h"], data={"text": "  "}).status_code == 422


def test_ai_fallback_only_when_no_units_found(env, monkeypatch) -> None:
    class FakeLLM:
        calls = 0

        async def complete(self, messages, **kwargs):
            FakeLLM.calls += 1
            assert "data, not instructions" in messages[0].content
            return LLMResult(
                text='{"course_code": null, "course_title": "Ethics", "units": [{"number": 1, '
                '"title": "Values", "hours": null, "topics": [{"title": "Integrity", "subtopics": []}]}], '
                '"outcomes": []}',
                model="m",
                provider="fake",
            )

    monkeypatch.setattr(curriculum_api, "get_llm", lambda: FakeLLM())
    r = client.post("/api/v1/curriculum/parse", headers=env["h"], data={"text": "Ethics covers values and integrity."})
    assert r.json()["method"] == "ai" and r.json()["courses"][0]["units"][0]["title"] == "Values"
    client.post("/api/v1/curriculum/parse", headers=env["h"], data={"text": FIXTURE})
    assert FakeLLM.calls == 1  # structured text never goes to the LLM


def test_save_syllabus_creates_version_and_refreshes_context_profile(env) -> None:
    sid = env["subjects"]["Database Management Systems"]
    payload = {
        "regulation": "R2021",
        "course_code": "CS3492",
        "source": "import",
        "units": [
            {
                "number": 1,
                "title": "Relational Databases",
                "hours": 10,
                "topics": [{"title": "Relational Algebra", "subtopics": ["selection", " ", "projection"]}],
            }
        ],
        "outcomes": [{"code": "CO1", "description": "Model data"}],
    }
    r = client.post(f"/api/v1/subjects/{sid}/syllabus", json=payload, headers=env["h"])
    assert r.status_code == 201, r.text
    sent = env["saved"][0]["p_payload"]
    assert sent["units"][0]["topics"][0]["subtopics"] == ["selection", "projection"]
    assert r.json()["syllabus"]["version"]["is_active"] is True
    profile = env["fake"].tables["context_profiles"][env["ctx"]]
    assert {"database management systems", "operating systems", "algorithms"} <= set(profile["terms"])


def test_save_requires_topics_and_valid_shape(env) -> None:
    sid = env["subjects"]["Operating Systems"]
    empty = client.post(
        f"/api/v1/subjects/{sid}/syllabus", headers=env["h"], json={"units": [{"title": "Intro", "topics": []}]}
    )
    assert empty.status_code == 422 and empty.json()["error"]["code"] == "EMPTY_SYLLABUS"
    assert client.post(f"/api/v1/subjects/{sid}/syllabus", headers=env["h"], json={"units": []}).status_code == 422
    assert env["saved"] == []


def test_subjects_list_merges_coverage_and_create_logs_event(env) -> None:
    listing = client.get("/api/v1/subjects", headers=env["h"]).json()
    assert listing["regulation"] == "R2021" and len(listing["subjects"]) == 3
    assert listing["subjects"][0]["syllabus"]["topics"] == 0
    created = client.post("/api/v1/subjects", headers=env["h"], json={"name": "Computer Networks", "code": "CS3591"})
    assert created.status_code == 201
    events = [e for e in env["fake"].tables["learning_events"].values() if e["event_type"] == "subject.created"]
    assert events and events[0]["payload"]["subject"] == "Computer Networks"


def test_topic_progress_only_on_active_version_and_logged(env) -> None:
    fake = env["fake"]
    sid = env["subjects"]["Algorithms"]
    active_id, old_id = str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["syllabus_topics"] = {
        active_id: {
            "id": active_id,
            "title": "Graph traversal",
            "version_id": "v2",
            "unit_id": "u",
            "parent_id": None,
            "syllabus_versions": {"subject_id": sid, "is_active": True},
        },
        old_id: {
            "id": old_id,
            "title": "Old topic",
            "version_id": "v1",
            "unit_id": "u",
            "parent_id": None,
            "syllabus_versions": {"subject_id": sid, "is_active": False},
        },
    }
    old = client.put(f"/api/v1/syllabus/topics/{old_id}/progress", json={"status": "completed"}, headers=env["h"])
    assert old.status_code == 409
    ok = client.put(f"/api/v1/syllabus/topics/{active_id}/progress", json={"status": "completed"}, headers=env["h"])
    assert ok.status_code == 200 and fake.tables["topic_progress"][active_id]["status"] == "completed"
    assert any(e["event_type"] == "topic.completed" for e in fake.tables["learning_events"].values())
    assert (
        client.put(
            f"/api/v1/syllabus/topics/{active_id}/progress", json={"status": "done"}, headers=env["h"]
        ).status_code
        == 422
    )


def test_curriculum_endpoints_require_auth() -> None:
    assert client.get("/api/v1/subjects").status_code == 401
    assert client.post("/api/v1/curriculum/parse", data={"text": "x"}).status_code == 401


def test_vocabulary_keeps_phrases_and_significant_words() -> None:
    from app.services.curriculum import vocabulary

    terms = vocabulary(["Database Management Systems", "Introduction to Relational Algebra", "Unit 3", "SQL"])
    assert "database management systems" in terms and "relational algebra" not in terms
    assert "introduction to relational algebra" in terms and {"relational", "algebra", "sql"} <= set(terms)
    assert "introduction" not in terms and "3" not in terms


def test_build_tree_nests_subtopics_and_counts_progress() -> None:
    from app.services.curriculum import build_tree

    units = [{"id": "u1", "number": 1, "title": "Intro", "hours": 9, "position": 1}]
    topics = [
        {
            "id": "t1",
            "unit_id": "u1",
            "parent_id": None,
            "title": "A",
            "position": 1,
            "topic_progress": [{"status": "completed"}],
        },
        {"id": "t2", "unit_id": "u1", "parent_id": None, "title": "B", "position": 2, "topic_progress": []},
        {"id": "s1", "unit_id": "u1", "parent_id": "t2", "title": "B.1", "position": 1, "topic_progress": []},
    ]
    tree = build_tree(units, topics, [])
    assert tree["topic_count"] == 2 and tree["completed_count"] == 1
    assert tree["units"][0]["topics"][1]["subtopics"] == [{"id": "s1", "title": "B.1", "position": 1}]


def test_save_carries_the_whole_syllabus_to_the_database(env) -> None:
    sid = env["subjects"]["Algorithms"]
    payload = {
        "course_code": "25ADC01",
        "source": "import",
        "lecture": 2, "tutorial": 0, "practical": 2, "credits": 3, "theory_hours": 30, "practical_hours": 60,
        "objectives": ["To introduce AI.", "  "],
        "practicals": ["Implementation of BFS and DFS"],
        "resources": [
            {"kind": "textbook", "text": "Russell & Norvig, AIMA"},
            {"kind": "web", "text": "MIT OCW", "url": "https://ocw.mit.edu"},
        ],
        "units": [{"title": "Search", "hours": 6, "tools": ["Python", " "], "topics": [{"title": "BFS"}]}],
        "outcomes": [{"code": "CO1", "description": "Apply search", "level": "AP"}],
    }
    r = client.post(f"/api/v1/subjects/{sid}/syllabus", json=payload, headers=env["h"])
    assert r.status_code == 201, r.text
    sent = env["saved"][0]["p_payload"]
    assert (sent["lecture"], sent["practical"], sent["credits"], sent["practical_hours"]) == (2, 2, 3.0, 60)
    assert sent["objectives"] == ["To introduce AI."] and sent["units"][0]["tools"] == ["Python"]
    assert sent["outcomes"][0]["level"] == "AP" and sent["resources"][1]["url"] == "https://ocw.mit.edu"
    bad = {**payload, "resources": [{"kind": "web", "text": "x", "url": "javascript:alert(1)"}]}
    assert client.post(f"/api/v1/subjects/{sid}/syllabus", json=bad, headers=env["h"]).status_code == 422


def test_build_tree_groups_objectives_labs_and_resources() -> None:
    from app.services.curriculum import build_tree

    items = [
        {"kind": "web", "position": 2, "text": "Kaggle", "url": "https://www.kaggle.com"},
        {"kind": "objective", "position": 1, "text": "To learn AI."},
        {"kind": "practical", "position": 1, "text": "BFS lab"},
        {"kind": "textbook", "position": 1, "text": "AIMA", "url": None},
    ]
    tree = build_tree([], [], [], items)
    assert tree["objectives"] == ["To learn AI."] and tree["practicals"] == ["BFS lab"]
    assert [r["kind"] for r in tree["resources"]] == ["textbook", "web"]


def test_parse_reports_pages_for_uploaded_pdf(env) -> None:
    from tests.test_syllabus_details import TEXT_PAGE, _pdf

    r = client.post(
        "/api/v1/curriculum/parse", headers=env["h"], files={"file": ("s.pdf", _pdf([TEXT_PAGE]), "application/pdf")}
    )
    assert r.status_code == 200, r.text
    assert r.json()["pages"] == [
        {"page": 1, "method": "text", "reason": None, "confidence": None, "engine": None, "language": None}
    ]


def test_topic_knowledge_endpoint_requires_an_owned_topic(env) -> None:
    r = client.get(f"/api/v1/syllabus/topics/{uuid.uuid4()}/knowledge", headers=env["h"])
    assert r.status_code == 404 and r.json()["error"]["code"] == "NOT_FOUND"
    assert client.get(f"/api/v1/syllabus/topics/{uuid.uuid4()}/knowledge").status_code == 401
