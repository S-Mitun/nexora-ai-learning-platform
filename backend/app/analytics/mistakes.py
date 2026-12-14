"""Mistake patterns and misconception repair (21R, feature 6). Pure counting: no AI decides what a student "thinks".

Patterns: which topics, kinds of question, levels and wrong options keep going wrong. A group "stands out" only when
its share of wrong answers is clearly above the student's share everywhere else (larger than chance would make it).

A repeated wrong idea: two or more wrong answers that the SAME passage corrects. Every practice question carries the
sentence that proves its answer (checked word for word against the page when the question was made), so wrong answers
are grouped by the page they were written from. The student sees their own wrong answers next to that passage. An idea
counts as repaired after two right answers in a row on the same passage.
"""

from __future__ import annotations

import math
from collections import Counter, defaultdict
from typing import Any

from app.analytics.progress import Z
from app.mastery.topic import LEVELS, is_blank
from app.practice.questions import norm

QUESTION = "id,context_id,subject_id,topic_id,type,level,stem,data,answer,explanation,sources,grounding"
REPEATED = 2  # wrong answers that make a pattern
REPAIRED = 2  # right answers in a row on the passage that end it
MIN_ASKED = 5  # answers a group needs before its share is judged


def is_wrong(answer: dict[str, Any]) -> bool:
    return answer.get("correct") is False


def stands_out(wrong: int, asked: int, others_wrong: int, others: int) -> bool:
    if asked < MIN_ASKED or others < MIN_ASKED or wrong < REPEATED:
        return False
    pooled = (wrong + others_wrong) / (asked + others)
    spread = math.sqrt(pooled * (1 - pooled) * (1 / asked + 1 / others))
    return wrong / asked - others_wrong / others > Z * spread


def _option(question: dict[str, Any], option_id: Any) -> str | None:
    return next((o["text"] for o in (question.get("data") or {}).get("options") or [] if o["id"] == str(option_id)),
                None)


def _picked(response: Any) -> list[str]:
    return [str(x) for x in (response if isinstance(response, list) else [response]) if x not in (None, "")]


def wrong_options(question: dict[str, Any], response: Any) -> list[str]:
    """Texts of the options the student picked although they are wrong."""
    if question["type"] not in ("single", "multi"):
        return []
    right = set((question.get("answer") or {}).get("correct") or [])
    return [text for i in _picked(response) if i not in right and (text := _option(question, i))]


def said(question: dict[str, Any], response: Any) -> str:
    """The student's answer in words ("true" and "false" stay codes: the page translates them)."""
    kind, data = question["type"], question.get("data") or {}
    if kind in ("single", "multi"):
        return " · ".join(t for i in _picked(response) if (t := _option(question, i)))
    if kind == "true_false":
        return str(response).lower()
    if kind == "matching" and isinstance(response, dict):
        left = {str(x["id"]): x["text"] for x in data.get("left") or []}
        right = {str(x["id"]): x["text"] for x in data.get("right") or []}
        return " · ".join(f"{left[k]}: {right[str(v)]}" for k, v in response.items() if k in left and str(v) in right)
    if kind == "ordering" and isinstance(response, list):
        items = {str(x["id"]): x["text"] for x in data.get("items") or []}
        return " → ".join(items[str(i)] for i in response if str(i) in items)
    text = " ".join(str(response).split())
    unit = f" {data['unit']}" if kind == "numerical" and data.get("unit") else ""
    return (text[:400] + "…" if len(text) > 400 else text) + unit


def right_answer(question: dict[str, Any]) -> str:
    kind, key = question["type"], question.get("answer") or {}
    if kind in ("single", "multi"):
        return said(question, key.get("correct") or [])
    if kind == "true_false":
        return str(key.get("value")).lower()
    if kind == "fill_blank":
        return str((key.get("accepted") or [""])[0])
    if kind == "matching":
        return said(question, key.get("pairs") or {})
    if kind == "ordering":
        return said(question, key.get("order") or [])
    if kind == "numerical":
        return said(question, f"{float(key['value']):g}") if key.get("value") is not None else ""
    return said(question, key.get("model") or "")


def passage_key(question: dict[str, Any]) -> str:
    s = (question.get("sources") or [{}])[0]
    if s.get("material_id"):
        return f"{s['material_id']}:{s.get('page_from') or 0}"
    return f"url:{s['url']}" if s.get("url") else f"q:{question['id']}"


