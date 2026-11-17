"""Topic knowledge view — everything Nexora knows about one syllabus topic, with the reason for every link.

This is the first layer of the knowledge base: a deterministic, explainable inference over the student's own
syllabus and materials. Each related item says *why* it is related (the shared terms), so nothing is a black box:

* where to study it    — materials mapped to the topic (page/slide ranges, confirmed vs. waiting for review)
* what it supports     — course outcomes and lab experiments that share the topic's key terms
* what to use / read   — tools of the unit and course, textbooks, reference books, web resources
* learning sequence    — previous / next topic in the unit, sibling topics, subtopics
* gaps                 — e.g. "no confirmed material yet"

Later stages add evidence on top of the same view: extracted text and outlines (09R), automatic mapping (10R),
passages retrieved from the materials (11R–12R) and cited AI explanations (13R).
"""

from __future__ import annotations

import re
from typing import Any

from app.services.curriculum import by_kind

STOP = {
    "a",
    "an",
    "and",
    "the",
    "of",
    "to",
    "in",
    "on",
    "for",
    "with",
    "by",
    "as",
    "at",
    "or",
    "its",
    "their",
    "is",
    "are",
    "using",
    "use",
    "based",
    "into",
    "from",
    "such",
    "like",
    "including",
    "via",
    "per",
    "vs",
    "versus",
    "etc",
    "introduction",
    "basics",
    "basic",
    "concepts",
    "concept",
    "overview",
    "fundamentals",
    "fundamental",
    "types",
    "type",
    "understand",
    "apply",
    "analyze",
    "analyse",
    "evaluate",
    "create",
    "remember",
    "learn",
    "explain",
    "describe",
    "students",
    "student",
    "ability",
    "able",
    "course",
    "unit",
    "various",
    "different",
    "appropriate",
    "suitable",
    "techniques",
    "technique",
    "methods",
    "method",
    "problems",
    "problem",
    "solutions",
    "solution",
    "implementation",
    "implement",
    "develop",
    "design",
    "using",
    "simple",
    "real",
    "world",
    "applications",
    "application",
    "systems",
}


def _stem(word: str) -> str:
    for suffix in ("ations", "ation", "ings", "ing", "ies", "es", "s"):
        if word.endswith(suffix) and len(word) - len(suffix) >= 4:
            return word[: -len(suffix)] + ("y" if suffix == "ies" else "")
    return word


def terms(text: str) -> dict[str, str]:
    """Significant terms of a text: stem → a readable form. Acronyms (BFS, SQL, CNN) always count."""
    out: dict[str, str] = {}
    for raw in re.findall(r"[A-Za-z][A-Za-z0-9+#*\-]*", text):
        for part in raw.split("-"):
            low = part.lower().strip("*")
            if not low or low in STOP:
                continue
            if len(low) < 3 and not part.isupper():
                continue
            out.setdefault(_stem(low), low if not part.isupper() else part)
    return out


def related(subject_terms: dict[str, str], candidates: list[tuple[Any, str]], limit: int = 6) -> list[dict[str, Any]]:
    """Rank candidate texts by shared terms; every result carries the shared terms as its explanation."""
    scored = []
    for payload, text in candidates:
        shared = [subject_terms[k] for k in terms(text) if k in subject_terms]
        if shared:
            scored.append((len(shared), payload, sorted(set(shared))))
    scored.sort(key=lambda x: -x[0])
    return [{"item": payload, "because": shared} for _, payload, shared in scored[:limit]]


