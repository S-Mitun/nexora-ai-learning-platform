"""16R Revision: FSRS scheduling, card checks, card writing safeguards and the revision API."""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.providers.base import LLMResult, ProviderError
from app.revision import cards as writer
from app.revision import srs
from tests.authkit import FakePostgrest, SigningKey, install, mint

api = TestClient(app)
NOW = datetime(2026, 12, 6, 12, 0, tzinfo=UTC)
SRC = {"S1": "A stack is a linear data structure that follows the last in, first out (LIFO) principle. Push adds an "
             "element to the top of the stack and pop removes the top element. A queue follows first in, first out "
             "(FIFO) order."}
EVIDENCE = "A stack is a linear data structure that follows the last in, first out (LIFO) principle"


def run(coro):
    return asyncio.run(coro)


def card(**kw):
    return {"front": "What is a stack?", "back": "A linear data structure that follows the last in, first out "
            "(LIFO) principle.", "evidence": EVIDENCE, "source": "S1", **kw}


def new_row(**kw):
    return {"id": "c1", "state": 1, "step": 0, "stability": None, "difficulty": None, "due": NOW.isoformat(),
            "last_review": None, "reps": 0, "lapses": 0, **kw}


# ----------------------------------------------------------------- FSRS
def test_buttons_show_when_a_new_card_comes_back() -> None:
    gaps = srs.preview(new_row(), NOW)
    assert gaps["again"] == 60 and gaps["good"] == 600  # the two learning steps: 1 min, 10 min
    assert 60 < gaps["hard"] < 600
    assert gaps["easy"] >= 86400  # Easy skips learning: days
    assert srs.retrievability(new_row(), NOW) is None and srs.stage(new_row()) == "new"


def test_reviews_move_a_card_from_learning_to_days_and_count_a_lapse() -> None:
    row = new_row()
    t = NOW
    for _ in range(2):  # Good, Good: through both learning steps
        values, log = srs.review(row, "good", t)
        row = {**row, **values}
        t = srs.parse(row["due"])
    assert row["state"] == 2 and row["reps"] == 2 and log["state_before"] == 1
    assert log["interval_s"] >= 86400  # now in review: at least a day away
    shown = srs.preview(row, t)
    values, log = srs.review(row, "good", t)
    assert log["interval_s"] == shown["good"]  # no fuzzing: what the button said is what is saved
    later = srs.parse(values["due"])
    assert srs.retrievability({**row, **values}, later) == pytest.approx(0.9, abs=0.02)  # due ≈ 90 % recall
    forgot, log = srs.review({**row, **values}, "again", later)
    assert forgot["lapses"] == 1 and forgot["state"] == 3 and log["rating"] == 1 and log["state_before"] == 2
    assert srs.is_difficult({**row, **forgot, "lapses": 2})


def test_a_higher_target_retention_brings_cards_back_sooner() -> None:
    row = new_row()
    values, _ = srs.review(row, "easy", NOW)
    row = {**row, **values}
    later = srs.parse(row["due"])
    low = srs.preview(row, later, srs.scheduler(0.8))["good"]
    high = srs.preview(row, later, srs.scheduler(0.95))["good"]
    assert high < low


# ----------------------------------------------------------------- card checks
def test_a_grounded_card_is_kept_with_its_kind_by_level() -> None:
    c = writer.clean(card(), level="easy", sources=SRC)
    assert c["kind"] == "definition" and c["source_ref"] == "S1" and len(c["fingerprint"]) == 16
    assert writer.clean(card(front="Why is a stack called LIFO?"), level="moderate", sources=SRC)["kind"] == "concept"


@pytest.mark.parametrize(("raw", "reason"), [
    (card(evidence="Stacks are made of plates placed on top of each other"), "evidence not in the source"),
    (card(source="S7"), "unknown source"),
    (card(back="A tree of nodes balanced by rotations on every insert."), "not supported"),
    (card(front="According to the passage, what is a stack?"), "talks about the sources"),
    (card(front="A stack follows LIFO. What does a stack follow?", back="LIFO"), "gives the answer away"),
    (card(front="Hi?"), "too short"),
    (card(back="LIFO " * 200), "too long"),
    # about the course, not the subject (found live: a note summarising the syllabus)
    (card(front="How are stacks taught in the course?"), "about the course"),
    (card(front="Which structure does the lab use?", back="The course introduces a linear data structure that follows "
          "the last in, first out (LIFO) principle."), "about the course"),
])
def test_bad_cards_are_dropped_with_a_reason(raw, reason) -> None:
    with pytest.raises(writer.Rejected, match=reason):
        writer.clean(raw, level="easy", sources=SRC)


