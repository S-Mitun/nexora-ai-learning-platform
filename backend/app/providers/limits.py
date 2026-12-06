"""Remember a free model whose allowance is used up, so it is skipped at once until it is free again.

Groq's free tier has a daily allowance per model (200k tokens). Once it is used up every call answers 429 "try again
in 5m55s" — and a student's question then pays one wasted round trip per model, per step, before the free Gemini
fallback answers (found 2026-12-06 in the in-app test). Only long waits are remembered: a per-minute limit (a few
seconds) is still waited for and retried by the callers that do so.
"""

from __future__ import annotations

import re
import time

from app.providers.base import ProviderError

WAIT_RE = re.compile(r"try again in (?:(\d+)h)?(?:(\d+)m)?([\d.]+)(ms|s)\b", re.IGNORECASE)
LONG_WAIT = 60.0  # seconds; shorter waits are per-minute limits

_until: dict[str, float] = {}  # model → monotonic time when it is free again


def wait_seconds(message: str | None) -> float | None:
    """The wait a 429 message asks for ("Please try again in 1h2m3.5s"), or None when it names none."""
    hint = WAIT_RE.search(message or "")
    if not hint:
        return None
    hours, minutes, value, unit = hint.groups()
    return int(hours or 0) * 3600 + int(minutes or 0) * 60 + float(value) / (1000 if unit.lower() == "ms" else 1)


def note(model: str | None, message: str | None) -> float | None:
    """After a 429: remember the model as used up when the wait is long. Returns the wait (or None)."""
    wait = wait_seconds(message)
    if model and wait is not None and wait > LONG_WAIT:
        _until[model] = time.monotonic() + wait
    return wait


def check(provider: str, model: str | None) -> None:
    """Raise a retryable error at once (no request) while the model's allowance is used up."""
    remaining = _until.get(model or "", 0.0) - time.monotonic()
    if remaining <= 0:
        _until.pop(model or "", None)
        return
    error = ProviderError(provider, f"{model}: free allowance used up; free again in {remaining / 60:.0f} min",
                          retryable=True)
    error.retry_after = remaining
    raise error


def reset() -> None:
    _until.clear()
