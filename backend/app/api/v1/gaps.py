"""Gap Map: every topic of a subject with the one reason it is weak, the facts behind it and one next step."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, status

from app.api.deps import CurrentUser, UserDB
from app.core.errors import AppError
from app.gaps import service
from app.repositories import academics as academics_repo

router = APIRouter(prefix="/gaps")


@router.get("", summary="The weak topics of a subject, each with its reason. Counted facts only, no AI")
async def gap_map(_: CurrentUser, db: UserDB, subject_id: UUID) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Choose your class or course first.", status.HTTP_409_CONFLICT)
    found = await service.gap_map(db, ctx["id"], str(subject_id), datetime.now(UTC))
    if found is None:
        raise AppError("NOT_FOUND", "Subject not found in your current course.", status.HTTP_404_NOT_FOUND)
    return found