def test_the_course_of_something_is_not_a_course_of_study() -> None:
    river = {"S1": "The course of a river is the path it follows from its source to its mouth."}
    kept = writer.clean({"front": "What is the course of a river?", "back": "The path it follows from its source to "
                         "its mouth.", "evidence": river["S1"], "source": "S1"}, level="easy", sources=river)
    assert kept["front"] == "What is the course of a river?"
    assert writer.describes_course("This course covers stacks. Students learn queues. The syllabus lists heaps. "
                                   "It supports the SDGs.")
    assert not writer.describes_course(SRC["S1"])
    # a long teaching note that mentions "this course" a few times is still a teaching note
    assert not writer.describes_course("In this course we met stacks. " + (SRC["S1"] + " ") * 15 + " The course also had "
                                       "queues; students learn them later. The syllabus says so.")


class CardLLM:
    def __init__(self, *replies) -> None:
        self.replies = list(replies)
        self.calls: list = []

    async def complete(self, messages, **kw):
        self.calls.append(messages)
        reply = self.replies.pop(0) if self.replies else {"cards": []}
        if isinstance(reply, Exception):
            raise reply
        return LLMResult(text=json.dumps(reply), model="m", provider="p")


class Guard:
    def __init__(self, violation=False) -> None:
        self.violation = violation
        self.category = "x"

    async def moderate(self, text, model=None):
        return self


class Translator:
    async def translate(self, text, source, target):
        return f"[{target}] {text}"


SOURCES = [{"ref": "S1", "kind": "material", "text": SRC["S1"], "material_id": "m1", "title": "DS book",
            "page_from": 3, "page_to": 3, "chunk_ids": ["ch1"]}]


def test_cards_are_written_checked_and_deduplicated() -> None:
    llm = CardLLM({"cards": [card(), card(front="What is a stack ?"),  # the same card twice
                             card(front="What does FIFO order mean for a queue?",
                                  back="A queue follows first in, first out (FIFO) order.",
                                  evidence="A queue follows first in, first out (FIFO) order"),
                             card(evidence="not in the source at all, nothing like it here")]})
    made = run(writer.write_cards(sources=SOURCES, about="Stacks", level="easy", count=2,
                                  existing=["Define a queue in your own words?"], language="en", llm=llm,
                                  groq=Guard(), sarvam=None))
    assert [c["front"] for c in made["cards"]] == ["What is a stack?", "What does FIFO order mean for a queue?"]
    assert made["rejected"] == {"same as a card you already have": 1, "evidence not in the source": 1}
    assert made["cards"][0]["source"]["material_id"] == "m1"
    assert "<source" in llm.calls[0][1].content and "DEFINITION" in llm.calls[0][0].content


class Meaning:
    """Embeddings stub: texts about the same thing get the same vector."""

    async def embed_documents(self, texts):
        return [[1.0, 0.0] if "network address" in t.lower() or "ipv6" in t.lower() else [0.0, 1.0] for t in texts]


def test_the_same_question_in_other_words_is_one_card() -> None:
    # found live: "Define an IPv6 address." and "What is an IPv6 address?" were both kept
    assert writer.core("Define an IPv6 address.") == writer.core("What is an IPv6 address?") == "ipv6 address"
    assert writer.core("Define auto-IP in networking.") == "auto ip"
    cards = [{"front": "Define an IPv6 address."}, {"front": "What is an IPv6 address?"}, {"front": "What is a stack?"}]
    kept = run(writer.drop_duplicates(cards, existing=[]))
    assert [c["front"] for c in kept] == ["Define an IPv6 address.", "What is a stack?"]
    # by meaning: different words, same idea (and one the student already has)
    meaning = run(writer.drop_duplicates([{"front": "Which label identifies a host on an IPv6 network?"},
                                          {"front": "What is a queue?"}],
                                         existing=["What is a 128-bit network address?"], embedder=Meaning()))
    assert [c["front"] for c in meaning] == ["What is a queue?"]


