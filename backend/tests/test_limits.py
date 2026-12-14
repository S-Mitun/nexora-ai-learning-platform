"""U5: provider usage, the daily AI budget, shared rate limits, articles at night, answers per hour."""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import UTC, datetime

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api import limits as guards
from app.core import rate_limit
from app.core.config import get_settings
from app.core.errors import AppError
from app.main import app
from app.providers import usage
from app.providers.base import ChatMessage, ProviderError
from app.providers.gemini import GeminiChat, GeminiText
from app.providers.groq_services import GroqServices
from app.providers.llm import FallbackLLM, GroqLLM, OllamaLLM
from app.providers.registry import _with_gemini
from app.providers.sarvam import SarvamClient
from app.services import ai_budget
from app.worker import handlers, queue, runner
from scripts.measure_answers import summarise
from tests.authkit import FakePostgrest, SigningKey, install, mint

api = TestClient(app)
ASK = [ChatMessage("user", "What is a stack?")]


def run(coro):
    return asyncio.run(coro)


class Db:
    """A database client that keeps inserted rows and answers functions from a dict."""

    def __init__(self, **functions) -> None:
        self.functions, self.rows, self.fail = functions, [], False

    async def insert(self, table, rows, **_):
        if self.fail:
            raise AppError("DATABASE_UNAVAILABLE", "away", 503)
        self.rows += [(table, dict(r)) for r in ([rows] if isinstance(rows, dict) else rows)]
        return [r for _, r in self.rows]

    async def rpc(self, name, args=None):
        answer = self.functions.get(name)
        if answer is None:
            raise AppError("DATABASE_ERROR", "no function", 502)
        return answer(args) if callable(answer) else answer


# ----------------------------------------------------------------- what is recorded
def groq(answer, status=200, **kw):
    return GroqLLM("k", model="openai/gpt-oss-120b", fast_model="openai/gpt-oss-20b",
                   transport=httpx.MockTransport(lambda _: httpx.Response(status, **answer)), **kw)


GOOD = {"json": {"choices": [{"message": {"content": "hi"}}], "usage": {"prompt_tokens": 10, "completion_tokens": 4}}}


def test_calls_are_recorded_with_tokens_and_added_up_per_request() -> None:
    db = Db()

    async def work():
        async with usage.measure("notes", db) as meter:
            llm = groq(GOOD)
            await llm.complete(ASK)
            await llm.complete(ASK)
            with pytest.raises(ProviderError):
                await groq({"json": {"error": {"message": "Rate limit. Please try again in 5s"}}}, 429).complete(ASK)
            return meter.batch_id

    batch = run(work())
    rows = [r for table, r in db.rows if table == "provider_usage"]
    assert [(r["provider"], r["model"], r["purpose"], r["outcome"], r["calls"], r["input_tokens"], r["output_tokens"])
            for r in rows] == [("groq", "openai/gpt-oss-120b", "notes", "ok", 2, 20, 8),
                               ("groq", "openai/gpt-oss-120b", "notes", "limited", 1, None, None)]
    assert {r["batch_id"] for r in rows} == {batch}


def test_a_streamed_answer_reports_its_tokens_and_a_stopped_one_is_counted() -> None:
    lines = [{"choices": [{"delta": {"content": "A stack"}}]}, {"choices": [{"delta": {"content": " is LIFO."}}]},
             {"choices": [], "x_groq": {"usage": {"prompt_tokens": 100, "completion_tokens": 9}}}]
    body = "".join(f"data: {json.dumps(x)}\n\n" for x in lines) + "data: [DONE]\n\n"
    db = Db()

    async def work():
        async with usage.measure("assistant", db):
            assert "".join([p async for p in groq({"text": body}).stream(ASK)]) == "A stack is LIFO."
            stream = groq({"text": body}).stream(ASK)
            assert await anext(stream) == "A stack"
            await stream.aclose()  # the student pressed Stop

    run(work())
    assert [(r["outcome"], r["input_tokens"], r["output_tokens"]) for _, r in db.rows] == [("ok", 100, 9),
                                                                                           ("stopped", None, None)]


