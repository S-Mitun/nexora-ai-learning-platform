"""14R Notes studio: notes in the active workspace, versions on every change, AI notes, saved assistant answers."""

from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.notes import generate as writer
from tests.authkit import FakePostgrest, SigningKey, install, mint

api = TestClient(app)


@pytest.fixture
def site(monkeypatch):
    key, fake = SigningKey(), FakePostgrest()
    user, ctx, other_ctx, s1, s2, topic = (str(uuid.uuid4()) for _ in range(6))
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True, "title": "BE CSE"}}
    fake.tables["subjects"] = {s1: {"id": s1, "context_id": ctx, "name": "AI"},
                               s2: {"id": s2, "context_id": other_ctx, "name": "Old"}}
    fake.tables["syllabus_topics"] = {topic: {"id": topic, "title": "Agents", "syllabus_versions": {"subject_id": s1}}}
    monkeypatch.setattr("app.api.v1.notes.get_llm", lambda: object())
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=user)}"}, "ctx": ctx, "s1": s1, "s2": s2,
           "topic": topic}
    reset()


def test_writing_a_note_on_a_topic_files_it_under_the_topics_subject(site) -> None:
    r = api.post("/api/v1/notes", json={"title": "  Agents  basics ", "body": "An agent acts.", "topic_id": site["topic"]},
                 headers=site["h"])
    assert r.status_code == 201, r.text
    note = r.json()["note"]
    assert (note["title"], note["subject_id"], note["topic_id"], note["kind"], note["context_id"]) == (
        "Agents basics", site["s1"], site["topic"], "mine", site["ctx"])
    wrong = api.post("/api/v1/notes", json={"title": "x", "subject_id": site["s2"]}, headers=site["h"])
    assert wrong.status_code == 422 and wrong.json()["error"]["code"] == "WRONG_CONTEXT"
    assert [e["event_type"] for e in site["fake"].tables["learning_events"].values()] == ["note.created"]


def test_every_change_keeps_the_previous_version_and_any_version_can_come_back(site) -> None:
    h = site["h"]
    note = api.post("/api/v1/notes", json={"title": "Search", "body": "v1"}, headers=h).json()["note"]
    api.patch(f"/api/v1/notes/{note['id']}", json={"body": "v2"}, headers=h)
    api.patch(f"/api/v1/notes/{note['id']}", json={"pinned": True}, headers=h)  # no text change: no version
    versions = api.get(f"/api/v1/notes/{note['id']}/versions", headers=h).json()["versions"]
    assert [v["body"] for v in versions] == ["v1"]
    restored = api.post(f"/api/v1/notes/{note['id']}/versions/{versions[0]['id']}/restore", headers=h).json()["note"]
    assert restored["body"] == "v1"
    bodies = sorted(v["body"] for v in site["fake"].tables["note_versions"].values())
    assert bodies == ["v1", "v2"]  # restoring kept "v2" too
    assert api.delete(f"/api/v1/notes/{note['id']}", headers=h).status_code == 204
    assert api.get(f"/api/v1/notes/{note['id']}", headers=h).status_code == 404


def test_lists_show_a_snippet_and_filter_by_kind(site) -> None:
    h, fake = site["h"], site["fake"]
    api.post("/api/v1/notes", json={"title": "Mine", "body": "word " * 100}, headers=h)
    fake.tables["notes"]["ai1"] = {"id": "ai1", "context_id": site["ctx"], "title": "AI", "body": "b", "kind": "ai",
                                   "subject_id": None, "topic_id": None, "format": "summary", "language": "en",
                                   "pinned": False, "created_at": "x", "updated_at": "x", "sources": []}
    mine = api.get("/api/v1/notes?kind=mine", headers=h).json()["notes"]
    assert [n["title"] for n in mine] == ["Mine"] and len(mine[0]["snippet"]) == 200 and "body" not in mine[0]
    assert [n["title"] for n in api.get("/api/v1/notes?kind=ai", headers=h).json()["notes"]] == ["AI"]


