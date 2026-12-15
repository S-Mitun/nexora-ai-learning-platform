"""Authenticated identity and profile endpoints."""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, UserDB
from app.core.errors import AppError
from app.repositories import academics as academics_repo
from app.repositories import profiles
from app.services.academics import shape_context

router = APIRouter(prefix="/users")

Language = Literal["en", "ta", "te"]
AiLevel = Literal["simple", "detailed", "technical", "exam"]
AiMode = Literal["syllabus", "notes", "grounded", "learning"]  # the last two are the old names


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
    ai_level: AiLevel = "detailed"
    ai_mode: Literal["syllabus", "notes"] = "notes"  # syllabus: Section 1 sources only · notes: your files only
    onboarding_completed: bool
    created_at: datetime
    updated_at: datetime


class ActiveContext(BaseModel):
    id: UUID
    title: str
    level_name: str | None
    programme_name: str | None
    department_name: str | None
    term: int | None


class MeResponse(BaseModel):
    identity: Identity
    profile: Profile
    active_context: ActiveContext | None = None


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(default=None, min_length=1, max_length=120)
    ui_language: Language | None = None
    ai_language: Language | None = None
    ai_level: AiLevel | None = None  # Settings › AI preferences (13R)
    ai_mode: AiMode | None = None


def _identity(user: CurrentUser) -> Identity:
    return Identity(id=user.id, email=user.email, provider=user.provider,
                    providers=list(user.providers), aal=user.aal)


async def _load(user: CurrentUser, db: UserDB) -> dict:
    row = await profiles.get_profile(db, user.id)
    if row is None:
        # The signup trigger creates profiles; a missing row means the account is inconsistent.
        raise AppError("PROFILE_MISSING", "Your profile has not been created yet.", status.HTTP_404_NOT_FOUND)
    return row


async def _active(db: UserDB) -> ActiveContext | None:
    row = await academics_repo.get_active_context(db)
    return ActiveContext(**shape_context(row)) if row else None


@router.get("/me", response_model=MeResponse, summary="Verified identity, profile and active academic context")
async def get_me(user: CurrentUser, db: UserDB) -> MeResponse:
    row, active = await asyncio.gather(_load(user, db), _active(db))  # independent: fetched at the same time
    return MeResponse(identity=_identity(user), profile=Profile(**row), active_context=active)


@router.patch("/me", response_model=MeResponse, summary="Update profile and language settings")
async def update_me(body: ProfileUpdate, user: CurrentUser, db: UserDB) -> MeResponse:
    values = body.model_dump(exclude_none=True)
    if not values:
        return await get_me(user, db)
    row = await profiles.update_profile(db, user.id, values)
    if row is None:
        raise AppError("PROFILE_MISSING", "Your profile has not been created yet.", status.HTTP_404_NOT_FOUND)
    return MeResponse(identity=_identity(user), profile=Profile(**row), active_context=await _active(db))
