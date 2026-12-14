"""Route guards for costly work: the shared rate limit and the student's daily AI budget (U5).

    @router.post("/generate", dependencies=[ai_route("notes")])

`ai_route` also tells the usage record what the AI was used for.
"""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import Depends

from app.api.deps import CurrentUser, UserDB
from app.core import rate_limit
from app.core.config import get_settings
from app.providers import usage
from app.services import ai_budget


async def guard(user: Any, db: Any, purpose: str, *, per_minute: int | None = None, budget: bool = True) -> None:
    """Both checks at the same time (one round trip instead of two)."""
    usage.attach(db, purpose)
    limit = per_minute or get_settings().AI_RATE_LIMIT_PER_MINUTE
    checks = [rate_limit.enforce(db, str(user.id), f"{purpose}.minute", limit)]
    if budget:
        checks.append(ai_budget.check(db))
    await asyncio.gather(*checks)


def ai_route(purpose: str, *, per_minute: int | None = None, budget: bool = True) -> Any:
    async def dependency(user: CurrentUser, db: UserDB) -> None:
        await guard(user, db, purpose, per_minute=per_minute, budget=budget)

    return Depends(dependency)


def limited(bucket: str, per_minute: int) -> Any:
    """The rate limit alone, for heavy work without an AI budget (uploads, reading files)."""
    async def dependency(user: CurrentUser, db: UserDB) -> None:
        await rate_limit.enforce(db, str(user.id), f"{bucket}.minute", per_minute)

    return Depends(dependency)
