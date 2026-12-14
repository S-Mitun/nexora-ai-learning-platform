"""Delete my account (23R). Only by the student, with their e-mail address typed out and a recent sign-in.

Order: stored files first (they live outside the database), then the account. Deleting the account removes every row
of the student, because each `user_id` is linked to it with ON DELETE CASCADE. If a step fails, the steps before it can
safely be done again, and the student is told what happened.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi import status

from app.core.errors import AppError
from app.db.supabase import shared_http_client

logger = logging.getLogger("nexora.privacy")

RECENT = 60 * 60  # seconds since the student last proved who they are
BATCH = 100


def signed_in_at(claims: dict[str, Any]) -> int | None:
    """When the student last typed a password or chose Google (`amr` in the token; a refresh does not change it)."""
    times = [int(m["timestamp"]) for m in claims.get("amr") or []
             if isinstance(m, dict) and str(m.get("timestamp") or "").isdigit()]
    return max(times) if times else None


def check(email: str | None, typed: str, claims: dict[str, Any], now: datetime | None = None) -> None:
    if not email or typed.strip().lower() != email.strip().lower():
        raise AppError("CONFIRMATION_REQUIRED", "Type your e-mail address exactly to delete the account.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    last = signed_in_at(claims)
    if last is None or (now or datetime.now(UTC)).timestamp() - last > RECENT:
        raise AppError("SIGN_IN_AGAIN", "Sign out and sign in again first. This protects your account.",
                       status.HTTP_403_FORBIDDEN)


async def delete_auth_user(base_url: str, secret_key: str, user_id: str,
                           client: httpx.AsyncClient | None = None) -> None:
    """Supabase Auth admin API. The server key goes on the `apikey` header (new keys are not bearer tokens)."""
    headers = {"apikey": secret_key}
    if secret_key.startswith("eyJ"):  # an older service_role key is a token and needs both headers
        headers["Authorization"] = f"Bearer {secret_key}"
    try:
        response = await (client or shared_http_client()).request(
            "DELETE", f"{base_url.rstrip('/')}/auth/v1/admin/users/{user_id}", json={"should_soft_delete": False},
            headers=headers)
    except httpx.HTTPError as exc:
        raise _failed() from exc
    if response.status_code >= 300 and response.status_code != 404:  # 404: it is already gone
        logger.warning("account deletion answered HTTP %s", response.status_code)
        raise _failed()


def _failed() -> AppError:
    return AppError("ERASE_FAILED", "Your files were removed, but the account could not be deleted. Try again.",
                    status.HTTP_502_BAD_GATEWAY)


def forget_on_this_computer(user_id: str) -> None:
    """The one thing Nexora keeps outside Supabase: the link decisions exported for training."""
    from app.worker.handlers import LABELS_DIR

    (LABELS_DIR / f"{user_id}.jsonl").unlink(missing_ok=True)


async def _remove_files(storage: Any, user_id: str) -> list[str]:
    paths = await storage.list_all(user_id)
    for i in range(0, len(paths), BATCH):
        await storage.remove(paths[i:i + BATCH])
    return paths


async def erase(storage: Any, user_id: str, *, base_url: str, secret_key: str,
                client: httpx.AsyncClient | None = None) -> int:
    """→ how many stored files were removed."""
    paths = await _remove_files(storage, user_id)
    await delete_auth_user(base_url, secret_key, user_id, client)
    forget_on_this_computer(user_id)
    try:  # a job that was running may have saved a file (an exact view, a slide picture) in the meantime
        paths += await _remove_files(storage, user_id)
    except AppError as exc:
        logger.warning("second look for stored files failed: %s", exc.code)
    logger.info("account deleted: %d files removed", len(paths))
    return len(paths)
