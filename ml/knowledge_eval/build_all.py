"""Build (or rebuild) the topic article of every syllabus topic and measure how fast each becomes readable.

The same code the app runs (app.knowledge.service.generate). Topics with linked materials first, then the rest.
"Readable" = the moment the first version is saved (what the topic page shows); "total" includes the follow-up level
check and AI-judged citations. Paced one topic at a time with a short gap, for the free AI tiers.

Writes ml/knowledge_eval/build_times.json (topic titles and timings only). Run:
  PYTHONUTF8=1 D:/anaconda/envs/nexora-ai/python.exe -I ml/knowledge_eval/build_all.py [--level moderate] [--gap 8]
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app.core.config import get_settings  # noqa: E402
from app.db.service_client import ScopedServiceRest, ScopedServiceStorage, ServiceRest  # noqa: E402
from app.knowledge import service  # noqa: E402
from app.repositories import knowledge as krepo  # noqa: E402

OUT = Path(__file__).with_name("build_times.json")
TARGET_SECONDS = 15.0


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--level", default="moderate", choices=["easy", "moderate", "difficult", "advanced"])
    ap.add_argument("--gap", type=float, default=8.0, help="seconds between topics (free-tier pacing)")
    args = ap.parse_args()
    s = get_settings()
    key = s.SUPABASE_SECRET_KEY.get_secret_value()
    svc = ServiceRest(s.SUPABASE_URL, key)
    topics = await svc.select_all("syllabus_topics", {"select": "id,user_id,title", "order": "id"})
    linked = {r["topic_id"] for r in await svc.select_all("material_topic_mappings", {
        "select": "topic_id", "status": "neq.rejected", "order": "id"})}
    topics.sort(key=lambda t: t["id"] not in linked)

    first: dict[str, float] = {}
    orig = krepo.finish_article

    async def spy(db, topic_id, language, values, level="moderate"):
        if values.get("status") == "ready" and str(topic_id) not in first:
            first[str(topic_id)] = time.perf_counter()
        return await orig(db, topic_id, language, values, level)

    krepo.finish_article = spy
    results = []
    for i, t in enumerate(topics, start=1):
        db = ScopedServiceRest(s.SUPABASE_URL, key, t["user_id"])
        storage = ScopedServiceStorage(s.SUPABASE_URL, key, t["user_id"])
        if await krepo.get_article(db, uuid.UUID(t["id"]), "en-IN", args.level) is None:
            await krepo.start_article(db, uuid.UUID(t["id"]), "en-IN", args.level)
        t0 = time.perf_counter()
        await service.generate(db, storage, uuid.UUID(t["id"]), "en-IN", args.level)
        total = time.perf_counter() - t0
        art = await db.select_one("topic_articles", {
            "select": "status,models,content", "topic_id": f"eq.{t['id']}", "language": "eq.en-IN",
            "level": f"eq.{args.level}"})
        models = (art or {}).get("models") or {}
        faith = ((art or {}).get("content") or {}).get("faithfulness") or {}
        readable = first.get(t["id"])
        row = {
            "topic": t["title"], "has_materials": t["id"] in linked,
            "readable_seconds": round(readable - t0, 1) if readable else None,
            "total_seconds": round(total, 1), "status": (art or {}).get("status"),
            "writer": models.get("writer"), "groq_busy": bool(models.get("groq_busy")),
            "update_failed": bool(models.get("update_error")) and readable is None,
            "citations_kept": faith.get("supported"), "citations_waiting": faith.get("pending"),
        }
        results.append(row)
        print(f"[{i}/{len(topics)}] {json.dumps(row)}", flush=True)
        _write(results, args.level)
        await asyncio.sleep(args.gap)


def _write(results: list[dict], level: str) -> None:
    times = [r["readable_seconds"] for r in results if r["readable_seconds"] is not None]
    report = {
        "level": level, "target_seconds": TARGET_SECONDS, "topics": len(results),
        "built": len(times),
        "readable_median_seconds": round(statistics.median(times), 1) if times else None,
        "readable_max_seconds": max(times) if times else None,
        "within_target": sum(1 for x in times if x <= TARGET_SECONDS),
        "with_groq": [r["readable_seconds"] for r in results if r["readable_seconds"] and not r["groq_busy"]],
        "with_gemini_fallback": [r["readable_seconds"] for r in results if r["readable_seconds"] and r["groq_busy"]],
        "citations_waiting_for_groq": sum(r["citations_waiting"] or 0 for r in results),
        "articles": results,
    }
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    asyncio.run(main())
