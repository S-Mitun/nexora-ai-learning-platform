"""Relevance guard (10R): does a material belong to the student's current academic context?

1. Meaning similarity (MiniLM, offline) between the material's pages and the context's profile — every subject name and
   every syllabus topic of the context. Each page keeps its best match; the material's score is the average of its
   better half of pages (cover, agenda and "thank you" pages do not drag it down).
2. Clearly related (score ≥ ACCEPT) → accepted. Otherwise a language model reads the material's outline against the
   subjects and must answer related / unrelated with the subject and a one-sentence reason. Without a language model,
   only a very low score (< QUARANTINE_ALONE) quarantines — never a borderline guess.
3. Quarantined materials stay out of topic links, articles and AI answers until the student decides:
   Remove (Trash), Move (to the academic context they fit — Nexora names the best one) or Keep (it belongs after all).
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from datetime import UTC, datetime
from typing import Any

import numpy as np

from app.providers.base import ProviderError
from app.repositories import curriculum as curriculum_repo
from app.repositories import knowledge as knowledge_repo
from app.repositories import materials as materials_repo

logger = logging.getLogger("nexora.relevance")

ACCEPT = 0.45  # calibrated 2026-11-18: AI deck 0.54; recipe 0.12, cricket 0.17; DSA/networks notes 0.41-0.43 → checked
QUARANTINE_ALONE = 0.20
MAX_PAGES = 40
SYSTEM = ("You decide whether a student's uploaded study material belongs to their current courses. Judge the content, "
          "not the file name. Answer only with JSON.")


async def context_profile(db: Any, context_id: str) -> tuple[list[str], list[str]]:
    """(subject names, "subject — topic" lines) of every active subject syllabus in an academic context."""
    subjects = await db.select("subjects", {"select": "id,name", "context_id": f"eq.{context_id}",
                                            "archived_at": "is.null", "limit": "100"})
    lines: list[str] = []

    async def topics_of(subject: dict[str, Any]) -> list[str]:
        versions = await curriculum_repo.versions(db, uuid.UUID(subject["id"]))
        active = next((v for v in versions if v.get("is_active")), None)
        if not active:
            return []
        _, topics, _ = await curriculum_repo.version_parts(db, uuid.UUID(active["id"]))
        return [f"{subject['name']} — {t['title']}" for t in topics]

    for found in await asyncio.gather(*(topics_of(s) for s in subjects)):
        lines.extend(found)
    return [s["name"] for s in subjects], lines


def similarity_score(page_texts: list[str], profile: list[str]) -> float:
    from app.ml.mapping import embed

    if not page_texts or not profile:
        return 0.0
    pages = embed([" ".join(t.split()[:200]) for t in page_texts])
    prof = embed(profile)
    best = (pages @ prof.T).max(axis=1)
    top = np.sort(best)[::-1][: max(1, len(best) // 2)]
    return float(np.clip(top.mean(), 0.0, 1.0))


async def llm_verdict(material_title: str, subjects: list[str], topics: list[str], outline: list[str]) -> dict | None:
    from app.providers.registry import get_groq_services

    groq = get_groq_services()
    if not groq.configured:
        return None
    prompt = (f"STUDENT'S SUBJECTS: {', '.join(subjects) or 'none'}\nSOME SYLLABUS TOPICS: {'; '.join(topics[:60])}\n\n"
              f"MATERIAL: {material_title}\nFIRST LINES OF ITS PAGES:\n" + "\n".join(outline[:40]) + "\n\n"
              'Return JSON {"verdict": "related" | "unrelated", "subject": "the best matching subject or null", '
              '"reason": "one plain sentence for the student"}.')
    for model in (groq.tools_model, groq.reasoning_model):
        try:
            data = await groq.chat_json(model, SYSTEM, prompt, max_tokens=400, temperature=0.0)
            if data.get("verdict") in ("related", "unrelated"):
                return data
        except (ProviderError, json.JSONDecodeError, ValueError) as exc:
            logger.info("relevance check with %s failed: %s", model, exc)
    return None


async def check(db: Any, material_id: uuid.UUID) -> dict[str, Any]:
    """Decide and store the relevance of one material. Returns {status, score, reason, move_to?}."""
    material = await materials_repo.get_material(db, material_id)
    if material is None or material.get("deleted_at"):
        return {"status": "not_found"}
    if material.get("relevance_status") == "kept":
        return {"status": "kept"}  # the student already decided it belongs
    pages = [p for p in await knowledge_repo.pages_for_versions(db, [material["current_version_id"]])
             if (p.get("text") or "").strip()][:MAX_PAGES]
    if not pages:
        return {"status": "pending"}
    subjects, topics = await context_profile(db, material["context_id"])
    texts = [p["text"] for p in pages]
    score = await asyncio.to_thread(similarity_score, texts, subjects + topics)
    verdict = None
    if score >= ACCEPT:
        status, reason = "accepted", "Its pages match your subjects' syllabus topics closely."
    else:
        outline = [f"[{p['page_no']}] " + " ".join(p["text"].split()[:24]) for p in pages]
        verdict = await llm_verdict(material["title"], subjects, topics, outline)
        if verdict is not None:
            status = "accepted" if verdict["verdict"] == "related" else "quarantined"
            reason = str(verdict.get("reason") or "")[:600]
        elif score < QUARANTINE_ALONE:
            status, reason = "quarantined", "Its pages share almost nothing with your subjects' syllabus topics."
        else:
            status, reason = "accepted", "Nexora could not check this material fully; it is kept with your subjects."
    result: dict[str, Any] = {"status": status, "score": round(score, 3), "reason": reason}
    if status == "quarantined":
        result["move_to"] = await best_other_context(db, material["context_id"], texts)
    await db.update("materials", {"relevance_status": status, "relevance_score": round(score, 3),
                                  "relevance_reason": reason, "relevance_checked_at": datetime.now(UTC).isoformat()},
                    {"id": f"eq.{material_id}", "select": "id"})
    return result


async def best_other_context(db: Any, context_id: str, texts: list[str]) -> dict[str, Any] | None:
    """The student's other academic context this material fits best (only when it clearly fits)."""
    contexts = await db.select("academic_contexts", {"select": "id,title", "id": f"neq.{context_id}", "limit": "20"})
    best = None
    for ctx in contexts:
        subjects, topics = await context_profile(db, ctx["id"])
        score = await asyncio.to_thread(similarity_score, texts, subjects + topics)
        if score >= ACCEPT and (best is None or score > best["score"]):
            best = {"context_id": ctx["id"], "title": ctx.get("title"), "score": round(score, 3)}
    return best
