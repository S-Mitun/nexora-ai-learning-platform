"""Settings › Security and Data (23R): sign-in facts, what is deleted by itself, export, delete the account."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, UserDB, UserStorage
from app.api.limits import limited
from app.core.config import get_settings
from app.core.errors import AppError
from app.privacy import erase, export, retention

router = APIRouter(prefix="/users/me")


@router.get("/security", summary="Is a password set, and which sessions are open")
async def security(user: CurrentUser, db: UserDB) -> dict[str, Any]:
    try:
        facts = await db.rpc("my_sign_in") or {}
    except AppError:  # not available on this server: the page says so instead of showing an empty list
        return {"available": False, "has_password": None, "sessions": [], "providers": list(user.providers)}
    sessions = [{**s, "current": str(s.get("id")) == str(user.session_id)} for s in facts.get("sessions") or []]
    return {"available": True, "has_password": bool(facts.get("has_password")), "sessions": sessions,
            "providers": list(user.providers)}


class DataSettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    trash_purge: bool | None = None
    trash_notice_seen: bool = False
    chat_keep_months: Literal[6, 12, 24] | None = None


@router.get("/data-settings", summary="What is deleted by itself (nothing, until you switch it on)")
async def get_data_settings(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    return retention.public(await retention.settings(db))


@router.put("/data-settings", summary="Delete old files in Trash, or chats you do not use, by themselves")
async def put_data_settings(body: DataSettingsIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    return await retention.change(
        db, trash_purge=body.trash_purge, notice_seen=body.trash_notice_seen,
        chat_keep_months=body.chat_keep_months if "chat_keep_months" in body.model_fields_set else "same")


@router.get("/export", dependencies=[limited("export", 2)], response_class=StreamingResponse,
            summary="Everything Nexora holds about you, as one ZIP file")
async def export_data(user: CurrentUser, db: UserDB) -> StreamingResponse:
    file = await export.build(db, {"id": str(user.id), "email": user.email, "sign_in_methods": list(user.providers)})
    name = f"nexora-data-{datetime.now(UTC):%Y-%m-%d}.zip"
    return StreamingResponse(export.chunks(file), media_type="application/zip",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


class EraseIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm_email: str = Field(min_length=1, max_length=320)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT, dependencies=[limited("erase", 3)],
               summary="Delete your account, every file and every row. This cannot be undone")
async def delete_account(body: EraseIn, user: CurrentUser, storage: UserStorage) -> None:
    settings = get_settings()
    erase.check(user.email, body.confirm_email, user.claims)
    if not settings.SUPABASE_SECRET_KEY or not settings.SUPABASE_URL:
        raise AppError("ERASE_NOT_READY", "Deleting accounts is not set up on this server.",
                       status.HTTP_503_SERVICE_UNAVAILABLE)
    await erase.erase(storage, str(user.id), base_url=settings.SUPABASE_URL,
                      secret_key=settings.SUPABASE_SECRET_KEY.get_secret_value())
