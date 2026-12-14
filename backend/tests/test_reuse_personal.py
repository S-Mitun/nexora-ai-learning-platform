"""U5: the same question again, shorter source packs, and a student's own FSRS settings."""

from __future__ import annotations

import asyncio
import math
import random
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.assistant import reuse
from app.main import app
from app.rag import pack
from app.revision import personal, srs
from app.worker import handlers
from tests.authkit import FakePostgrest, SigningKey, install, mint
from tests.test_assistant import FakeLLM, ask, env, hit  # noqa: F401 (env is a fixture)

api = TestClient(app)


def run(coro):
    return asyncio.run(coro)


# ----------------------------------------------------------------- the same question again
def test_the_same_question_over_the_same_pages_is_not_written_again(env) -> None:  # noqa: F811
    done = ask(env, llm=FakeLLM("An agent perceives its environment and acts on it [S1]."))[-1]["data"]["message"]
    sessions = env["fake"].tables["chat_sessions"]
    other = str(uuid.uuid4())
    sessions[other] = {**sessions[env["sid"]], "id": other}
    again = FakeLLM("something else [S1].")
    events = ask(env, "what is an  agent", llm=again, id=other)
    reused = events[-1]["data"]["message"]
    assert again.streamed == [] and again.completed == []  # no AI model wrote anything
    assert reused["content"] == done["content"] and reused["sources"] == done["sources"]
    assert reused["asked_with"]["reused_at"] == done["created_at"] and reused["id"] != done["id"]
    assert [e["event"] for e in events if e["event"] in ("sources", "delta")] == ["sources", "delta"]


def prepared(env) -> str:  # noqa: F811
    """One saved answer, then an empty chat with the same settings."""
    ask(env, llm=FakeLLM("An agent acts [S1]."))
    other, sessions = str(uuid.uuid4()), env["fake"].tables["chat_sessions"]
    sessions[other] = {**sessions[env["sid"]], "id": other}
    return other


@pytest.mark.parametrize("change", [{"level": "simple"}, {"language": "te"}, {"mode": "learning"},
                                    {"subject_id": "another"}])
def test_another_level_language_mode_or_subject_is_another_answer(env, change) -> None:  # noqa: F811
    other, llm = prepared(env), FakeLLM("New answer [S1].")
    ask(env, llm=llm, id=other, **change)
    assert len(llm.streamed) == 1


def test_changed_pages_and_ask_again_write_a_new_answer(env) -> None:  # noqa: F811
    other, llm = prepared(env), FakeLLM("New answer about an agent [S1].")
    ask(env, llm=llm, id=other, replace=True)  # "Ask again"
    assert len(llm.streamed) == 1
    newest = next(iter(env["fake"].tables["assistant_saved_answers"].values()))
    assert env["fake"].tables["chat_messages"][newest["message_id"]]["content"].startswith("New answer")
    env["found"]["results"] = [hit("c9", "An agent is now described in other words.", 4)]
    llm = FakeLLM("Newer answer [S1].")
    ask(env, llm=llm, id=str(uuid.uuid4()))
    assert len(llm.streamed) == 1


def test_only_checked_answers_from_the_students_pages_are_remembered(env) -> None:  # noqa: F811
    ask(env, llm=FakeLLM("NOT_IN_SOURCES"))
    assert not env["fake"].tables.get("assistant_saved_answers")
    assert reuse.key("What is an agent?", [], {}, "simple") is None  # nothing of the student to tie it to


def test_a_world_knowledge_answer_is_reused_for_a_day_only() -> None:
    old = (datetime.now(UTC) - timedelta(days=2)).isoformat()

    class Saved:
        async def select_one(self, table, params):
            return {"message_id": "m"} if table == "assistant_saved_answers" else {
                "id": "m", "grounding": "mixed", "content": "x", "created_at": old}

    assert run(reuse.find(Saved(), "a" * 64, "learning")) is None
    assert run(reuse.find(Saved(), "a" * 64, "grounded"))["id"] == "m"