def test_unsafe_cards_are_blocked_and_tamil_cards_are_translated() -> None:
    blocked = run(writer.write_cards(sources=SOURCES, about="Stacks", level="easy", count=1, existing=[],
                                     language="en", llm=CardLLM({"cards": [card()]}), groq=Guard(True), sarvam=None))
    assert blocked["cards"] == [] and blocked["rejected"] == {"blocked by the safety check": 1}
    ta = run(writer.write_cards(sources=SOURCES, about="Stacks", level="easy", count=1, existing=[], language="ta",
                                llm=CardLLM({"cards": [card()]}), groq=Guard(), sarvam=Translator()))
    assert ta["cards"][0]["front"].startswith("[ta-IN]") and ta["cards"][0]["language"] == "ta"


def test_a_note_becomes_passages_without_citation_marks() -> None:
    note = {"id": "n1", "title": "Stacks", "body": "A stack is LIFO [M1].\n\n" + ("Push adds to the top. " * 200)}
    parts = run(writer.note_sources(None, note))
    assert parts[0]["kind"] == "note" and "[M1]" not in parts[0]["text"] and parts[0]["note_id"] == "n1"
    assert all(len(p["text"]) <= writer.NOTE_PART for p in parts)


# ----------------------------------------------------------------- the revision API
@pytest.fixture
def site(monkeypatch):
    key, fake = SigningKey(), FakePostgrest()
    fake.keys["revision_settings"] = "user_id"
    user, ctx, s1, s2, v1, u1, t1, n1 = (str(uuid.uuid4()) for _ in range(8))
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True, "title": "BE CSE"}}
    fake.tables["subjects"] = {s1: {"id": s1, "context_id": ctx, "name": "Data Structures"},
                               s2: {"id": s2, "context_id": ctx, "name": "Networks"}}
    fake.tables["syllabus_versions"] = {v1: {"id": v1, "subject_id": s1, "is_active": True}}
    fake.tables["syllabus_units"] = {u1: {"id": u1, "version_id": v1, "number": 1, "title": "Linear structures"}}
    fake.tables["syllabus_topics"] = {t1: {"id": t1, "version_id": v1, "unit_id": u1, "title": "Stacks",
                                           "syllabus_versions": {"subject_id": s1}}}  # the embedded select
    fake.tables["notes"] = {n1: {"id": n1, "context_id": ctx, "subject_id": s1, "topic_id": t1, "title": "My stack note",
                                 "language": "en", "body": SRC["S1"] + " " + SRC["S1"]}}
    asked: list[dict] = []

    async def material_sources(db, **kw):
        asked.append(kw)
        return {"sources": [dict(s) for s in SOURCES], "hits": [{"chunk_id": "ch1", "confirmed_topic_ids": [t1]}],
                "grounding": "material", "level_match": "exact"}

    llm = CardLLM()
    monkeypatch.setattr(writer, "material_sources", material_sources)
    monkeypatch.setattr("app.api.v1.revision.get_practice_llm", lambda: llm)
    monkeypatch.setattr("app.api.v1.revision.get_groq_services", lambda: Guard())
    monkeypatch.setattr("app.api.v1.revision.get_sarvam", lambda: None)
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=user)}"}, "ctx": ctx, "s1": s1, "s2": s2,
           "t1": t1, "n1": n1, "llm": llm, "asked": asked}
    reset()


TWO = {"cards": [card(), card(front="What does FIFO order mean for a queue?",
                              back="A queue follows first in, first out (FIFO) order.",
                              evidence="A queue follows first in, first out (FIFO) order")]}


