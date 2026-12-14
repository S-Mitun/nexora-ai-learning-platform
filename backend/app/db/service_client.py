"""Server-side clients for the background worker (10R).

The worker runs without a signed-in user, so it uses the Supabase **secret key** (server-only; sent on the `apikey`
header — new secret keys are never sent as `Authorization: Bearer`). That key bypasses Row Level Security, so these
clients put the protection back themselves: a `ScopedServiceRest` is made **for one student** and

* adds `user_id = <that student>` to every read, update and delete of a user-owned table,
* stamps `user_id` on every row it inserts (the tables' `auth.uid()` default is empty without a user session),
* refuses database functions (they rely on `auth.uid()`), except the queue's own claim function.

So a job can only ever see and change the data of the student who owns it — the same isolation RLS gives the API.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

import httpx

from app.db.storage import StorageClient
from app.db.supabase import SupabaseRest

# Every table that belongs to a student (column user_id), kept in step with the migrations.
USER_TABLES = frozenset({
    "academic_contexts", "chunk_embeddings", "context_profiles", "course_outcomes", "document_analyses",
    "document_elements", "material_chunks",
    "learning_events", "learning_preferences", "material_mapping_history", "material_pages", "material_topic_mappings",
    "material_versions", "materials", "notifications", "processing_jobs", "subjects", "syllabus_items",
    "syllabus_topics", "syllabus_units", "syllabus_versions", "topic_articles", "topic_progress", "topic_sources",
    "provider_usage", "revision_reviews", "revision_personal", "data_settings", "chat_sessions",
})
OWNER_KEY = {"user_profiles": "id"}  # tables keyed by the user's own id
SHARED_TABLES = frozenset({"catalog_subjects", "curricula", "departments", "education_levels", "programmes",
                           "embedding_spaces", "open_chunks", "open_chunk_embeddings"})


class ServiceRest(SupabaseRest):
    """Unscoped server client — only for the queue itself (claiming jobs, recording their progress)."""

    def __init__(self, base_url: str, secret_key: str, *, client: httpx.AsyncClient | None = None) -> None:
        super().__init__(base_url, secret_key, "", client=client)
        self._headers = {"apikey": secret_key}


class ScopedServiceRest(ServiceRest):
    """Server client that acts for exactly one student."""

    def __init__(self, base_url: str, secret_key: str, user_id: str, *, client: httpx.AsyncClient | None = None):
        super().__init__(base_url, secret_key, client=client)
        if not user_id:
            raise ValueError("a scoped client needs the student's user id")
        self.user_id = str(user_id)

    def _scope(self, table: str, params: Mapping[str, str] | None) -> dict[str, str]:
        out = dict(params or {})
        if table in USER_TABLES:
            out["user_id"] = f"eq.{self.user_id}"
        elif table in OWNER_KEY:
            out[OWNER_KEY[table]] = f"eq.{self.user_id}"
        elif table not in SHARED_TABLES:
            raise PermissionError(f"the worker has no rule for table {table!r}")
        return out

    async def select(self, table: str, params: Mapping[str, str] | None = None) -> list[dict[str, Any]]:
        return await super().select(table, self._scope(table, params))

    async def update(self, table: str, values: Mapping[str, Any], filters: Mapping[str, str]) -> list[dict[str, Any]]:
        return await super().update(table, values, self._scope(table, filters))

    async def delete(self, table: str, filters: Mapping[str, str]) -> list[dict[str, Any]]:
        return await super().delete(table, self._scope(table, filters))

    async def insert(self, table: str, rows: Mapping[str, Any] | Sequence[Mapping[str, Any]], *,
                     upsert: bool = False, on_conflict: str | None = None) -> list[dict[str, Any]]:
        if table not in USER_TABLES:
            raise PermissionError(f"the worker may not insert into {table!r}")
        items = [rows] if isinstance(rows, Mapping) else list(rows)
        stamped = []
        for r in items:
            if r.get("user_id") not in (None, self.user_id):
                raise PermissionError("a job may only write its own student's rows")
            stamped.append({**r, "user_id": self.user_id})
        return await super().insert(table, stamped, upsert=upsert, on_conflict=on_conflict)

    async def rpc(self, function: str, args: Mapping[str, Any] | None = None) -> Any:
        raise PermissionError(f"database function {function!r} needs a signed-in student; not available to jobs")


class ScopedServiceStorage(StorageClient):
    """Storage for one student's files: only paths under `<user_id>/` (how 08R stores materials)."""

    def __init__(self, base_url: str, secret_key: str, user_id: str, *, client: httpx.AsyncClient | None = None):
        super().__init__(base_url, secret_key, "", client=client)
        self._headers = {"apikey": secret_key}
        self.user_id = str(user_id)

    def _key(self, path: str) -> str:
        if not path.startswith(f"{self.user_id}/"):
            raise PermissionError("a job may only open its own student's files")
        return super()._key(path)