# ----------------------------------------------------------------- shorter packs
def packed(level: str):
    words = "stack memory pointer element order access first last push pop " * 10
    hits = [{**hit(f"c{i}", f"match {i} {words}", i), "parent_id": f"p{i}"} for i in range(1, 4)]

    class Parents:
        async def select(self, table, params):
            return [{"id": f"p{i}", "text": f"before match {i} {words * 6} after", "page_from": i, "page_to": i + 1,
                     "tokens": 900} for i in range(1, 4)]

    full = run(pack.pack(Parents(), hits))
    return full, pack.shorten(full, hits, level)


def size(sources) -> int:
    return sum(pack.estimate_tokens(s["text"]) for s in sources)


def test_easy_and_moderate_answers_read_less_but_keep_every_page() -> None:
    full, easy = packed("simple")
    _, moderate = packed("detailed")
    assert size(full) > 2200  # otherwise there is nothing to shorten and the test says nothing

    def pages(sources):
        return [(s["ref"], s["material_id"], s["page_from"], s["page_to"], s["chunk_ids"]) for s in sources]

    for short, level in ((easy, "simple"), (moderate, "detailed")):
        assert pages(short) == pages(full)  # same ids, same pages: every citation still has its source
        assert all(f"match {i}" in s["text"] for i, s in enumerate(short, start=1))  # the matching words are there
        assert size(short) < size(full) and size(short) <= pack.SHORT_BUDGETS[level]
    assert easy[0]["text"].startswith("before")  # the best match keeps its surroundings as long as they fit
    assert size(easy) < size(moderate)


@pytest.mark.parametrize("level", ["technical", "exam"])
def test_difficult_and_advanced_answers_read_the_full_pack(level) -> None:
    full, same = packed(level)
    assert same is full


# ----------------------------------------------------------------- personal revision settings
def reviews(cards: int, gaps: list[int], forget: float, seed: int = 3):
    """Cards reviewed after the given gaps in days, forgotten with the given chance."""
    rng, rows = random.Random(seed), []
    for c in range(cards):
        at = datetime(2026, 1, 1, tzinfo=UTC) + timedelta(hours=rng.random() * 400)
        for gap in [0, *gaps]:
            at += timedelta(days=gap, minutes=5)
            rows.append({"card_id": f"c{c}", "rating": 1 if gap and rng.random() < forget else 3,
                         "reviewed_at": at.isoformat()})
    return rows


WEAK = [0.01, 0.1, 0.3, 1.0, *personal.DEFAULT_PARAMETERS[4:]]  # forgets much faster than the defaults expect


def test_too_few_reviews_are_said_honestly() -> None:
    out = personal.fit(reviews(50, [2, 4], 0.1), optimiser=lambda _: pytest.fail("must not fit"))
    assert out == {"status": "not_enough", "counted": 100, "needed": 640}
    same_day = [{"card_id": "c", "rating": 3, "reviewed_at": f"2026-01-01T{h:02}:00:00+00:00"} for h in range(20)]
    assert personal.fit(same_day)["counted"] == 0  # same-day repeats say nothing about forgetting


def test_settings_are_fitted_on_older_reviews_and_judged_on_the_newest() -> None:
    rows, seen = reviews(170, [3, 6, 12, 20], 0.5), {}

    def optimiser(train):
        seen["train"] = train
        return list(personal.DEFAULT_PARAMETERS)

    out = personal.fit(rows, optimiser=optimiser)
    everything = personal._ordered(rows)
    newest_trained = max(at for _, at, _ in seen["train"])
    held = [at for at in personal.spaced_times(everything) if at > newest_trained]
    assert out["counted"] == 680 and out["held_out"] == len(held) == 136 and len(seen["train"]) < len(everything)
    assert len(personal.spaced_times(seen["train"])) >= personal.TRAIN_MIN  # enough for the optimizer to learn from
    assert out["kept"] is False and out["parameters"] is None  # equal is not better: the defaults stay
    assert out["loss_default"] == out["loss_personal"] > 0


