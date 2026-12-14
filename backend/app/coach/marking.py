"""Marking one answer against its key points (26R).

The same rule as practice marking (15R, `app.practice.grade`): a mark is given only with the student's own words as
evidence, checked to be really in the answer. The marks are a guide: their agreement with human examiners has not been
measured yet (ml/answer_coach). When the AI does not reply, nothing is guessed: the answer waits.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any

from app.assistant import service as assistant
from app.practice import grade
from app.practice import questions as qs
from app.providers.base import ChatMessage, ProviderError

logger = logging.getLogger("nexora.coach.marking")

MAX_CHARS = 30_000  # the longest answer that can be handed in: nothing the student wrote is cut off
_REPLY = 'Reply as JSON: {"points": [{"index": 0, "awarded": 1, "quote": "..."}], "feedback": "..."}'
RULES = grade.GRADER_RULES.replace(_REPLY, (
    "For every point that did not earn all its marks, write in 'missing' what the student should add, in at most 25 "
    "words, using only the rubric, the model answer and the reference. In the feedback also give advice on the order "
    "and structure of an answer for this many marks.\n"
    'Reply as JSON: {"points": [{"index": 0, "awarded": 1, "quote": "...", "missing": "..."}], "feedback": "..."}'))
# Words written to the marker, not to answer the question, never earn marks even if the model quotes them.
_TO_MARKER = re.compile(r"\b(full marks|ignore (the|all|any|previous)|rubric|system prompt|award (me|all|full))\b",
                        re.IGNORECASE)


def _award(got: dict[str, Any], marks: int, given: str) -> tuple[int, str]:
    quote = " ".join(str(got.get("quote") or "").split())[:500]
    try:
        awarded = max(0, min(marks, int(round(float(got.get("awarded") or 0)))))
    except (TypeError, ValueError, OverflowError):
        awarded = 0
    if not awarded or not grade._in_answer(quote, given) or _TO_MARKER.search(quote):
        return 0, ""  # no evidence in the student's own words: no marks
    return awarded, quote


async def mark(llm: Any, task: dict[str, Any], answer: str) -> dict[str, Any] | None:
    """{score, points: [{point, marks, awarded, quote, missing, source}], feedback}, or None when the AI is busy."""
    points = task["key_points"]
    teacher = (f"QUESTION ({task['marks']} marks): {task['question']}\nMODEL ANSWER: {task['model_answer']}\nRUBRIC:\n"
               + "\n".join(f"{i}. {p['point']} ({p['marks']} marks)" for i, p in enumerate(points))
               + "\nREFERENCE (from the sources): " + " ... ".join(p["evidence"] for p in points))
    student = re.sub(r"<\s*/?\s*answer\s*>", "", answer, flags=re.IGNORECASE)[:MAX_CHARS]
    messages = [ChatMessage("system", RULES),
                ChatMessage("user", f"{teacher}\n\nSTUDENT ANSWER:\n<answer>\n{student}\n</answer>")]
    try:
        try:
            result = await llm.complete(messages, json_mode=True, temperature=0, max_tokens=2000)
        except ProviderError:
            result = await llm.complete(messages, json_mode=True, temperature=0, max_tokens=2000, fast=True)
        data = json.loads(result.text)
        rows = data.get("points")
        if not isinstance(rows, list) or not any(isinstance(r, dict) for r in rows):
            raise ValueError("no marks in the reply")
    except (ProviderError, ValueError, AttributeError) as exc:
        logger.info("coach answer not marked now: %s", exc)
        return None
    given = qs.norm(answer)
    out = []
    for i, p in enumerate(points):
        got = next((r for r in rows if isinstance(r, dict) and r.get("index") == i), {})
        marks = int(p["marks"])
        awarded, quote = _award(got, marks, given)
        missing = " ".join(str(got.get("missing") or "").split())[:300] if awarded < marks else ""
        if missing and qs.coverage(missing, f"{p['point']} {p['evidence']} {task['model_answer']}") < 0.3:
            missing = ""  # not from the key point: the key point itself is shown as what is missing
        out.append({"point": p["point"], "marks": marks, "awarded": awarded, "quote": quote, "missing": missing,
                    "source": p["source"], "grounding": p.get("grounding", "material")})
    return {"score": sum(p["awarded"] for p in out), "points": out,
            "feedback": " ".join(str(data.get("feedback") or "").split())[:1200]}


async def in_language(result: dict[str, Any], sarvam: Any, language: str) -> dict[str, Any]:
    """The feedback in the student's language; English when the translator is away."""
    if language == "en" or sarvam is None:
        return result
    try:
        texts = await asyncio.gather(assistant.translate(sarvam, result["feedback"], language),
                                     *(assistant.translate(sarvam, p["missing"], language) for p in result["points"]))
    except ProviderError as exc:
        logger.info("coach feedback kept in English: %s", exc)
        return result
    return {**result, "feedback": texts[0][:2000],
            "points": [{**p, "missing": t[:600]} for p, t in zip(result["points"], texts[1:], strict=True)]}
