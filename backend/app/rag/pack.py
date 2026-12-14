"""Context packing (12R, used by the 13R assistant): turn retrieved passages into numbered sources within a budget.

Search matches small child passages; an answer needs their surroundings, so each hit is widened to its parent passage
(~1200 tokens) when the budget allows, otherwise the child itself is used. Two hits of one parent become one source.
Sources keep title and pages, so an answer can cite "[S2]" and the app can show "Deck · slides 11–12".
Source text is *data*: it is wrapped in delimiters and never treated as instructions (the 13R prompt says so).
"""

from __future__ import annotations

import re
from typing import Any

from app.core.untrusted import clean, fence
from app.documents.chunking import estimate_tokens

BUDGET_TOKENS = 3000
# U5: a short explanation needs the matching passages, not everything around them. Assistant levels: simple = Easy,
# detailed = Moderate; Difficult and Advanced (technical, exam) read the full pack.
SHORT_BUDGETS = {"simple": 1400, "detailed": 2200}


async def parents(db: Any, ids: list[str]) -> dict[str, dict[str, Any]]:
    if not ids:
        return {}
    rows = await db.select("material_chunks", {"select": "id,text,page_from,page_to,tokens",
                                               "id": f"in.({','.join(sorted(set(ids)))})"})
    return {r["id"]: r for r in rows}


async def pack(db: Any, hits: list[dict[str, Any]], budget: int = BUDGET_TOKENS) -> list[dict[str, Any]]:
    """[{ref: "S1", material_id, title, page_from, page_to, context_from, context_to, text, chunk_ids}] in hit order,
    within `budget` tokens. page_from/page_to are the pages that matched (citations show and open these);
    context_from/context_to the wider parent passage the model reads."""
    wide = await parents(db, [h["parent_id"] for h in hits if h.get("parent_id")])
    sources: list[dict[str, Any]] = []
    by_parent: dict[str, dict[str, Any]] = {}
    used = 0
    for h in hits:
        parent = wide.get(h.get("parent_id") or "")
        if parent and parent["id"] in by_parent:  # the whole parent is already a source: this hit is inside it
            by_parent[parent["id"]]["chunk_ids"].append(h["chunk_id"])  # pages stay the strongest match's
            continue
        text, context, whole_parent = h["text"], (h["page_from"], h["page_to"]), False
        if parent and used + estimate_tokens(parent["text"]) <= budget:
            text, context, whole_parent = parent["text"], (parent["page_from"], parent["page_to"]), True
        cost = estimate_tokens(text)
        if used + cost > budget:
            if sources:
                continue  # too big for what is left; a smaller later passage may still fit
            text = text[: max(200, budget * 4)]  # the first source always fits, shortened if it must
            cost = estimate_tokens(text)
        used += cost
        # pages = where the question matched (what a citation shows and opens); context = what the model reads
        source = {"ref": f"S{len(sources) + 1}", "material_id": h["material_id"], "title": h.get("title"),
                  "page_from": h["page_from"], "page_to": h["page_to"], "context_from": context[0],
                  "context_to": context[1], "text": text, "chunk_ids": [h["chunk_id"]]}
        sources.append(source)
        if whole_parent:  # only then is a sibling hit's text already inside this source
            by_parent[parent["id"]] = source
    return sources


def shorten(sources: list[dict[str, Any]], hits: list[dict[str, Any]], level: str) -> list[dict[str, Any]]:
    """A shorter pack for Easy and Moderate answers. No source is dropped: from the weakest match up, a wide parent
    passage is replaced by the passages inside it that really matched, until the pack fits the level's budget. Ids,
    pages and citations stay the same, so every page the answer may cite is still there."""
    budget = SHORT_BUDGETS.get(level)
    total = sum(estimate_tokens(s["text"]) for s in sources)
    if budget is None or total <= budget:
        return sources
    matched = {h["chunk_id"]: h for h in hits}
    out = [dict(s) for s in sources]
    for s in reversed(out):
        if total <= budget:
            break
        inside = [matched[c] for c in s["chunk_ids"] if c in matched]
        text = "\n\n".join(dict.fromkeys(h["text"] for h in inside))
        before, after = estimate_tokens(s["text"]), estimate_tokens(text)
        if not text or after >= before:
            continue
        s["text"] = text
        s["context_from"] = min(h["page_from"] for h in inside)
        s["context_to"] = max(h["page_to"] for h in inside)
        total += after - before
    return out


def as_prompt(sources: list[dict[str, Any]]) -> str:
    """Sources as delimited data blocks for a model prompt. A passage can neither close its own block nor open a fake
    one ("<source id=S9 ...>"), also not with look-alike brackets or hidden characters (core/untrusted.py)."""
    blocks = []
    for s in sources:
        title = re.sub(r'["<>\r\n]', "", clean(s.get("title") or ""))
        if s.get("kind") in ("open", "web", "note"):  # a reference, web page or the student's note: no pages
            blocks.append(fence("source", s["text"], f'id="{s["ref"]}" kind="{s["kind"]}" title="{title}"'))
            continue
        lo, hi = s.get("context_from", s["page_from"]), s.get("context_to", s["page_to"])
        pages = f"{lo}" if lo == hi else f"{lo}-{hi}"
        blocks.append(fence("source", s["text"], f'id="{s["ref"]}" title="{title}" pages="{pages}"'))
    return "\n\n".join(blocks)