def test_gemini_ollama_sarvam_and_safety_checks_are_recorded_too() -> None:
    db = Db()
    gemini = GeminiText("k", model="gemini-x", fallback_models=(), transport=httpx.MockTransport(
        lambda _: httpx.Response(200, json={
            "candidates": [{"content": {"parts": [{"text": "ok"}]}}],
            "usageMetadata": {"promptTokenCount": 7, "candidatesTokenCount": 2, "thoughtsTokenCount": 5}})))
    ollama = OllamaLLM(base_url="http://o", model="llama", transport=httpx.MockTransport(lambda _: httpx.Response(
        200, json={"message": {"content": "ok"}, "prompt_eval_count": 3, "eval_count": 1})))
    sarvam = SarvamClient("k", transport=httpx.MockTransport(
        lambda _: httpx.Response(200, json={"translated_text": "x"})))
    guard = GroqServices("k", transport=httpx.MockTransport(lambda _: httpx.Response(200, json={
        "choices": [{"message": {"content": "0.01"}}], "usage": {"prompt_tokens": 12, "completion_tokens": 1}})))

    async def work():
        async with usage.measure("assistant", db):
            await gemini.generate("hi")
            await ollama.complete(ASK)
            await sarvam.translate("hi", source="en-IN", target="ta-IN")
            await guard.injection_score("text")

    run(work())
    got = {r["provider"] + ":" + r["model"]: (r["input_tokens"], r["output_tokens"]) for _, r in db.rows}
    assert got == {"gemini:gemini-x": (7, 7), "ollama:llama": (3, 1), "sarvam:sarvam-translate:v1": (None, None),
                   "groq:meta-llama/llama-prompt-guard-2-86m": (12, 1)}  # Sarvam reports no tokens: kept as unknown


def test_recording_never_fails_the_request_and_nothing_is_recorded_outside_one() -> None:
    db = Db()
    db.fail = True

    async def work():
        async with usage.measure("notes", db):
            return (await groq(GOOD).complete(ASK)).text

    assert run(work()) == "hi"
    assert run(groq(GOOD).complete(ASK)).text == "hi" and usage.current() is None


@pytest.mark.parametrize(("path", "purpose"), [
    ("/api/v1/assistant/chats/x/ask", "assistant"), ("/api/v1/notes/generate", "notes"),
    ("/api/v1/practice/sets", "practice"), ("/api/v1/revision/cards/generate", "cards"),
    ("/api/v1/syllabus/topics/t/article", "articles"), ("/api/v1/syllabus/topics/t/find-pages", "syllabus"),
    ("/api/v1/ai/speak", "language"), ("/api/v1/aid", "other"), ("/api/v1/labs/plot", "labs")])
def test_the_purpose_comes_from_what_the_student_was_doing(path, purpose) -> None:
    assert usage.purpose_of(path) == purpose


# ----------------------------------------------------------------- shared rate limits
def test_the_database_decides_and_the_wait_is_said_in_plain_words() -> None:
    seen = []
    db = Db(take_rate_slot=lambda a: seen.append(a) or {"allowed": False, "remaining": 0, "retry_after": 240})
    with pytest.raises(AppError) as refused:
        run(rate_limit.enforce(db, "u1", "notes.minute", 20))
    assert seen == [{"p_bucket": "notes.minute", "p_limit": 20, "p_window_s": 60}]
    assert refused.value.status_code == 429 and refused.value.headers == {"Retry-After": "240"}
    assert refused.value.message == "That was many requests in a short time. Try again in 4 minutes."


def test_without_the_database_the_same_limit_is_counted_here() -> None:
    db = Db()  # every function fails

    async def work():
        return [await rate_limit.take(db, "u1", "notes.minute", 3, 60) for _ in range(5)]

    slots = run(work())
    assert [s.allowed for s in slots] == [True, True, True, False, False]
    assert not slots[0].shared and 1 <= slots[3].retry_after <= 60
    assert run(rate_limit.take(db, "u2", "notes.minute", 3, 60)).allowed  # another student is not affected


def test_a_slow_database_falls_back_instead_of_holding_the_student_up(monkeypatch) -> None:
    monkeypatch.setattr(rate_limit, "ASK_SECONDS", 0.01)

    class Slow(Db):
        async def rpc(self, name, args=None):
            await asyncio.sleep(1)

    assert run(rate_limit.take(Slow(), "u1", "x", 1, 60)) == rate_limit.Slot(True, 0, 0, shared=False)


def test_the_window_slides() -> None:
    take = [rate_limit.take_local("u", "b", 2, 60, now=t).allowed for t in (0, 30, 59, 61, 62, 91)]
    assert take == [True, True, False, True, False, True]
    assert rate_limit.take_local("u", "b", 2, 60, now=92).retry_after == 29  # the call at 61 leaves at 121


