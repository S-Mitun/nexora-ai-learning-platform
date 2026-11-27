"""13R-K speed + reliability: articles are saved at once; AI-judged citations follow, or wait for Groq."""

from __future__ import annotations

import asyncio
import uuid

from app.knowledge import service
from tests.authkit import FakePostgrest
from tests.test_jobs import BASE, fake_client, scoped

SOURCES = {"M1": "Breadth-first search explores the graph level by level using a FIFO queue."}


def run(coro):
    return asyncio.run(coro)


def written() -> dict:
    return {"summary": "BFS visits nodes one layer at a time [M1 «explores the graph level by level»].",
            "sections": [], "parts": [], "key_terms": [], "worked_example": None, "missing_subtopics": []}


def env():
    fake, user, topic = FakePostgrest(), str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["topic_articles"] = {"a1": {
        "id": "a1", "user_id": user, "topic_id": topic, "language": "en-IN", "level": "moderate", "status": "ready",
        "content": {"summary": "BFS visits nodes one layer at a time."}, "models": {"checking": True},
        "inputs_hash": "h", "pending": {"written": written(), "sources": SOURCES, "known": {}}}}
    return fake, scoped(fake, user), topic


def test_waiting_citations_are_judged_after_the_article_is_shown() -> None:
    fake, db, topic = env()
    asked = []

    async def judge(items):
        asked.extend(items)
        return {"1": True}

    stats = run(service.finish_checks(db, uuid.UUID(topic), "moderate", judge=judge))
    row = fake.tables["topic_articles"]["a1"]
    assert row["content"]["summary"].endswith("[M1].") and row["pending"] is None
    assert row["models"]["checking"] is False and stats["pending"] == 0 and len(asked) == 1


def test_when_groq_is_busy_citations_keep_waiting_and_are_never_judged_twice() -> None:
    fake, db, topic = env()

    async def busy(items):
        raise RuntimeError("HTTP 429 rate limit")

    stats = run(service.finish_checks(db, uuid.UUID(topic), "moderate", judge=busy))
    row = fake.tables["topic_articles"]["a1"]
    assert stats["pending"] == 1 and row["pending"] is not None and row["models"]["checking"] is True
    assert "[M1]" not in row["content"]["summary"]  # never shown before it is confirmed

    calls = []

    async def free(items):
        calls.append(len(items))
        return {"1": True}

    run(service.finish_checks(db, uuid.UUID(topic), "moderate", judge=free))
    assert fake.tables["topic_articles"]["a1"]["content"]["summary"].endswith("[M1].") and calls == [1]
    run(service.finish_checks(db, uuid.UUID(topic), "moderate", judge=free))  # nothing waits any more
    assert calls == [1]


def test_the_worker_finishes_waiting_citations_in_the_background(monkeypatch) -> None:
    from app.knowledge import claims
    from app.worker.runner import Worker

    fake, _, topic = env()

    async def judge(items):
        return {"1": True}

    monkeypatch.setattr(claims, "groq_judge", lambda groq: judge)
    w = Worker(BASE, "sb_secret_x", client=fake_client(fake))
    assert run(w.check_citations()) == 1
    assert fake.tables["topic_articles"]["a1"]["pending"] is None
