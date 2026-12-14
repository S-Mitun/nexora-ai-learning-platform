"""What the AI services were used for (U5): one place where every provider call is recorded.

Each provider wraps its request in `with usage.call("groq", model) as used:` and, when the provider reports tokens,
sets `used.tokens(input, output)`. Outside a request or a job nothing is recorded (start-up warm-up, scripts).

* A `Meter` belongs to one API request or one background job and to the student it works for. Equal calls (same
  provider, model, purpose and outcome) are added up, so a request with 12 safety checks is one row with `calls` 12.
* Rows are saved in one insert after the answer has been sent (`UsageMiddleware`) or when the job ends.
* Recording never blocks or fails the student's request: every problem here is logged and dropped.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

from app.providers.base import ProviderError

logger = logging.getLogger("nexora.usage")

# First match wins; what the student was doing, in the words of the daily budget.
PURPOSES = (
    ("/assistant", "assistant"), ("/notes", "notes"), ("/practice", "practice"), ("/revision", "cards"),
    ("/ai", "language"), ("/search", "search"), ("/academics", "syllabus"), ("/curriculum", "syllabus"),
    ("/subjects", "syllabus"), ("/materials", "files"), ("/documents", "files"), ("/labs", "labs"),
    ("/pathways", "pathways"),
)
SAVE_SECONDS = 8.0


def purpose_of(path: str) -> str:
    """'/api/v1/notes/generate' → 'notes'; a topic's article → 'articles'; anything new → 'other'."""
    path = path.removeprefix("/api/v1")
    if path.startswith("/syllabus/"):
        return "articles" if path.endswith("/article") else "syllabus"
    return next((name for prefix, name in PURPOSES if path == prefix or path.startswith(prefix + "/")), "other")


class Call:
    """One provider request while it runs."""

    def __init__(self) -> None:
        self.input: int | None = None
        self.output: int | None = None

    def tokens(self, given: Any, written: Any) -> None:
        """Tokens as the provider reported them; anything else is ignored."""
        with contextlib.suppress(TypeError, ValueError):
            self.input = None if given is None else max(0, int(given))
        with contextlib.suppress(TypeError, ValueError):
            self.output = None if written is None else max(0, int(written))


class Meter:
    """The AI use of one request or job."""

    def __init__(self, purpose: str, db: Any = None) -> None:
        self.purpose, self.db = purpose, db
        self.batch_id = str(uuid.uuid4())
        self.rows: dict[tuple[str, str, str, str], dict[str, Any]] = {}

    def add(self, provider: str, model: str, outcome: str, given: int | None, written: int | None) -> None:
        row = self.rows.setdefault((provider, model, self.purpose, outcome), {
            "batch_id": self.batch_id, "provider": provider[:40], "model": model[:120], "purpose": self.purpose,
            "outcome": outcome, "calls": 0, "input_tokens": None, "output_tokens": None})
        row["calls"] += 1
        for column, value in (("input_tokens", given), ("output_tokens", written)):
            if value is not None:
                row[column] = (row[column] or 0) + value

    async def save(self) -> int:
        """Write what was used; returns the number of rows. Never raises."""
        rows, self.rows = list(self.rows.values()), {}
        if not rows or self.db is None:
            return 0
        try:
            await asyncio.wait_for(self.db.insert("provider_usage", rows), SAVE_SECONDS)
        except Exception as exc:  # noqa: BLE001 (the student has the answer; only the count is missing)
            logger.warning("AI use not recorded (%d rows): %s", len(rows), type(exc).__name__)
            return 0
        return len(rows)


_meter: ContextVar[Meter | None] = ContextVar("nexora_usage", default=None)


def current() -> Meter | None:
    return _meter.get()


def attach(db: Any, purpose: str | None = None) -> None:
    """The student's database client (RLS: the rows are saved as that student) and, if given, the purpose."""
    meter = _meter.get()
    if meter is not None:
        meter.db = db
        if purpose:
            meter.purpose = purpose


def outcome_of(exc: BaseException) -> str:
    if isinstance(exc, ProviderError):
        if exc.timed_out or "timeout" in str(exc).lower():
            return "timeout"
        return "limited" if "HTTP 429" in str(exc) else "error"
    return "timeout" if isinstance(exc, TimeoutError) else "error"


@contextmanager
def call(provider: str, model: str | None) -> Iterator[Call]:
    """Around one provider request."""
    used = Call()
    try:
        yield used
    except (GeneratorExit, asyncio.CancelledError):  # the student pressed Stop, or nobody waits for it any more
        record(provider, model, "stopped", used)
        raise
    except BaseException as exc:
        record(provider, model, outcome_of(exc), used)
        raise
    else:
        record(provider, model, "ok", used)


def record(provider: str, model: str | None, outcome: str, used: Call) -> None:
    meter = _meter.get()
    if meter is not None:
        meter.add(provider, model or "", outcome, used.input, used.output)


@contextlib.asynccontextmanager
async def measure(purpose: str, db: Any) -> Any:
    """For background jobs: everything inside is recorded for the job's student."""
    meter = Meter(purpose, db)
    token = _meter.set(meter)
    try:
        yield meter
    finally:
        _meter.reset(token)
        await meter.save()


class UsageMiddleware:
    """One meter per API request, saved after the response (and its background work) is finished."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope["type"] != "http" or not scope.get("path", "").startswith("/api/"):
            await self.app(scope, receive, send)
            return
        meter = Meter(purpose_of(scope["path"]))
        token = _meter.set(meter)
        try:
            await self.app(scope, receive, send)
        finally:
            _meter.reset(token)
            with contextlib.suppress(asyncio.CancelledError):  # a closed browser tab must not lose the count
                await asyncio.shield(meter.save())