def test_ai_cards_are_made_reviewed_and_scheduled(site) -> None:
    h = site["h"]
    site["llm"].replies = [TWO]
    r = api.post("/api/v1/revision/cards/generate", json={"section": 2, "topic_id": site["t1"], "level": "easy", "count": 3},
                 headers=h)
    assert r.status_code == 201, r.text
    made = r.json()
    assert made["made"]["new"] == 2 and made["made"]["grounding"] == "material"
    first = made["cards"][0]
    assert first["origin"] == "ai" and first["grounding"] == "material" and first["kind"] == "definition"
    assert first["topic_id"] == site["t1"] and first["subject_id"] == site["s1"] and first["stage"] == "new"
    assert first["sources"][0]["material_id"] == "m1"
    assert site["asked"][0]["about"] == "Stacks — Data Structures" and site["asked"][0]["level"] == "easy"
    # the same cards again are not added twice
    site["llm"].replies = [TWO]
    again = api.post("/api/v1/revision/cards/generate", json={"section": 2, "topic_id": site["t1"], "level": "easy", "count": 3},
                     headers=h)
    assert again.status_code == 422 and again.json()["error"]["code"] == "NO_CARDS"
    assert "already have" in again.json()["error"]["message"]
    # the AI found nothing to ask (found live: only short stubs to work from) — not blamed on the checks
    site["llm"].replies = [{"cards": []}, {"cards": []}]
    empty = api.post("/api/v1/revision/cards/generate", json={"section": 2, "topic_id": site["t1"], "level": "easy"}, headers=h)
    assert empty.json()["error"]["code"] == "NO_CARDS" and "Pick one topic" in empty.json()["error"]["message"]

    queue = api.get("/api/v1/revision/queue", headers=h).json()
    assert len(queue["cards"]) == 2 and queue["cards"][0]["preview"]["good"] == 600
    done = api.post(f"/api/v1/revision/cards/{first['id']}/review", json={"rating": "easy", "duration_ms": 4000},
                    headers=h).json()
    assert done["card"]["stage"] == "review" and done["interval_s"] >= 86400 and done["lapse"] is False
    queue = api.get("/api/v1/revision/queue", headers=h).json()
    assert [c["id"] for c in queue["cards"]] == [made["cards"][1]["id"]]  # the easy card is days away now

    over = api.get("/api/v1/revision/overview", headers=h).json()
    assert over["counts"]["total"] == 2 and over["counts"]["review"] == 1 and over["counts"]["reviewed_today"] == 1
    assert over["streak"] == 1 and over["next_due"]
    assert over["collections"][0]["subject_id"] == site["s1"] and over["collections"][0]["topics"][0]["title"] == "Stacks"
    assert site["fake"].tables["revision_settings"]  # the first cards switch reminders on

    hist = api.get("/api/v1/revision/history", headers=h).json()
    assert hist["reviews"][0]["front"] == "What is a stack?" and hist["reviews"][0]["rating"] == 4
    stats = api.get("/api/v1/revision/stats", headers=h).json()
    assert stats["reviews"] == 1 and stats["ratings"]["easy"] == 1 and len(stats["daily"]) == 30
    assert sum(d["due"] for d in stats["forecast"]) == 1 and stats["stages"] == {"review": 1, "new": 1}

    end = api.post("/api/v1/revision/sessions/done",
                   json={"started_at": (datetime.now(UTC) - timedelta(minutes=5)).isoformat()}, headers=h).json()
    assert end["reviewed"] == 1 and end["forgotten"] == 0
    kinds = [e["event_type"] for e in site["fake"].tables["learning_events"].values()]
    assert kinds == ["revision.cards_made", "revision.session_completed"]


def test_new_cards_per_day_and_difficult_mode(site) -> None:
    h = site["h"]
    assert api.put("/api/v1/revision/settings", json={"new_per_day": 1}, headers=h).json()["new_per_day"] == 1
    site["llm"].replies = [TWO]
    cards = api.post("/api/v1/revision/cards/generate", json={"section": 2, "topic_id": site["t1"], "level": "easy"},
                     headers=h).json()["cards"]
    assert len(api.get("/api/v1/revision/queue", headers=h).json()["cards"]) == 1  # 1 new card a day
    cid = cards[0]["id"]
    api.post(f"/api/v1/revision/cards/{cid}/review", json={"rating": "good"}, headers=h)
    queue = api.get("/api/v1/revision/queue", headers=h).json()
    assert queue["new_left"] == 0 and [c["id"] for c in queue["cards"]] == [cid]  # its 10-minute step: learn ahead
    site["fake"].tables["revision_cards"][cid].update({"lapses": 3, "state": 2, "stability": 2.0, "difficulty": 8.0})
    hard = api.get("/api/v1/revision/queue", params={"mode": "difficult"}, headers=h).json()["cards"]
    assert [c["id"] for c in hard] == [cid] and hard[0]["difficult"] is True
    diff = api.get("/api/v1/revision/difficult", headers=h).json()
    assert diff["forgotten"] == 1 and diff["lapses"] == 3


