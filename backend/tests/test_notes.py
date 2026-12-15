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


def test_the_list_snippet_is_plain_text() -> None:
    from app.notes.repo import plain_snippet

    body = ("# Summary: Networking (25CYC02)\n\n**What it is:** a core course [S1].\n\n- Item one\n1. Step `two`\n"
            "| Term | Meaning |\n|---|---|\n| IP | address |\n```\n192.168.10.75\n```")
    assert plain_snippet(body) == ("Summary: Networking (25CYC02) What it is: a core course . Item one Step two "
                                   "Term Meaning IP address 192.168.10.75")
    assert plain_snippet("A 3.5 * 2 maths note, C# and 1.5 GB") == "A 3.5 * 2 maths note, C# and 1.5 GB"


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
    assert r.json()["existing"] is False and note["from_message"] == m1
    again = api.post("/api/v1/notes/from-answer", json={"message_id": m1}, headers=site["h"]).json()
    assert again["existing"] is True and again["note"]["id"] == note["id"]  # saved again: the same note, no copy
    assert [n["kind"] for n in fake.tables["notes"].values()] == ["answer"]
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
    assert made["title"] == "Agents: Revision notes" and made["grounding"] == "materials"
    assert made["body"] == "[ta-IN] - An agent perceives and acts. [S1]"  # invented [S7] removed, citation kept
    assert made["sources"][0]["cited"] is True

    found["evidence"] = "none"
    with pytest.raises(writer.NotEnoughMaterial):
        asyncio.run(writer.write_note(None, topic={"id": "t", "title": "Agents"}, subject=None, fmt="summary",
                                      language="en", llm=LLM(), groq=None, sarvam=Sarvam()))


def test_search_finds_notes_by_words_and_by_meaning_and_embeds_only_changed_notes(site, monkeypatch) -> None:
    from app.notes import search

    h, fake = site["h"], site["fake"]
    embedded: list[str] = []

    class Embedder:
        async def embed_documents(self, texts):
            embedded.extend(texts)
            return [[0.1, 0.2] for _ in texts]

        async def embed_query(self, text):
            return [0.1, 0.2]

    async def active_space(db, **kw):
        return {"id": 1}

    monkeypatch.setattr(search.spaces, "active_space", active_space)
    monkeypatch.setattr(search.spaces, "embedder", lambda space: Embedder())
    plants = api.post("/api/v1/notes", json={"title": "Plants", "body": "Leaves make food from sunlight."},
                      headers=h).json()["note"]
    photo = api.post("/api/v1/notes", json={"title": "Photosynthesis", "body": "Chlorophyll traps light."},
                     headers=h).json()["note"]
    cells = api.post("/api/v1/notes", json={"title": "Cells", "body": "Mitochondria release energy."},
                     headers=h).json()["note"]
    similarity = {plants["id"]: 0.91, photo["id"]: 0.895, cells["id"]: 0.70}  # cells: too far in meaning
    fake.rpcs["match_notes"] = lambda args: sorted(
        ({"note_id": i, "similarity": s} for i, s in similarity.items()), key=lambda r: -r["similarity"])

    found = api.get("/api/v1/notes?q=sunlight", headers=h).json()["notes"]
    assert [(n["title"], n["match"]) for n in found] == [("Plants", "both"), ("Photosynthesis", "meaning")]
    assert "body" not in found[0] and found[0]["snippet"].startswith("Leaves")
    chunks = fake.tables["note_chunks"].values()
    assert {c["note_id"] for c in chunks} == {plants["id"], photo["id"], cells["id"]}
    assert all(n["embedded"].startswith("1:") for n in fake.tables["notes"].values())

    embedded.clear()  # nothing changed: nothing embedded again
    api.get("/api/v1/notes?q=mitochondria", headers=h)
    assert embedded == []
    api.patch(f"/api/v1/notes/{cells['id']}", json={"body": "Ribosomes build proteins."}, headers=h)
    api.get("/api/v1/notes?q=protein", headers=h)
    assert embedded == ["Cells\nRibosomes build proteins."]
    assert api.get("/api/v1/notes?q=sunlight&kind=ai", headers=h).json()["notes"] == []  # filters still apply

    fake.rpcs.pop("match_notes")  # meaning unavailable: words still work
    assert [n["title"] for n in api.get("/api/v1/notes?q=chlorophyll", headers=h).json()["notes"]] == [
        "Photosynthesis"]


def test_only_clearly_related_notes_are_found_by_meaning() -> None:
    """Real multilingual-e5-small similarities from the 14R calibration (see the 14R report)."""
    from app.notes.search import related_by_meaning

    def found(*scores):
        return related_by_meaning([{"chunk_id": f"n{i}", "score": s} for i, s in enumerate(scores)])

    # five computer-science notes: every note scores high, the right one stands out from the others
    assert found(0.811, 0.792, 0.778, 0.768, 0.755) == {"n0"}  # "two programs waiting for each other" -> Deadlocks
    assert found(0.845, 0.816, 0.789, 0.785, 0.766) == {"n0"}  # "removing repeated data" -> Normalization only
    assert found(0.857, 0.847, 0.794, 0.786, 0.780) == {"n0", "n1"}  # "find an item quickly" -> Sorting and BST
    assert found(0.831, 0.827, 0.817, 0.814, 0.767) == set()  # "Banker's algorithm": no note stands out
    assert found(0.766, 0.765, 0.747, 0.740, 0.731) == set()  # "cricket match score"
    assert found(0.781, 0.772, 0.758, 0.754, 0.744) == set()  # "photosynthesis in plants"
    # five notes on different subjects
    assert found(0.874, 0.795, 0.790, 0.769, 0.750) == {"n0"}  # "how do plants make food" -> Photosynthesis
    assert found(0.791, 0.783, 0.783, 0.769, 0.761) == set()  # "stock market prices"
    # few notes: compared with a typical unrelated score instead of a median
    assert found(0.86, 0.70) == {"n0"}
    assert found(0.79) == set()
    assert found() == set()