@pytest.mark.parametrize(("seconds", "words"), [(1, "in 1 second"), (45, "in 45 seconds"), (240, "in 4 minutes"),
                                                (7300, "in 3 hours")])
def test_waits_are_short_words(seconds, words) -> None:
    assert rate_limit.wait_words(seconds) == words


# ----------------------------------------------------------------- daily budget
def test_the_budget_is_counted_over_everything_and_says_when_it_starts_again() -> None:
    limit = get_settings().AI_DAILY_TOKENS
    run(ai_budget.check(Db(ai_usage_since={"tokens": limit - 1})))
    with pytest.raises(AppError) as used:
        run(ai_budget.check(Db(ai_usage_since={"tokens": limit})))
    assert used.value.code == "AI_BUDGET_USED" and used.value.status_code == 429
    assert "resets at midnight" in used.value.message and 1 <= int(used.value.headers["Retry-After"]) <= 86400
    with pytest.raises(AppError):
        run(ai_budget.check(Db(ai_usage_since={"tokens": limit * 0.5}), share=0.4))  # night articles stop earlier
    run(ai_budget.check(Db()))  # today's use cannot be read: the activity limits still hold, nobody is stopped


def test_the_old_daily_limits_are_unchanged() -> None:
    assert ai_budget.DAILY == {"assistant": 150, "notes": 30, "practice": 30, "cards": 300}
    at = datetime(2026, 12, 14, 17, 30, tzinfo=UTC)  # 23:00 in India
    assert ai_budget.resets_at(at) == datetime(2026, 12, 14, 18, 30, tzinfo=UTC) and ai_budget.seconds_left(at) == 3600


def test_background_jobs_add_up_their_own_rows() -> None:
    class Scoped(Db):
        async def rpc(self, name, args=None):
            raise PermissionError("jobs have no signed-in student")

        async def select_all(self, table, params, **_):
            assert table == "provider_usage"
            return [{"purpose": "articles", "calls": 2, "input_tokens": 5, "output_tokens": None},
                    {"purpose": "notes", "calls": 1, "input_tokens": 1, "output_tokens": 1}]

    assert run(ai_budget.usage_today(Scoped())) == {
        "tokens": 7, "calls": 3,
        "by_purpose": {"articles": {"calls": 2, "tokens": 5}, "notes": {"calls": 1, "tokens": 2}}}


@pytest.fixture
def site():
    key, fake = SigningKey(), FakePostgrest()
    user, ctx = str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True, "title": "BE CSE"}}
    fake.keys["night_articles"] = "user_id"
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=user)}"}, "ctx": ctx, "user": user}
    reset()


COSTLY = [("/api/v1/notes/generate", {"topic_id": str(uuid.uuid4())}), ("/api/v1/revision/cards/generate", {}),
          ("/api/v1/ai/translate", {"text": "hi", "target": "ta-IN"}), ("/api/v1/ai/speak", {"text": "hi"}),
          (f"/api/v1/syllabus/topics/{uuid.uuid4()}/article", {}),
          ("/api/v1/academics/catalog/lookup", {"curriculum": "CBSE"}),
          (f"/api/v1/practice/sets/{uuid.uuid4()}/regrade", {})]


@pytest.mark.parametrize(("path", "body"), COSTLY)
def test_every_costly_route_stops_when_the_budget_is_used_up(site, path, body) -> None:
    site["fake"].rpcs = {"ai_usage_since": lambda _: {"tokens": get_settings().AI_DAILY_TOKENS},
                         "take_rate_slot": lambda _: {"allowed": True, "remaining": 5, "retry_after": 0}}
    r = api.post(path, json=body, headers=site["h"])
    assert r.status_code == 429, r.text
    assert r.json()["error"]["code"] == "AI_BUDGET_USED" and int(r.headers["Retry-After"]) > 0


@pytest.mark.parametrize(("path", "body"), COSTLY)
def test_every_costly_route_has_a_shared_rate_limit(site, path, body) -> None:
    site["fake"].rpcs = {"ai_usage_since": lambda _: {"tokens": 0},
                         "take_rate_slot": lambda _: {"allowed": False, "remaining": 0, "retry_after": 30}}
    r = api.post(path, json=body, headers=site["h"])
    assert r.status_code == 429 and r.headers["Retry-After"] == "30"
    assert "in 30 seconds" in r.json()["error"]["message"] and r.json()["error"]["details"] == {"retry_after": 30}