def test_my_cards_edit_pause_delete(site) -> None:
    h = site["h"]
    r = api.post("/api/v1/revision/cards", json={"front": "Port of HTTPS?", "back": "443", "subject_id": site["s2"]},
                 headers=h)
    assert r.status_code == 201, r.text
    mine = r.json()["card"]
    assert mine["origin"] == "mine" and mine["grounding"] == "mine" and mine["kind"] == "custom"
    dup = api.post("/api/v1/revision/cards", json={"front": "Port  of HTTPS?", "back": "443"}, headers=h)
    assert dup.status_code == 409
    wrong = api.post("/api/v1/revision/cards", json={"front": "Stack?", "back": "LIFO", "subject_id": site["s2"],
                                                     "topic_id": site["t1"]}, headers=h)
    assert wrong.status_code == 422 and wrong.json()["error"]["code"] == "WRONG_SUBJECT"
    paused = api.patch(f"/api/v1/revision/cards/{mine['id']}", json={"suspended": True, "back": "TCP 443"}, headers=h)
    assert paused.json()["card"]["suspended"] is True and paused.json()["card"]["back"] == "TCP 443"
    assert api.get("/api/v1/revision/queue", headers=h).json()["cards"] == []
    blocked = api.post(f"/api/v1/revision/cards/{mine['id']}/review", json={"rating": "good"}, headers=h)
    assert blocked.status_code == 409
    listed = api.get("/api/v1/revision/cards", params={"state": "suspended", "q": "https"}, headers=h).json()
    assert listed["total"] == 1
    assert api.delete(f"/api/v1/revision/cards/{mine['id']}", headers=h).status_code == 204
    assert api.get("/api/v1/revision/cards", headers=h).json()["total"] == 0