def topic_knowledge(
    *,
    topic_id: str,
    subject: dict[str, Any],
    version: dict[str, Any],
    units: list[dict[str, Any]],
    topics: list[dict[str, Any]],
    outcomes: list[dict[str, Any]],
    items: list[dict[str, Any]],
    mappings: list[dict[str, Any]],
) -> dict[str, Any]:
    by_id = {t["id"]: t for t in topics}
    topic = by_id[topic_id]
    parent = by_id.get(topic.get("parent_id") or "")
    main = parent or topic  # a subtopic is shown in the context of its topic
    unit = next(u for u in units if u["id"] == main["unit_id"])
    siblings = sorted(
        (t for t in topics if t["unit_id"] == unit["id"] and not t.get("parent_id")), key=lambda t: t["position"]
    )
    index = next(i for i, t in enumerate(siblings) if t["id"] == main["id"])
    subtopics = sorted((t for t in topics if t.get("parent_id") == main["id"]), key=lambda t: t["position"])
    progress = topic.get("topic_progress") or []

    focus_text = " ".join([topic["title"], *(s["title"] for s in subtopics)] + ([parent["title"]] if parent else []))
    topic_terms = terms(focus_text)
    unit_terms = terms(unit["title"])

    def ranked(candidates: list[tuple[Any, str]]) -> tuple[list[dict[str, Any]], str]:
        found = related(topic_terms, candidates)
        if found:
            return found, "topic"
        return related(unit_terms, candidates), "unit"

    outcome_links, outcome_basis = ranked([(o, o["description"]) for o in outcomes])
    practicals = [i for i in items if i["kind"] == "practical"]
    practical_links, practical_basis = ranked([(p, p["text"]) for p in practicals])

    materials = []
    for m in mappings:
        owner = m.get("materials") or {}
        if owner.get("deleted_at"):
            continue
        materials.append(
            {
                "mapping_id": m["id"],
                "material_id": m["material_id"],
                "title": owner.get("title"),
                "kind": owner.get("kind"),
                "status": m["status"],
                "method": m.get("method"),
                "confidence": m.get("confidence"),
                "location_kind": m["location_kind"],
                "location_from": m.get("location_from"),
                "location_to": m.get("location_to"),
                "reason": m.get("reason"),
                "strength": m.get("strength"),
                "evidence": m.get("evidence") or [],
            }
        )
    strength_rank = {"teaches": 0, "covers_part": 1, "mentions": 2, None: 3}
    materials.sort(key=lambda x: (x["status"] != "verified", strength_rank.get(x["strength"], 3), x["title"] or ""))

    def brief(t: dict[str, Any] | None) -> dict[str, Any] | None:
        return {"id": t["id"], "title": t["title"]} if t else None

    gaps = []
    if not any(m["status"] == "verified" for m in materials):
        gaps.append("no_confirmed_material")
    if not outcome_links:
        gaps.append("no_outcome_link")

    return {
        "topic": {
            "id": topic["id"],
            "title": topic["title"],
            "status": progress[0]["status"] if progress else "not_started",
            "is_subtopic": parent is not None,
        },
        "parent": brief(parent),
        "subtopics": [brief(s) for s in subtopics],
        "unit": {
            "id": unit["id"],
            "number": unit["number"],
            "title": unit["title"],
            "hours": unit.get("hours"),
            "tools": unit.get("tools") or [],
            "topic_count": len(siblings),
        },
        "subject": {"id": subject["id"], "name": subject["name"], "code": subject.get("code")},
        "syllabus": {
            "version_id": version["id"],
            "version_no": version["version_no"],
            "is_active": version["is_active"],
            "regulation": version.get("regulation"),
            "course_code": version.get("course_code"),
        },
        "sequence": {
            "previous": brief(siblings[index - 1]) if index > 0 else None,
            "next": brief(siblings[index + 1]) if index + 1 < len(siblings) else None,
            "position": index + 1,
            "siblings": [brief(s) for s in siblings],
        },
        "key_terms": sorted(set(topic_terms.values())),
        "materials": materials,
        "outcomes": [
            {
                "code": x["item"]["code"],
                "description": x["item"]["description"],
                "level": x["item"].get("level"),
                "because": x["because"],
            }
            for x in outcome_links
        ],
        "outcomes_basis": outcome_basis,
        "practicals": [{"text": x["item"]["text"], "because": x["because"]} for x in practical_links],
        "practicals_basis": practical_basis,
        "tools": sorted({*(unit.get("tools") or []), *(i["text"] for i in items if i["kind"] == "tool")}),
        "books": [
            {"kind": i["kind"], "text": i["text"]} for kind in ("textbook", "reference") for i in by_kind(items, kind)
        ],
        "web": [{"text": i["text"], "url": i.get("url")} for i in items if i["kind"] == "web"],
        "gaps": gaps,
        "ai_explanation": None,  # cited explanation from the student's materials arrives with RAG (12R–13R)
    }
