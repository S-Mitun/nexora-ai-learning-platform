"""Thin async PostgREST client bound to one caller's access token.

All user-facing data access goes through this client with `apikey = publishable key` and
`Authorization = Bearer <user JWT>`, so Postgres Row Level Security decides what is visible.
A separate service client (secret key) exists only for the ingestion worker (10R).
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Mapping, Sequence
from typing import Any

import httpx
from fastapi import status

from app.core.errors import AppError
from app.core.timing import record_db

logger = logging.getLogger("nexora.db")
RETRY_WAITS = (0.5, 2.0)  # seconds before the 2nd and 3rd try of a repeatable request

_shared_client: httpx.AsyncClient | None = None


def shared_http_client() -> httpx.AsyncClient:
    """Process-wide pooled HTTP client (closed in the app lifespan)."""
    global _shared_client
    if _shared_client is None or _shared_client.is_closed:
        _shared_client = httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=5.0))
    return _shared_client


async def close_shared_http_client() -> None:
    global _shared_client
    if _shared_client is not None:
        await _shared_client.aclose()
        _shared_client = None


def _error_from_response(response: httpx.Response) -> AppError:
    try:
        body = response.json()
    except ValueError:
        body = {}
    code = str(body.get("code", ""))
    message = body.get("message") or "Database request failed."
    if response.status_code in (401,) or code.startswith("PGRST30"):
        return AppError("UNAUTHORIZED", "Session is not valid.", status.HTTP_401_UNAUTHORIZED)
    if code == "42501" or response.status_code == 403:
        return AppError("FORBIDDEN", "You do not have access to this resource.", status.HTTP_403_FORBIDDEN)
    if code == "23505":
        return AppError("CONFLICT", "This record already exists.", status.HTTP_409_CONFLICT)
    if code in ("23514", "23502", "22P02", "23503", "P0001"):
        return AppError("INVALID_DATA", message, status.HTTP_422_UNPROCESSABLE_CONTENT)
    if code == "PGRST116":
        return AppError("NOT_FOUND", "Record not found.", status.HTTP_404_NOT_FOUND)
    return AppError("DATABASE_ERROR", "The database request failed.", status.HTTP_502_BAD_GATEWAY,
                    details={"status": response.status_code, "code": code or None})


class SupabaseRest:
    def __init__(
        self, base_url: str, api_key: str, bearer: str, *, client: httpx.AsyncClient | None = None
    ) -> None:
        self._rest = f"{base_url.rstrip('/')}/rest/v1"
        self._headers = {"apikey": api_key, "Authorization": f"Bearer {bearer}"}
        self._client = client or shared_http_client()

    async def _request(
        self, method: str, path: str, *, params: Mapping[str, str] | None = None,
        json: Any = None, prefer: str | None = None, single: bool = False,
    ) -> Any:
        headers = dict(self._headers)
        if prefer:
            headers["Prefer"] = prefer
        if single:
            headers["Accept"] = "application/vnd.pgrst.object+json"
        # Short network blips must not fail a request (or a minutes-long background job). Only requests that are safe
        # to repeat are retried: reads, updates, deletes, RPCs that read, and upserts — never plain inserts.
        repeatable = method in ("GET", "PATCH", "DELETE") or "merge-duplicates" in (prefer or "")
        attempts = len(RETRY_WAITS) + 1 if repeatable else 1
        for attempt in range(attempts):
            try:
                started = time.perf_counter()
                response = await self._client.request(
                    method, f"{self._rest}/{path}", params=params, json=json, headers=headers
                )
                record_db(time.perf_counter() - started)
                break
            except httpx.TransportError as exc:
                if attempt + 1 < attempts:
                    logger.warning("database %s %s: %s — retrying", method, path, type(exc).__name__)
                    await asyncio.sleep(RETRY_WAITS[attempt])
                    continue
                raise AppError("DATABASE_UNAVAILABLE", "The database is not reachable.",
                               status.HTTP_503_SERVICE_UNAVAILABLE) from exc
            except httpx.HTTPError as exc:
                raise AppError("DATABASE_UNAVAILABLE", "The database is not reachable.",
                               status.HTTP_503_SERVICE_UNAVAILABLE) from exc
        if response.status_code >= 300:  # 300 = ambiguous embed (PGRST201); never treat it as data
            raise _error_from_response(response)
        if response.status_code == 204 or not response.content:
            return None
        return response.json()

    async def select(self, table: str, params: Mapping[str, str] | None = None) -> list[dict[str, Any]]:
        return await self._request("GET", table, params=params) or []

    async def select_all(self, table: str, params: Mapping[str, str] | None = None, *, page: int = 1000,
                         cap: int = 100_000) -> list[dict[str, Any]]:
        """Every matching row, page by page. Supabase returns at most `max_rows` (1000 by default) per request, so a
        single `limit=20000` silently stops at 1000 — large textbooks have more pages, elements and passages."""
        base = dict(params or {})
        base.setdefault("order", "id")  # paging needs a stable order
        base.pop("limit", None)
        out: list[dict[str, Any]] = []
        while len(out) < cap:
            rows = await self.select(table, {**base, "limit": str(page), "offset": str(len(out))})
            out.extend(rows)
            if len(rows) < page:
                break
        return out[:cap]

    async def select_one(self, table: str, params: Mapping[str, str]) -> dict[str, Any] | None:
        rows = await self.select(table, {**params, "limit": "1"})
        return rows[0] if rows else None

    async def insert(
        self, table: str, rows: Mapping[str, Any] | Sequence[Mapping[str, Any]], *,
        upsert: bool = False, on_conflict: str | None = None,
    ) -> list[dict[str, Any]]:
        prefer = "return=representation"
        if upsert:
            prefer += ",resolution=merge-duplicates"
        params = {"on_conflict": on_conflict} if on_conflict else None
        payload = [dict(rows)] if isinstance(rows, Mapping) else [dict(r) for r in rows]
        return await self._request("POST", table, params=params, json=payload, prefer=prefer) or []

    async def update(
        self, table: str, values: Mapping[str, Any], filters: Mapping[str, str]
    ) -> list[dict[str, Any]]:
        if not filters:
            raise ValueError("refusing to update without filters")
        return await self._request(
            "PATCH", table, params=filters, json=dict(values), prefer="return=representation"
        ) or []

    async def delete(self, table: str, filters: Mapping[str, str]) -> list[dict[str, Any]]:
        if not filters:
            raise ValueError("refusing to delete without filters")
        return await self._request("DELETE", table, params=filters, prefer="return=representation") or []

    async def rpc(self, function: str, args: Mapping[str, Any] | None = None) -> Any:
        return await self._request("POST", f"rpc/{function}", json=dict(args or {}))
