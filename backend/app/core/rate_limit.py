"""Rate limits shared by every server process (U5).

`take` asks Postgres (`take_rate_slot`: a sliding window, one atomic step per student and limit). When the database
cannot answer, the same limit is counted in this process instead, so a problem there never means "no limit".
A refused call says in plain words when to try again, with a `Retry-After` header.
"""

from __future__ import annotations

import asyncio
import logging
import math
import time
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any

from fastapi import status

from app.core.errors import AppError

logger = logging.getLogger("nexora.limits")
ASK_SECONDS = 3.0  # a slow database must not hold the student up
MAX_LOCAL = 20_000  # students remembered in this process while the database is away

_local: OrderedDict[tuple[str, str, int], list[float]] = OrderedDict()


@dataclass(frozen=True)
class Slot:
    allowed: bool
    remaining: int
    retry_after: int  # seconds; 0 when allowed
    shared: bool = True  # False: counted in this process only


def take_local(user_id: str, bucket: str, limit: int, window_s: int, now: float | None = None) -> Slot:
    """The same sliding window in this process (used only while the database cannot answer)."""
    now = time.monotonic() if now is None else now
    key = (user_id, bucket, window_s)
    recent = [t for t in _local.get(key, []) if now - t < window_s]
    allowed = len(recent) < limit
    if allowed:
        recent.append(now)
    _local[key] = recent
    _local.move_to_end(key)
    while len(_local) > MAX_LOCAL:
        _local.popitem(last=False)
    wait = 0 if allowed else max(1, math.ceil(recent[-limit] + window_s - now))
    return Slot(allowed, max(0, limit - len(recent)), wait, shared=False)


async def take(db: Any, user_id: str, bucket: str, limit: int, window_s: int) -> Slot:
    """Use one call of the student's allowance for `bucket` (at most `limit` calls in any `window_s` seconds)."""
    try:
        data = await asyncio.wait_for(db.rpc("take_rate_slot", {
            "p_bucket": bucket, "p_limit": limit, "p_window_s": window_s}), ASK_SECONDS)
        return Slot(bool(data["allowed"]), int(data.get("remaining") or 0), int(data.get("retry_after") or 0))
    except Exception as exc:  # noqa: BLE001 (database away, function missing, odd answer: never "no limit")
        logger.warning("rate limit %s counted in this process: %s", bucket, type(exc).__name__)
        return take_local(user_id, bucket, limit, window_s)


def wait_words(seconds: int) -> str:
    """'in 20 seconds', 'in 5 minutes', 'in 2 hours'."""
    if seconds < 90:
        return f"in {max(1, seconds)} second{'' if seconds == 1 else 's'}"
    if seconds < 5400:
        return f"in {math.ceil(seconds / 60)} minutes"
    return f"in {math.ceil(seconds / 3600)} hours"


def refused(code: str, message: str, seconds: int) -> AppError:
    return AppError(code, message, status.HTTP_429_TOO_MANY_REQUESTS, details={"retry_after": seconds},
                    headers={"Retry-After": str(seconds)})


async def enforce(db: Any, user_id: str, bucket: str, limit: int, window_s: int = 60, *,
                  code: str = "TOO_FAST", message: str = "That was many requests in a short time.") -> Slot:
    slot = await take(db, user_id, bucket, limit, window_s)
    if not slot.allowed:
        raise refused(code, f"{message} Try again {wait_words(slot.retry_after)}.", slot.retry_after)
    return slot


def reset() -> None:
    """Forget the in-process counts (tests)."""
    _local.clear()
