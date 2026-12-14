"""The worker loop: claim → act for the job's student → report → finish / retry with backoff.

Runs inside the API process by default (`RUN_WORKER=true`, nothing extra to start) and can run on its own with
`python -m app.worker`. Several workers may run at once: `claim_next_job` gives each job to exactly one.
Article builds (heavy on Groq's per-minute budget) are paced: at most one every WORKER_BUILD_GAP seconds, so bulk
"prepare every topic" never starves what the student is doing right now.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import socket
import time
import uuid
from typing import Any

from app.db.service_client import ScopedServiceRest, ScopedServiceStorage, ServiceRest
from app.providers import usage
from app.services import ai_budget
from app.worker import queue
from app.worker.handlers import HANDLERS, BudgetWait, RetryLater, notify

logger = logging.getLogger("nexora.worker")
IDLE_SECONDS = 2.0
CHECK_SECONDS = 300.0  # finish topic-article citations that waited for Groq's free tier (13R-K)
SWEEP_SECONDS = 1800.0  # look for passages without a vector in the active space (model change, rate limits)
HEARTBEAT_SECONDS = 45.0
# What the student reads when a job gives up (the technical error stays in the job record for support)
FAILED_TEXT = {
    "read_document": "A file could not be read. Try Read again.",
    "check_relevance": "Subject check failed. Try Read again.",
    "suggest_links": "Topic search failed. Try again later.",
    "build_article": "Article not written. Open the topic to retry.",
    "render_original": "Exact view failed. Quick preview shown.",
    "export_link_labels": "Link decisions not saved.",
    "apply_retention": "Old files were not deleted. Nexora tries again tomorrow.",
    "read_past_paper": "A past paper could not be read. Open it and try again.",
    "fit_revision": "Your revision settings were not worked out. Try again later.",
}
# What a job's AI use is recorded as (the daily budget counts it for the job's student)
PURPOSES = {"build_article": "articles", "suggest_links": "links", "check_relevance": "links",
            "read_past_paper": "links"}


class Worker:
    def __init__(self, base_url: str, secret_key: str, *, build_gap: float = 60.0, client: Any = None) -> None:
        self.base_url, self.secret = base_url, secret_key
        self.client = client
        self.service = ServiceRest(base_url, secret_key, client=client)
        self.name = f"{socket.gethostname()}-{os.getpid()}-{uuid.uuid4().hex[:6]}"
        self.build_gap = build_gap
        self._last_build = 0.0
        self._stop = asyncio.Event()
        self._last_sweep = time.monotonic() - SWEEP_SECONDS + 60  # first sweep a minute after start
        self._last_check = time.monotonic() - CHECK_SECONDS + 90  # first citation check 1.5 minutes after start
        self._check_task: asyncio.Task | None = None

    def stop(self) -> None:
        self._stop.set()

    def _kinds(self) -> list[str] | None:
        if time.monotonic() - self._last_build < self.build_gap:
            return [k for k in queue.KINDS if k != "build_article"]
        return None

    async def run_once(self) -> bool:
        """Claim and run one job. Returns False when there was nothing to do."""
        job = await queue.claim(self.service, self.name, self._kinds())
        if job is None:
            return False
        if int(job.get("attempts") or 1) > int(job.get("max_attempts") or 4):
            await queue.fail(self.service, job, job.get("error") or "too many attempts", permanent=True)
            return True
        db = ScopedServiceRest(self.base_url, self.secret, job["user_id"], client=self.client)
        storage = ScopedServiceStorage(self.base_url, self.secret, job["user_id"], client=self.client)
        progress = queue.Progress(self.service, job)
        if job["kind"] == "build_article":
            self._last_build = time.monotonic()

        async def beat() -> None:
            while True:
                await asyncio.sleep(HEARTBEAT_SECONDS)
                with contextlib.suppress(Exception):
                    await progress.heartbeat()

        heart = asyncio.create_task(beat())

        async def stop_heart() -> None:
            heart.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await heart

        try:
            async with usage.measure(PURPOSES.get(job["kind"], "files"), db):
                result = await HANDLERS[job["kind"]](db, storage, job, progress)
            await stop_heart()  # no lease renewal may land after the job is recorded as finished
            await queue.finish(self.service, job, result)
            logger.info("job %s %s done: %s", job["kind"], job["id"], result)
        except BudgetWait as exc:
            await queue.postpone(self.service, job, exc.seconds, str(exc))
        except RetryLater as exc:
            await queue.fail(self.service, job, str(exc), retry_after=exc.seconds)
        except Exception as exc:  # noqa: BLE001 — a job failure is recorded, never crashes the worker
            logger.warning("job %s %s failed: %s", job["kind"], job["id"], exc)
            again = await queue.fail(self.service, job, f"{type(exc).__name__}: {exc}")
            if not again:
                with contextlib.suppress(Exception):
                    await notify(db, "job_failed", "A task failed",
                                 FAILED_TEXT.get(job["kind"], "Stopped after several tries."),
                                 None, {"job_id": job["id"]})
        finally:
            await stop_heart()
        return True

    async def _check_quietly(self) -> None:
        try:
            await self.check_citations()
        except Exception as exc:  # noqa: BLE001 — retried next round
            logger.info("citation check: %s", exc)

    async def check_citations(self, limit: int = 5) -> int:
        """Topic articles whose citations still wait for the AI judge (Groq was busy): judge them now. Stops at the
        first article the judge could not finish — the free tier is busy, the next round tries again."""
        import uuid as _uuid

        from app.knowledge import service as knowledge

        self._last_check = time.monotonic()
        rows = await self.service.select("topic_articles", {
            "select": "user_id,topic_id,level", "pending": "not.is.null", "language": "eq.en-IN",
            "status": "eq.ready", "order": "generated_at.asc", "limit": str(limit)})
        done = 0
        for row in rows:
            db = ScopedServiceRest(self.base_url, self.secret, row["user_id"], client=self.client)
            if await ai_budget.is_used_up(db):
                continue  # this student's budget is used up today; the citations wait for tomorrow
            async with usage.measure("articles", db):
                stats = await knowledge.finish_checks(db, _uuid.UUID(row["topic_id"]), row["level"])
            done += 1
            if stats and stats.get("pending"):
                break  # Groq's free tier is busy: try again next round
        if done:
            logger.info("citation check: %d article(s)", done)
        return done

    async def sweep(self) -> int:
        """Queue work for materials that are not fully searchable: no passages yet, or passages without a vector in
        the active space (11R)."""
        self._last_sweep = time.monotonic()
        from app.vectors.index import request_index, request_retag

        rows = await self.service._request("POST", "rpc/materials_needing_work", json={"p_limit": 50}) or []
        for row in rows:
            db = ScopedServiceRest(self.base_url, self.secret, row["user_id"], client=self.client)
            if row.get("need") == "index":  # readable, but no passages yet
                await request_index(db, row["material_id"])
            else:  # passages without a vector in the active space
                await request_retag(db, row["material_id"])
        if rows:
            logger.info("sweep: %d material(s) queued for embedding", len(rows))
        return len(rows)

    async def warm_up(self) -> None:
        """Load the offline embedding model once, in the background, so the first search does not wait for it."""
        from app.vectors import spaces

        space = await spaces.active_space(self.service)
        if space and space["provider"] == "local":
            await asyncio.to_thread(spaces.embedder(space)._load)
            logger.info("embedding model %s ready", space["model"])

    async def run_forever(self) -> None:
        logger.info("worker %s started", self.name)
        with contextlib.suppress(Exception):
            await self.warm_up()
        while not self._stop.is_set():
            if time.monotonic() - self._last_sweep >= SWEEP_SECONDS:
                with contextlib.suppress(Exception):
                    await self.sweep()
            if time.monotonic() - self._last_check >= CHECK_SECONDS and (
                    self._check_task is None or self._check_task.done()):
                # alongside the job loop: the AI judge may wait on Groq's limits, reading jobs must not wait for it
                self._last_check = time.monotonic()
                self._check_task = asyncio.create_task(self._check_quietly())
            try:
                busy = await self.run_once()
            except Exception as exc:  # noqa: BLE001 — e.g. the database is briefly unreachable
                logger.warning("worker loop: %s", exc)
                busy = False
            if not busy:
                with contextlib.suppress(asyncio.TimeoutError):
                    await asyncio.wait_for(self._stop.wait(), timeout=IDLE_SECONDS)
        logger.info("worker %s stopped", self.name)


def from_settings() -> Worker | None:
    from app.core.config import get_settings

    s = get_settings()
    if not s.SUPABASE_SECRET_KEY or not s.SUPABASE_URL:
        return None
    return Worker(str(s.SUPABASE_URL), s.SUPABASE_SECRET_KEY.get_secret_value(), build_gap=s.WORKER_BUILD_GAP_SECONDS)