def test_a_tamil_search_also_searches_in_english(site, monkeypatch) -> None:
    from app.notes import search

    asked: list[str] = []

    class Embedder:
        async def embed_documents(self, texts):
            return [[0.0, 1.0] for _ in texts]

        async def embed_query(self, text):
            asked.append(text)
            return [1.0, 0.0] if text.isascii() else [0.0, 1.0]

    async def active_space(db, **kw):
        return {"id": 1}

    class Sarvam:
        configured = True
        calls = 0

        async def translate(self, text, *, source, target):
            Sarvam.calls += 1
            assert (source, target) == ("ta-IN", "en-IN")
            return "database table design"

    monkeypatch.setattr(search.spaces, "active_space", active_space)
    monkeypatch.setattr(search.spaces, "embedder", lambda space: Embedder())
    monkeypatch.setattr("app.api.v1.notes.get_sarvam", lambda: Sarvam())
    note = api.post("/api/v1/notes", json={"title": "Normalization", "body": "1NF, 2NF, 3NF."},
                    headers=site["h"]).json()["note"]
    site["fake"].rpcs["match_notes"] = lambda args: [
        {"note_id": note["id"], "similarity": 0.86 if args["p_query"].startswith("[1") else 0.77}]
    tamil = "தரவுத்தள அட்டவணை"
    for _ in range(2):
        found = api.get(f"/api/v1/notes?q={tamil}", headers=site["h"]).json()["notes"]
        assert [(n["title"], n["match"]) for n in found] == [("Normalization", "meaning")]
    assert asked == [tamil, "database table design"] * 2 and Sarvam.calls == 1  # translated once, then remembered
    words = api.get("/api/v1/notes?q=3NF 1NF", headers=site["h"]).json()["notes"]  # all words, any order
    assert [(n["title"], n["match"]) for n in words] == [("Normalization", "both")]
    from app.notes.repo import _escape_like  # quotes, commas and brackets are not filter syntax: they become spaces
    assert _escape_like('"Banker\'s (algo), 50%_x') == " Banker's  algo   50\\%\\_x"


def test_my_learning_counts_saved_knowledge_per_subject(site) -> None:
    h, fake = site["h"], site["fake"]
    api.post("/api/v1/notes", json={"title": "A", "subject_id": site["s1"]}, headers=h)
    api.post("/api/v1/notes", json={"title": "B"}, headers=h)
    fake.tables["notes"]["ai1"] = {"id": "ai1", "context_id": site["ctx"], "subject_id": site["s1"], "kind": "answer",
                                   "title": "Saved", "updated_at": "2026-11-28T09:00:00+00:00"}
    fake.tables["notes"]["other"] = {"id": "other", "context_id": "another-course", "subject_id": None, "kind": "mine",
                                     "title": "Elsewhere", "updated_at": "2026-11-28T09:00:00+00:00"}
    got = api.get("/api/v1/notes/overview", headers=h).json()
    assert (got["total"], got["ai"], got["mine"], got["last_at"]) == (3, 1, 2, "2026-11-28T09:00:00+00:00")
    assert [(s["subject_id"], s["notes"]) for s in got["subjects"]] == [(site["s1"], 2), (None, 1)]


def test_a_hub_also_lists_the_notes_in_no_subject(site) -> None:
    """Fix round 1: Articles shows its subject's notes and the notes in no subject; a subject workspace asks for its
    subject alone."""
    h, fake = site["h"], site["fake"]
    s3 = str(uuid.uuid4())
    fake.tables["subjects"][s3] = {"id": s3, "context_id": site["ctx"], "name": "Networks"}
    for title, body, subject in (("Agents", "Agents act.", site["s1"]), ("Agents, quick", "Agents sense.", None),
                                 ("Agents elsewhere", "Agents route.", s3)):
        r = api.post("/api/v1/notes", json={"title": title, "body": body, **({"subject_id": subject} if subject else {})},
                     headers=h)
        assert r.status_code == 201, r.text

    def titles(**params):
        return {n["title"] for n in api.get("/api/v1/notes", params=params, headers=h).json()["notes"]}

    assert titles(subject_id=site["s1"]) == {"Agents"}
    assert titles(subject_id=site["s1"], unfiled="true") == {"Agents", "Agents, quick"}
    assert titles(subject_id=site["s1"], unfiled="true", q="agents") == {"Agents", "Agents, quick"}  # with a search
    assert titles(subject_id=site["s1"], unfiled="true", q="agents sense") == {"Agents, quick"}
