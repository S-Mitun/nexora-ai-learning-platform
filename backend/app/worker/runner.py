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
from app.worker import queue
from app.worker.handlers import HANDLERS, RetryLater, notify

logger = logging.getLogger("nexora.worker")
IDLE_SECONDS = 2.0
SWEEP_SECONDS = 1800.0  # look for passages without a vector in the active space (model change, rate limits)
HEARTBEAT_SECONDS = 45.0
# What the student reads when a job gives up (the technical error stays in the job record for support)
FAILED_TEXT = {
    "read_document": "A file could not be read. Open it in Materials and press Read again.",
    "check_relevance": "Nexora could not check whether a file fits your subjects. Press Read again to retry.",
    "suggest_links": "Topics for a file could not be found right now. Use Find topics in this file later.",
    "build_article": "A topic article could not be written right now. Open the topic to try again.",
    "render_original": "The exact view of a file could not be made. The quick preview is shown instead.",
    "export_link_labels": "Your link decisions could not be saved for training.",
}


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
            result = await HANDLERS[job["kind"]](db, storage, job, progress)
            await stop_heart()  # no lease renewal may land after the job is recorded as finished
            await queue.finish(self.service, job, result)
            logger.info("job %s %s done: %s", job["kind"], job["id"], result)
        except RetryLater as exc:
            await queue.fail(self.service, job, str(exc), retry_after=exc.seconds)
        except Exception as exc:  # noqa: BLE001 — a job failure is recorded, never crashes the worker
            logger.warning("job %s %s failed: %s", job["kind"], job["id"], exc)
            again = await queue.fail(self.service, job, f"{type(exc).__name__}: {exc}")
            if not again:
                with contextlib.suppress(Exception):
                    await notify(db, "job_failed", "Something could not be finished",
                                 FAILED_TEXT.get(job["kind"], "A background step stopped after several tries."),
                                 None, {"job_id": job["id"]})
        finally:
            await stop_heart()
        return True

    async def sweep(self) -> int:
        """Queue embedding for every material whose passages miss a vector in the active space (11R)."""
        self._last_sweep = time.monotonic()
        rows = await self.service._request("POST", "rpc/materials_missing_vectors", json={"p_limit": 50}) or []
        for row in rows:
            db = ScopedServiceRest(self.base_url, self.secret, row["user_id"], client=self.client)
            await queue.enqueue(db, "index_material", {"material_id": row["material_id"], "retag": True},
                                dedupe=f"retag:{row['material_id']}")
        if rows:
            logger.info("sweep: %d material(s) queued for embedding", len(rows))
        return len(rows)

    async def run_forever(self) -> None:
        logger.info("worker %s started", self.name)
        while not self._stop.is_set():
            if time.monotonic() - self._last_sweep >= SWEEP_SECONDS:
                with contextlib.suppress(Exception):
                    await self.sweep()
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