def test_a_note_turns_into_cards_labelled_from_the_note(site) -> None:
    h = site["h"]
    site["llm"].replies = [TWO]
    r = api.post(f"/api/v1/revision/cards/from-note/{site['n1']}", json={"level": "easy"}, headers=h)
    assert r.status_code == 201, r.text
    got = r.json()["cards"]
    assert got[0]["grounding"] == "note" and got[0]["note_id"] == site["n1"]
    assert got[0]["sources"][0] == {"kind": "note", "note_id": site["n1"], "title": "My stack note", "ref": "S1"}
    assert got[0]["topic_id"] == site["t1"]
    by_note = api.get("/api/v1/revision/cards", params={"note_id": site["n1"]}, headers=h).json()
    assert by_note["total"] == 2
    short = str(uuid.uuid4())
    site["fake"].tables["notes"][short] = {"id": short, "context_id": site["ctx"], "title": "x", "body": "too short"}
    assert api.post(f"/api/v1/revision/cards/from-note/{short}", json={}, headers=h).json()["error"]["code"] == \
        "NOTE_TOO_SHORT"
    # a note that only describes the course: every card is about the course → say so, make none
    course = str(uuid.uuid4())
    site["fake"].tables["notes"][course] = {
        "id": course, "context_id": site["ctx"], "subject_id": site["s1"], "title": "Course summary",
        "body": "This course covers stacks and queues over five modules with 30 lab periods. Students learn push and "
                "pop. The course aligns with the Sustainable Development Goals. " + SRC["S1"]}
    site["llm"].calls.clear()
    r = api.post(f"/api/v1/revision/cards/from-note/{course}", json={"level": "easy"}, headers=h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "NOTE_ABOUT_COURSE"
    assert "describes the course" in r.json()["error"]["message"]
    assert site["llm"].calls == []  # refused before asking the AI
    # a teaching note whose cards all come back about the course gets the same answer
    site["llm"].replies = [{"cards": [card(front="How are stacks taught in the course?")]}, {"cards": []}]
    r = api.post(f"/api/v1/revision/cards/from-note/{site['n1']}", json={"level": "easy"}, headers=h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "NOTE_ABOUT_COURSE"


def test_busy_ai_and_settings_validation(site) -> None:
    h = site["h"]
    site["llm"].replies = [ProviderError("p", "busy"), ProviderError("p", "busy")]
    busy = api.post("/api/v1/revision/cards/generate", json={"section": 2, "subject_id": site["s1"]}, headers=h)
    assert busy.status_code == 503 and busy.json()["error"]["code"] == "AI_BUSY"
    bad = api.put("/api/v1/revision/settings", json={"timezone": "Mars/Olympus"}, headers=h)
    assert bad.status_code == 422
    assert api.put("/api/v1/revision/settings", json={"reminder_time": "25:00"}, headers=h).status_code == 422
    ok = api.put("/api/v1/revision/settings", json={"reminders_enabled": False, "reminder_time": "07:30",
                                                     "timezone": "Asia/Kolkata", "retention": 0.85}, headers=h).json()
    assert ok == {"reminders_enabled": False, "reminder_time": "07:30:00", "timezone": "Asia/Kolkata",
                  "new_per_day": 20, "retention": 0.85}
    assert api.get("/api/v1/revision/settings", headers=h).json()["reminder_time"] == "07:30:00"


def test_revision_cards_list_by_section(site) -> None:
    from datetime import UTC, datetime

    now = datetime.now(UTC).isoformat()

    def card(cid: str, grounding: str, **more) -> dict:
        return {"id": cid, "context_id": site["ctx"], "subject_id": site["s1"], "topic_id": site["t1"], "note_id": None,
                "origin": "ai", "grounding": grounding, "level": "easy", "kind": "definition", "front": f"Front {cid}",
                "back": "Back", "sources": [], "language": "en", "state": 1, "step": 0, "reps": 0, "lapses": 0,
                "suspended": False, "due": now, "created_at": now, **more}

    site["fake"].tables["revision_cards"] = {
        "a": card("a", "general", section=1), "b": card("b", "material", section=2),
        "old-file": card("old-file", "note"), "old-open": card("old-open", "general")}  # the last two: no column yet
    got = api.get("/api/v1/revision/cards", headers=site["h"]).json()["cards"]
    assert {c["id"]: c["section"] for c in got} == {"a": 1, "b": 2, "old-file": 2, "old-open": 1}
    for section, ids in ((1, {"a", "old-open"}), (2, {"b", "old-file"})):
        r = api.get("/api/v1/revision/cards", params={"section": section}, headers=site["h"]).json()
        assert {c["id"] for c in r["cards"]} == ids and r["total"] == 2
    assert api.get("/api/v1/revision/cards", params={"section": 3}, headers=site["h"]).status_code == 422


def test_a_hub_also_reviews_the_cards_in_no_subject(site) -> None:
    """Fix round 1: the Revision hub's queue, card list, difficult cards and stats take the cards in no subject too."""
    from datetime import UTC, datetime

    now = datetime.now(UTC).isoformat()

    def card(cid: str, subject: str | None, **more) -> dict:
        return {"id": cid, "context_id": site["ctx"], "subject_id": subject, "topic_id": None, "note_id": None,
                "origin": "mine", "grounding": "mine", "level": "easy", "kind": "custom", "front": f"Front {cid}",
                "back": "Back", "sources": [], "language": "en", "state": 1, "step": 0, "reps": 0, "lapses": 0,
                "suspended": False, "due": now, "created_at": now, **more}

    hard = {"reps": 3, "lapses": 5, "state": 2, "stability": 1.0, "difficulty": 9.0, "last_review": now}
    site["fake"].tables["revision_cards"] = {
        "a": card("a", site["s1"]), "b": card("b", None), "c": card("c", site["s2"]),
        "ha": card("ha", site["s1"], **hard), "hb": card("hb", None, **hard), "hc": card("hc", site["s2"], **hard)}
    alone, hub = {"subject_id": site["s1"]}, {"subject_id": site["s1"], "unfiled": "true"}

    def ids(path, params, key="cards"):
        return {c["id"] for c in api.get(path, params=params, headers=site["h"]).json()[key]}

    assert ids("/api/v1/revision/queue", alone) == {"a", "ha"}
    assert ids("/api/v1/revision/queue", hub) == {"a", "b", "ha", "hb"}
    assert ids("/api/v1/revision/cards", hub) == {"a", "b", "ha", "hb"}
    assert ids("/api/v1/revision/difficult", alone) == {"ha"}
    assert ids("/api/v1/revision/difficult", hub) == {"ha", "hb"}
    stats = api.get("/api/v1/revision/stats", params=hub, headers=site["h"]).json()
    assert sum(f["due"] for f in stats["forecast"]) == 2  # the two reviewed cards: one in s1, one in no subject