def test_the_assistant_is_limited_too(site) -> None:
    chat = api.post("/api/v1/assistant/chats", json={}, headers=site["h"]).json()["chat"]["id"]
    site["fake"].rpcs = {"ai_usage_since": lambda _: {"tokens": get_settings().AI_DAILY_TOKENS},
                         "take_rate_slot": lambda _: {"allowed": True}}
    r = api.post(f"/api/v1/assistant/chats/{chat}/ask", json={"question": "What is AI?"}, headers=site["h"])
    assert r.status_code == 429 and r.json()["error"]["code"] == "AI_BUDGET_USED"


def test_the_student_sees_todays_use_of_every_limit(site) -> None:
    site["fake"].tables["chat_messages"] = {
        str(i): {"id": str(i), "role": "user", "created_at": datetime.now(UTC).isoformat()} for i in range(3)}
    site["fake"].rpcs = {"ai_usage_since": lambda _: {"tokens": 250_000, "calls": 40,
                                                      "by_purpose": {"notes": {"calls": 40, "tokens": 250_000}}}}
    body = api.get("/api/v1/ai/usage", headers=site["h"]).json()
    assert body["activities"][0] == {"key": "assistant", "used": 3, "limit": 150}
    assert body["budget"]["share"] == 0.25 and body["budget"]["by_purpose"]["notes"]["calls"] == 40
    site["fake"].rpcs = {}
    assert api.get("/api/v1/ai/usage", headers=site["h"]).json()["budget"]["share"] is None  # unknown is said, not 0


def test_a_requests_ai_calls_are_saved_for_the_student(site, monkeypatch) -> None:
    import app.api.v1.ai as endpoint

    client = SarvamClient("k", transport=httpx.MockTransport(
        lambda _: httpx.Response(200, json={"translated_text": "வணக்கம்"})))
    monkeypatch.setattr(endpoint, "get_sarvam", lambda: client)
    r = api.post("/api/v1/ai/translate", json={"text": "hello", "source": "en-IN", "target": "ta-IN"},
                 headers=site["h"])
    assert r.status_code == 200
    row = next(iter(site["fake"].tables["provider_usage"].values()))
    assert (row["provider"], row["purpose"], row["outcome"], row["calls"]) == ("sarvam", "language", "ok", 1)


def test_the_shared_guard_asks_both_questions_at_once() -> None:
    asked = []
    db = Db(take_rate_slot=lambda a: asked.append(a["p_bucket"]) or {"allowed": True},
            ai_usage_since=lambda a: asked.append("budget") or {"tokens": 0})

    class User:
        id = "u1"

    run(guards.guard(User(), db, "notes"))
    assert sorted(asked) == ["budget", "notes.minute"]


# ----------------------------------------------------------------- fallbacks when Groq is limited
def chain(gemini_status: int = 200, groq_calls: list | None = None):
    def groq_handler(request):
        if groq_calls is not None:
            groq_calls.append(1)
        return httpx.Response(429, json={"error": {"message": "Rate limit reached. Please try again in 12m3s"}})

    def gemini_handler(request):
        if gemini_status != 200:
            return httpx.Response(gemini_status, json={"error": {"message": "busy"}})
        chunk = {"candidates": [{"content": {"parts": [{"text": "from gemini"}]}}]}
        if "stream" in str(request.url):
            return httpx.Response(200, text=f"data: {json.dumps(chunk)}\n\n")
        return httpx.Response(200, json=chunk)

    def ollama_handler(request):
        return httpx.Response(200, text=json.dumps({"message": {"content": "from ollama"}, "done": True}) + "\n")

    base = FallbackLLM([
        GroqLLM("k", model="m1", fast_model="m2", transport=httpx.MockTransport(groq_handler)),
        GroqLLM("k", model="m3", fast_model="m3", transport=httpx.MockTransport(groq_handler)),
        OllamaLLM(base_url="http://o", model="llama", transport=httpx.MockTransport(ollama_handler))])
    return _with_gemini(base, GeminiText("k", model="g1", fallback_models=("g2",),
                                         transport=httpx.MockTransport(gemini_handler)))


async def streamed(llm) -> str:
    return "".join([p async for p in llm.stream(ASK)])


