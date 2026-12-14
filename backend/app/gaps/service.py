"""Collects the facts of one subject for the Gap Map and asks the rules (rules.py). No AI, reads only."""

from __future__ import annotations

import asyncio
from collections import Counter, defaultdict
from datetime import datetime
from typing import Any

from app.analytics import load
from app.gaps import rules
from app.gaps.rules import Gap, Try
from app.mastery import bkt, evidence
from app.mastery import topic as mastery
from app.practice.generate import syllabus_materials
from app.practice.grade import PASS
from app.revision import srs


def tries_by_topic(questions: list[dict[str, Any]], answers: list[dict[str, Any]], parents: dict[str, str],
                   ) -> dict[str, list[Try]]:
    """Every counted answer (the same rules as mastery: nothing empty, no repeat within a day) per topic."""
    by_id = {q["id"]: q for q in questions if q.get("topic_id")}
    out: dict[str, list[Try]] = defaultdict(list)
    for a in mastery.counted(answers):
        q = by_id.get(a["question_id"])
        if q is None:
            continue
        one = Try(at=srs.parse(a["graded_at"]), right=float(a["score"]) >= PASS,
                  alone=(a.get("help") or "none") == "none", question=q["id"], sure=a.get("sure"),
                  chance=bkt.blind_chance(q.get("type") or "", {"options": q.get("options") or []}),
                  mistake=a.get("mistake"), test=a.get("set_id"))
        topic_id = q["topic_id"]
        for t in {topic_id, parents.get(topic_id) or topic_id}:
            out[t].append(one)
    return out


def due_by_topic(cards: list[dict[str, Any]], parents: dict[str, str], now: datetime) -> Counter[str]:
    out: Counter[str] = Counter()
    for c in cards:
        due = srs.parse(c.get("due")) if c.get("due") else None
        if c.get("topic_id") and not c.get("suspended") and (c.get("reps") or 0) >= 1 and due and due <= now:
            for t in {c["topic_id"], parents.get(c["topic_id"]) or c["topic_id"]}:
                out[t] += 1
    return out


def can_act(gap: Gap, now: datetime) -> bool:
    """Is there something to do today? A topic that is only waiting for its later check is not next."""
    return gap.next != "none" and not (gap.reason == "checking" and gap.check_from and gap.check_from > now)


def _public(topic: dict[str, Any], gap: Gap, known: mastery.TopicMastery | None) -> dict[str, Any]:
    return {"id": topic["id"], "title": topic["title"], "status": topic["status"], "reason": gap.reason,
            "next": gap.next, "facts": gap.facts, "alone": gap.alone, "helped": gap.helped,
            "check_from": gap.check_from.isoformat() if gap.check_from else None,
            "word": known.word if known else None}


async def gap_map(db: Any, context_id: str, subject_id: str, now: datetime) -> dict[str, Any] | None:
    """The whole map of one subject; None when the subject is not in this course."""
    course, (questions, answers), cards = await asyncio.gather(
        load.course(db, context_id, subject_id), evidence.read(db, context_id, subject_id),
        load.cards(db, context_id, subject_id))
    if not course:
        return None
    subject = course[0]
    parents = {t["id"]: t["parent_id"] for t in subject["topics"] if t.get("parent_id")}
    links = await load.links(db, [t["id"] for t in subject["topics"]])
    outlines = await syllabus_materials(db, {r["material_id"] for r in links})  # a syllabus is not a note
    files: dict[str, set[str]] = defaultdict(set)
    for r in links:
        if r["material_id"] not in outlines:
            for t in {r["topic_id"], parents.get(r["topic_id"]) or r["topic_id"]}:
                files[t].add(r["material_id"])
    known = await asyncio.to_thread(mastery.build, questions, evidence.alone(answers), mastery.recalls_of(cards, now),
                                    parents)
    tries, due = tries_by_topic(questions, answers, parents), due_by_topic(cards, parents, now)

    units, ranked, counts = [], [], Counter()
    for unit in subject["units"]:
        rows = []
        for topic in (t for t in subject["topics"] if t["unit_id"] == unit["id"] and t["id"] not in parents):
            m = known.get(topic["id"])
            gap = rules.judge(rules.Topic(files=len(files[topic["id"]]), cards_due=due[topic["id"]],
                                          tries=tries.get(topic["id"], []), word=m.word if m else "few"), now)
            rows.append(_public(topic, gap, m))
            counts[gap.reason] += 1
            if can_act(gap, now):
                ranked.append((rules.order(gap), len(ranked), topic["id"]))
        units.append({"id": unit["id"], "number": unit["number"], "title": unit["title"], "topics": rows})
    every = [t for u in units for t in u["topics"]]
    total = {side: {k: sum(t[side].get(k, 0) for t in every) for k in ("answers", "right")}
             for side in ("alone", "helped")}
    about = {"id": subject["id"], "name": subject["name"], "has_syllabus": subject["version_id"] is not None}
    return {"subject": about,
            "units": units, "topics": len(every), "counts": dict(counts), **total,
            "next": min(ranked)[2] if ranked else None,
            "rules": {"min_answers": rules.MIN_ANSWERS, "fix_days": rules.FIX_DAYS}}