def test_ai_notes_come_from_the_materials_or_say_what_to_upload(site, monkeypatch) -> None:
    async def write(db, **kw):
        assert kw["fmt"] == "revision" and kw["topic"]["title"] == "Agents"
        return {"title": "Agents — Revision notes", "body": "- An agent acts [S1].", "grounding": "materials",
                "scope": "topic", "sources": [{"ref": "S1", "material_id": "m1", "title": "Deck", "cited": True}]}

    monkeypatch.setattr(writer, "write_note", write)
    r = api.post("/api/v1/notes/generate", json={"topic_id": site["topic"], "format": "revision"}, headers=site["h"])
    assert r.status_code == 201, r.text
    note = r.json()["note"]
    assert (note["kind"], note["format"], note["subject_id"], note["sources"][0]["ref"]) == (
        "ai", "revision", site["s1"], "S1")

    async def nothing(db, **kw):
        raise writer.NotEnoughMaterial("Agents")

    monkeypatch.setattr(writer, "write_note", nothing)
    r = api.post("/api/v1/notes/generate", json={"topic_id": site["topic"]}, headers=site["h"])
    assert r.status_code == 422 and r.json()["error"]["code"] == "NOT_ENOUGH_MATERIAL"
    assert api.post("/api/v1/notes/generate", json={}, headers=site["h"]).json()["error"]["code"] == "CHOOSE_TOPIC"


def test_an_assistant_answer_is_saved_with_its_sources(site) -> None:
    fake = site["fake"]
    m1, m2 = str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["chat_sessions"] = {"c1": {"id": "c1", "context_id": site["ctx"], "title": "Turing", "mode": "grounded",
                                           "level": "detailed", "language": "en", "subject_id": site["s1"],
                                           "topic_id": None, "material_ids": []}}
    fake.tables["chat_messages"] = {
        m1: {"id": m1, "session_id": "c1", "role": "assistant", "content": "The Turing test [S1].",
               "grounding": "materials", "question": "What is the Turing test?",
               "asked_with": {"language": "ta"}, "sources": [{"ref": "S1", "title": "Deck", "cited": True}]},
        m2: {"id": m2, "session_id": "c1", "role": "assistant", "content": "Not found.", "grounding": "none",
               "question": "x", "asked_with": None, "sources": []}}
    r = api.post("/api/v1/notes/from-answer", json={"message_id": m1}, headers=site["h"])
    assert r.status_code == 201, r.text
    note = r.json()["note"]
    assert (note["title"], note["kind"], note["language"], note["subject_id"], note["sources"][0]["ref"]) == (
        "What is the Turing test?", "answer", "ta", site["s1"], "S1")
    assert api.post("/api/v1/notes/from-answer", json={"message_id": m2}, headers=site["h"]).status_code == 404


def test_the_note_writer_cites_checks_and_translates(monkeypatch) -> None:
    import asyncio

    from app.providers.base import LLMResult

    hit = {"chunk_id": "c1", "parent_id": None, "material_id": "m1", "title": "Deck", "kind": "pptx", "page_from": 4,
           "page_to": 4, "text": "An agent perceives its environment and acts.", "meaning_score": 0.95}
    found = {"evidence": "strong", "results": [hit], "scope": "topic"}

    async def retrieve(db, question, **kw):
        return found

    async def pack(db, hits, budget=3000):
        return [{"ref": "S1", "material_id": "m1", "title": "Deck", "page_from": 4, "page_to": 4,
                 "text": hit["text"], "chunk_ids": ["c1"]}]

    async def screen(groq, sources):
        return sources

    class LLM:
        async def complete(self, messages, **kw):
            assert "FORMAT: Revision notes" in messages[0].content
            return LLMResult(text="- An agent perceives and acts [S1][S7].", model="m", provider="p")

    class Sarvam:
        async def translate_long(self, text, *, source, target):
            return f"[{target}] {text}"

    monkeypatch.setattr(writer.retrieve, "retrieve", retrieve)
    monkeypatch.setattr(writer.pack, "pack", pack)
    monkeypatch.setattr(writer.assistant, "screen", screen)
    made = asyncio.run(writer.write_note(None, topic={"id": "t", "title": "Agents"}, subject={"id": "s", "name": "AI"},
                                         fmt="revision", language="ta", llm=LLM(), groq=None, sarvam=Sarvam()))
    assert made["title"] == "Agents — Revision notes" and made["grounding"] == "materials"
    assert made["body"] == "[ta-IN] - An agent perceives and acts. [S1]"  # invented [S7] removed, citation kept
    assert made["sources"][0]["cited"] is True

    found["evidence"] = "none"
    with pytest.raises(writer.NotEnoughMaterial):
        asyncio.run(writer.write_note(None, topic={"id": "t", "title": "Agents"}, subject=None, fmt="summary",
                                      language="en", llm=LLM(), groq=None, sarvam=Sarvam()))