def test_gemini_answers_when_groq_is_limited() -> None:
    calls: list[int] = []
    llm = chain(groq_calls=calls)
    assert [p.name for p in llm.providers] == ["groq", "groq", "gemini", "ollama"]
    result = run(llm.complete(ASK))
    assert (result.text, result.provider) == ("from gemini", "gemini") and len(calls) == 2
    assert run(streamed(llm)) == "from gemini" and len(calls) == 2  # used-up models are skipped at once next time
    assert isinstance(llm.providers[2], GeminiChat)


@pytest.mark.parametrize("status", [429, 503])
def test_ollama_answers_when_gemini_is_busy_too(status) -> None:
    llm = chain(gemini_status=status)
    assert run(llm.complete(ASK)).provider == "ollama" and run(streamed(llm)) == "from ollama"


def test_when_nothing_is_free_the_error_stays_retryable() -> None:
    down = OllamaLLM(base_url="http://o", model="l", transport=httpx.MockTransport(
        lambda _: httpx.Response(503, text="no")))
    llm = FallbackLLM([*chain(gemini_status=429).providers[:3], down])
    with pytest.raises(ProviderError) as failed:
        run(llm.complete(ASK))
    assert failed.value.retryable


# ----------------------------------------------------------------- articles at night
def test_night_articles_are_off_until_the_student_asks(site) -> None:
    h = site["h"]
    assert api.get("/api/v1/syllabus/night-articles", headers=h).json() == {
        "enabled": False, "level": "moderate", "language": "en-IN", "per_night": 4}
    body = {"enabled": True, "level": "easy", "language": "ta-IN", "per_night": 2}
    assert api.put("/api/v1/syllabus/night-articles", json=body, headers=h).json() == body
    assert api.put("/api/v1/syllabus/night-articles", json={**body, "per_night": 50}, headers=h).status_code == 422


def test_background_articles_wait_for_tomorrow_without_losing_a_try(monkeypatch) -> None:
    import app.repositories.knowledge as knowledge_repo

    async def today(db):
        return {"tokens": int(get_settings().AI_DAILY_TOKENS * 0.5)}

    async def none(*a):
        return None

    monkeypatch.setattr(ai_budget, "usage_today", today)
    monkeypatch.setattr(knowledge_repo, "get_article", none)
    job = {"id": "j1", "attempts": 1, "target": {"topic_id": str(uuid.uuid4()), "level": "easy", "night": True}}
    with pytest.raises(handlers.BudgetWait) as wait:  # half the day's budget is used: the night stops at 40 %
        run(handlers.build_article(Db(), None, job, None))
    assert 600 < wait.value.seconds <= 87_000
    updates = []

    class Service:
        async def update(self, table, values, where):
            updates.append(values)

    run(queue.postpone(Service(), job, wait.value.seconds, str(wait.value)))
    assert updates[0]["status"] == "queued" and updates[0]["attempts"] == 0 and "tomorrow" in updates[0]["error"]
    assert runner.PURPOSES["build_article"] == "articles"


# ----------------------------------------------------------------- answers per hour
def test_answers_per_hour_come_from_the_recorded_use() -> None:
    def row(batch, model, out, outcome="ok", hour=10, purpose="assistant", provider="groq"):
        return {"batch_id": batch, "provider": provider, "model": model, "purpose": purpose, "calls": 1,
                "input_tokens": 10, "output_tokens": out, "outcome": outcome,
                "created_at": f"2026-12-14T{hour}:05:00+00:00"}

    out = summarise([row("a", "gpt-oss-120b", 400), row("a", "gpt-oss-20b", 60), row("a", "llama-prompt-guard", 5),
                     row("b", "gpt-oss-120b", None, "limited", 11), row("b", "flash", 300, hour=11, provider="gemini"),
                     row("c", "gpt-oss-120b", 500, hour=11), row("d", "llama-prompt-guard", 5, hour=11),
                     row("e", "flash", 900, purpose="notes")], hours=24)
    assert out["answers"] == 3 and out["active_hours"] == 2 and out["answers_per_active_hour"] == 1.5
    assert out["busiest_hour"] == {"hour_utc": "2026-12-14T11", "answers": 2}
    assert out["written_by"] == {"groq gpt-oss-120b": 2, "gemini flash": 1}
    assert out["limit_reached"] == {"groq gpt-oss-120b": 1}
    assert summarise([], 24)["answers"] == 0 and summarise([], 24)["busiest_hour"] is None