def passage(question: dict[str, Any]) -> dict[str, Any]:
    """The words that correct the idea, and where they are."""
    s = (question.get("sources") or [{}])[0]
    return {"quote": (question.get("answer") or {}).get("evidence") or s.get("snippet") or "",
            "title": s.get("title"), "material_id": s.get("material_id"), "page_from": s.get("page_from"),
            "page_to": s.get("page_to"), "url": s.get("url"), "license": s.get("license"),
            "grounding": question.get("grounding")}


def _groups(pairs: list[tuple[dict[str, Any], dict[str, Any]]], field: str) -> list[dict[str, Any]]:
    asked: Counter[str] = Counter()
    wrong: Counter[str] = Counter()
    for q, a in pairs:
        if q.get(field):
            asked[q[field]] += 1
            wrong[q[field]] += is_wrong(a)
    n, bad = sum(asked.values()), sum(wrong.values())
    rows = [{"key": k, "asked": asked[k], "wrong": wrong[k],
             "stands_out": stands_out(wrong[k], asked[k], bad - wrong[k], n - asked[k])} for k in asked]
    if field == "level":
        return sorted(rows, key=lambda r: LEVELS.index(r["key"]))
    return sorted(rows, key=lambda r: (not r["stands_out"], -r["wrong"], r["asked"], r["key"]))


def ideas(pairs: list[tuple[dict[str, Any], dict[str, Any]]]) -> list[dict[str, Any]]:
    """Repeated wrong ideas, newest first; `pairs` oldest first."""
    by_passage: dict[str, list[tuple[dict[str, Any], dict[str, Any]]]] = defaultdict(list)
    for q, a in pairs:
        by_passage[passage_key(q)].append((q, a))
    out = []
    for key, mine in by_passage.items():
        bad = [(q, a) for q, a in mine if is_wrong(a)]
        if len(bad) < REPEATED:
            continue
        since = next((i for i, (_, a) in enumerate(reversed(mine)) if is_wrong(a)), 0)  # right answers since then
        last = bad[-1][0]
        shown: dict[tuple[str, str], dict[str, Any]] = {}
        for q, a in reversed(bad):  # the same wrong answer to the same question is shown once, with how often
            entry = shown.setdefault((q["id"], said(q, a["response"])), {
                "question_id": q["id"], "type": q["type"], "level": q["level"], "stem": q["stem"],
                "said": said(q, a["response"]), "right": right_answer(q), "explanation": q.get("explanation") or "",
                "at": a["graded_at"], "times": 0})
            entry["times"] += 1
        out.append({"key": key, "topic_id": last.get("topic_id"), "subject_id": last.get("subject_id"),
                    "question_id": last["id"], "level": last["level"], "times": len(bad), "asked": len(mine),
                    "repaired": since >= REPAIRED, "last_at": bad[-1][1]["graded_at"], "passage": passage(last),
                    "wrong": list(shown.values())[:5]})
    return sorted(out, key=lambda i: (i["repaired"], -i["times"], i["last_at"]))


def patterns(questions: list[dict[str, Any]], answers: list[dict[str, Any]]) -> dict[str, Any]:
    """Answers oldest first. An answer left empty is no mistake: it shows nothing about a wrong idea."""
    by_id = {q["id"]: q for q in questions}
    pairs = [(by_id[a["question_id"]], a) for a in answers
             if a["question_id"] in by_id and a.get("score") is not None and not is_blank(a.get("response"))]
    picked: dict[str, dict[str, Any]] = {}
    for q, a in pairs:
        for text in wrong_options(q, a["response"]):
            entry = picked.setdefault(norm(text) or text, {"text": text, "times": 0, "questions": set(),
                                                           "topic_id": q.get("topic_id")})
            entry["times"] += 1
            entry["questions"].add(q["id"])
    options = sorted(({**v, "questions": len(v["questions"])} for v in picked.values() if v["times"] >= REPEATED),
                     key=lambda o: (-o["questions"], -o["times"], o["text"]))
    return {"answers": len(pairs), "wrong": sum(is_wrong(a) for _, a in pairs),
            "by_topic": [g for g in _groups(pairs, "topic_id") if g["wrong"] >= REPEATED][:12],
            "by_type": _groups(pairs, "type"), "by_level": _groups(pairs, "level"),
            "wrong_options": options[:10], "ideas": ideas(pairs)[:12]}


def repair_focus(question: dict[str, Any]) -> str:
    """What the new questions are about: the idea the passage explains, as plain words for the search."""
    return " ".join(f"{question['stem']} {passage(question)['quote']}".split())[:400]
