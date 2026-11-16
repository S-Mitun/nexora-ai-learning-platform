"""Authenticated identity and profile endpoints."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, UserDB
from app.core.errors import AppError
from app.repositories import profiles

router = APIRouter(prefix="/users")

Language = Literal["en", "ta", "te"]


class Identity(BaseModel):
    id: UUID
    email: str | None
    provider: str | None
    providers: list[str]
    aal: str | None


class Profile(BaseModel):
    id: UUID
    email: str | None
    full_name: str | None
    avatar_url: str | None
    ui_language: Language
    ai_language: Language
    onboarding_completed: bool
    active_context_id: UUID | None
    created_at: datetime
    updated_at: datetime


class MeResponse(BaseModel):
    identity: Identity
    profile: Profile


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(default=None, min_length=1, max_length=120)
    ui_language: Language | None = None
    ai_language: Language | None = None


def _identity(user: CurrentUser) -> Identity:
    return Identity(id=user.id, email=user.email, provider=user.provider,
                    providers=list(user.providers), aal=user.aal)


async def _load(user: CurrentUser, db: UserDB) -> dict:
    row = await profiles.get_profile(db, user.id)
    if row is None:
        # The signup trigger creates profiles; a missing row means the account is inconsistent.
        raise AppError("PROFILE_MISSING", "Your profile has not been created yet.", status.HTTP_404_NOT_FOUND)
    return row


@router.get("/me", response_model=MeResponse, summary="Verified identity and profile")
async def get_me(user: CurrentUser, db: UserDB) -> MeResponse:
    return MeResponse(identity=_identity(user), profile=Profile(**await _load(user, db)))


@router.patch("/me", response_model=MeResponse, summary="Update profile and language settings")
async def update_me(body: ProfileUpdate, user: CurrentUser, db: UserDB) -> MeResponse:
    values = body.model_dump(exclude_none=True)
    if not values:
        return await get_me(user, db)
    row = await profiles.update_profile(db, user.id, values)
    if row is None:
        raise AppError("PROFILE_MISSING", "Your profile has not been created yet.", status.HTTP_404_NOT_FOUND)
    return MeResponse(identity=_identity(user), profile=Profile(**row))
