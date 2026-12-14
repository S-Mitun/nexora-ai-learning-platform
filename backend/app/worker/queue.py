"""The durable job queue (10R): enqueue, claim, report progress per stage, finish, retry with backoff.

Jobs live in `processing_jobs`. The API enqueues with the student's JWT (RLS: a student enqueues only their own jobs);
the worker claims with the server key through `claim_next_job` (FOR UPDATE SKIP LOCKED — one worker per job; a job
whose worker stopped renewing its lease returns to the queue) and then acts for the job's student only.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from app.core.errors import AppError

logger = logging.getLogger("nexora.worker")

KINDS = ("read_document", "suggest_links", "check_relevance", "build_article", "export_link_labels",
         "render_original", "index_material", "fit_revision", "apply_retention",
         "read_past_paper")
PRIORITY = {"read_document": 10, "check_relevance": 15, "suggest_links": 20, "build_article": 60,
            "export_link_labels": 90, "render_original": 12, "index_material": 25, "fit_revision": 40,
            "apply_retention": 95, "read_past_paper": 30}
STAGES = {
    "read_document": ["layout", "language and key phrases", "difficulty", "safety check", "save"],
    "check_relevance": ["compare with your subjects", "decide"],
    "suggest_links": ["score pages", "read sections", "check", "save suggestions"],
    "build_article": ["gather sources", "write", "check level", "save"],
    "export_link_labels": ["collect decisions", "save labels"],
    "render_original": ["make exact view", "save", "slide pictures"],
    "index_material": ["split into passages", "link to topics", "find meaning"],
    "apply_retention": ["check your settings", "old files in Trash", "old chats"],
    "read_past_paper": ["find the questions", "match topics", "save"],
    "fit_revision": ["read your reviews", "fit", "compare with the defaults"],
}
LEASE_SECONDS = 180
BACKOFF = (30, 120, 600)  # seconds before attempts 2, 3, 4


def now() -> datetime:
    return datetime.now(UTC)


async def enqueue(db: Any, kind: str, target: dict[str, Any], *, dedupe: str, priority: int | None = None,
                  delay_seconds: float = 0) -> dict[str, Any] | None:
    """Queue a job for the signed-in student (or, from the worker, for the job's student). A job with the same kind and
    key that is already waiting or running is not queued twice."""
    if kind not in KINDS:
        raise ValueError(f"unknown job kind {kind}")
    row = {
        "kind": kind, "target": target, "dedupe_key": dedupe[:300],
        "priority": PRIORITY[kind] if priority is None else priority,
        "stages": [{"name": s, "status": "waiting"} for s in STAGES[kind]],
        "run_after": (now() + timedelta(seconds=delay_seconds)).isoformat(),
    }
    try:
        rows = await db.insert("processing_jobs", row)
        return rows[0] if rows else None
    except AppError as exc:
        if exc.status_code == 409 or "duplicate" in str(exc).lower() or "23505" in str(exc):
            return None  # already waiting or running — nothing to do
        raise


async def claim(service_db: Any, worker: str, kinds: list[str] | None = None) -> dict[str, Any] | None:
    rows = await service_db._request(  # the claim function is the one database function the worker may call
        "POST", "rpc/claim_next_job", json={"p_worker": worker, "p_lease_seconds": LEASE_SECONDS, "p_kinds": kinds},
    )
    return rows[0] if rows else None


class Progress:
    """Stage reporting for one running job — also renews the lease, so a live job is never taken from its worker."""

    def __init__(self, service_db: Any, job: dict[str, Any]) -> None:
        self.db, self.job = service_db, job
        self.stages: list[dict[str, Any]] = [dict(s) for s in job.get("stages") or []]
        self._lock = asyncio.Lock()  # one write at a time: a heartbeat must never land after a newer step

    async def _save(self, extra: dict[str, Any] | None = None) -> None:
        async with self._lock:
            await self.db.update("processing_jobs", {
                "stages": [dict(s) for s in self.stages],
                "lease_until": (now() + timedelta(seconds=LEASE_SECONDS)).isoformat(), **(extra or {})},
                {"id": f"eq.{self.job['id']}"})

    async def stage(self, name: str, status: str = "running", note: str | None = None) -> None:
        found = next((s for s in self.stages if s["name"] == name), None)
        if found is None:  # a job queued before a step was added to its kind still shows that step
            found = {"name": name, "status": "waiting"}
            self.stages.append(found)
        found["status"] = status
        found[f"{status}_at"] = now().isoformat()
        if note:
            found["note"] = note[:200]
        await self._save()

    async def heartbeat(self) -> None:
        await self._save()


async def finish(service_db: Any, job: dict[str, Any], result: dict[str, Any] | None = None) -> None:
    await service_db.update("processing_jobs", {
        "status": "done", "result": result or {}, "error": None, "lease_until": None,
        "finished_at": now().isoformat()}, {"id": f"eq.{job['id']}"})


async def postpone(service_db: Any, job: dict[str, Any], seconds: float, why: str) -> None:
    """Not now, and not the job's fault (the student's daily AI budget is used up): it waits without losing a try."""
    await service_db.update("processing_jobs", {
        "status": "queued", "error": why[:600], "worker": None, "lease_until": None,
        "attempts": max(0, int(job.get("attempts") or 1) - 1),
        "run_after": (now() + timedelta(seconds=seconds)).isoformat()}, {"id": f"eq.{job['id']}"})


async def fail(service_db: Any, job: dict[str, Any], error: str, *, retry_after: float | None = None,
               permanent: bool = False) -> bool:
    """Record a failure. Returns True when the job will run again (backoff), False when it has given up."""
    attempts = int(job.get("attempts") or 1)
    if permanent or attempts >= int(job.get("max_attempts") or 4):
        await service_db.update("processing_jobs", {
            "status": "failed", "error": error[:600], "lease_until": None, "finished_at": now().isoformat()},
            {"id": f"eq.{job['id']}"})
        return False
    wait = retry_after if retry_after is not None else BACKOFF[min(attempts - 1, len(BACKOFF) - 1)]
    await service_db.update("processing_jobs", {
        "status": "queued", "error": error[:600], "worker": None, "lease_until": None,
        "run_after": (now() + timedelta(seconds=wait)).isoformat()}, {"id": f"eq.{job['id']}"})
    return True