def test_personal_settings_are_kept_only_when_they_predict_better() -> None:
    rows = reviews(170, [3, 6, 12, 20], 0.5)  # this student forgets half: the defaults are far too hopeful
    better = personal.fit(rows, optimiser=lambda _: WEAK)
    assert better["kept"] and better["loss_personal"] < better["loss_default"] and better["parameters"] == WEAK
    worse = personal.fit(rows, optimiser=lambda _: [50.0, 60.0, 80.0, 99.0, *personal.DEFAULT_PARAMETERS[4:]])
    assert not worse["kept"] and worse["parameters"] is None and math.isfinite(worse["loss_personal"])


def test_the_schedule_uses_them_only_when_kept_and_switched_on() -> None:
    row = {"kept": True, "enabled": True, "parameters": WEAK}
    assert personal.in_use(row) == WEAK
    assert personal.in_use({**row, "enabled": False}) is None and personal.in_use({**row, "kept": False}) is None
    new = {"id": "c", "state": 1, "step": 0, "reps": 0, "lapses": 0, "due": "2026-12-14T00:00:00+00:00"}
    now = datetime(2026, 12, 14, tzinfo=UTC)
    assert srs.preview(new, now, srs.scheduler(0.9, WEAK))["easy"] < srs.preview(new, now, srs.scheduler(0.9))["easy"]
    assert srs.scheduler(0.9, [999.0] * 21).parameters == srs.scheduler(0.9).parameters  # not valid: the defaults


@pytest.fixture
def site():
    key, fake = SigningKey(), FakePostgrest()
    user, ctx = str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True, "title": "BE CSE"}}
    fake.keys["revision_personal"] = "user_id"
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=user)}"}, "ctx": ctx, "user": user}
    reset()


def test_the_revision_page_shows_where_the_personal_settings_stand(site) -> None:
    fake, h = site["fake"], site["h"]
    fake.rpcs = {"revision_spaced_reviews": lambda _: 41}
    body = api.get("/api/v1/revision/personal", headers=h).json()
    assert (body["status"], body["counted"], body["needed"], body["can_fit"]) == ("not_enough", 41, 640, False)
    early = api.post("/api/v1/revision/personal/fit", headers=h)
    assert early.status_code == 422 and early.json()["error"]["message"] == "Not enough reviews yet: 41 of 640."
    fake.rpcs = {"revision_spaced_reviews": lambda _: 700}
    assert api.get("/api/v1/revision/personal", headers=h).json()["status"] == "ready"
    assert api.post("/api/v1/revision/personal/fit", headers=h).json()["status"] == "working"
    assert [j["kind"] for j in fake.tables["processing_jobs"].values()] == ["fit_revision"]
    fake.tables["processing_jobs"].clear()
    fake.tables["revision_personal"] = {site["user"]: {
        "user_id": site["user"], "kept": True, "enabled": True, "parameters": list(personal.DEFAULT_PARAMETERS),
        "reviews": 690, "held_out": 138, "loss_default": 0.5, "loss_personal": 0.4,
        "fitted_at": "2026-12-14T00:00:00+00:00"}}
    body = api.get("/api/v1/revision/personal", headers=h).json()
    assert body["status"] == "kept" and body["in_use"] and not body["can_fit"] and "parameters" not in body["result"]
    assert api.patch("/api/v1/revision/personal", json={"enabled": False}, headers=h).json()["in_use"] is False


def test_the_fit_job_saves_the_result(monkeypatch) -> None:
    saved = {}

    class Scoped:
        async def select_all(self, table, params):
            return reviews(170, [3, 6, 12, 20], 0.5)

        async def insert(self, table, row, **kw):
            saved.update({"table": table, **row, **kw})

    class Progress:
        async def stage(self, *a, **k):
            pass

    monkeypatch.setattr(personal.fit, "__defaults__", (lambda _: WEAK,))
    out = run(handlers.fit_revision(Scoped(), None, {"target": {}}, Progress()))
    assert out["kept"] and saved["table"] == "revision_personal" and saved["on_conflict"] == "user_id"
    assert "enabled" not in saved and len(saved["parameters"]) == 21  # the student's on/off choice is not touched
