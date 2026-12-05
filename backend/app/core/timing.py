"""Request timing (14R review): how long every API request takes and how many database round trips it makes.

Each request is logged as `GET /api/v1/subjects 200 412 ms · db 3 calls 380 ms` and answered with a `Server-Timing`
header (visible in the browser's network panel), so slow screens are found by measurement, not by guessing.
A pure ASGI middleware: streamed answers (Server-Sent Events) pass through untouched.
"""

from __future__ import annotations

import logging
import time
from contextvars import ContextVar
from typing import Any

logger = logging.getLogger("nexora.timing")
SLOW_MS = 400  # requests slower than this are logged as warnings

_stats: ContextVar[dict[str, float] | None] = ContextVar("nexora_request_stats", default=None)


def record_db(seconds: float) -> None:
    """Called by the database client after every round trip."""
    stats = _stats.get()
    if stats is not None:
        stats["db_calls"] += 1
        stats["db_seconds"] += seconds


class TimingMiddleware:
    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope["type"] != "http" or not scope.get("path", "").startswith("/api/"):
            await self.app(scope, receive, send)
            return
        stats = {"db_calls": 0.0, "db_seconds": 0.0}
        token = _stats.set(stats)
        start = time.perf_counter()
        status = {"code": 0}

        async def timed_send(message: dict[str, Any]) -> None:
            if message["type"] == "http.response.start":
                status["code"] = message["status"]
                elapsed = (time.perf_counter() - start) * 1000
                headers = list(message.get("headers") or [])
                headers.append((b"server-timing", (
                    f"app;dur={elapsed:.0f}, db;desc=\"{int(stats['db_calls'])} calls\";"
                    f"dur={stats['db_seconds'] * 1000:.0f}").encode()))
                message = {**message, "headers": headers}
            await send(message)

        try:
            await self.app(scope, receive, timed_send)
        finally:
            _stats.reset(token)
            ms = (time.perf_counter() - start) * 1000
            line = "%s %s %s %.0f ms · db %d calls %.0f ms"
            args = (scope.get("method"), scope.get("path"), status["code"], ms, int(stats["db_calls"]),
                    stats["db_seconds"] * 1000)
            (logger.warning if ms >= SLOW_MS else logger.info)(line, *args)
