"""Context packing (12R, used by the 13R assistant): turn retrieved passages into numbered sources within a budget.

Search matches small child passages; an answer needs their surroundings, so each hit is widened to its parent passage
(~1200 tokens) when the budget allows, otherwise the child itself is used. Two hits of one parent become one source.
Sources keep title and pages, so an answer can cite "[S2]" and the app can show "Deck · slides 11–12".
Source text is *data*: it is wrapped in delimiters and never treated as instructions (the 13R prompt says so).
"""

from __future__ import annotations

import re
from typing import Any

from app.documents.chunking import estimate_tokens

BUDGET_TOKENS = 3000
_TAG = re.compile(r"<\s*(/?)\s*source", re.IGNORECASE)


async def parents(db: Any, ids: list[str]) -> dict[str, dict[str, Any]]:
    if not ids:
        return {}
    rows = await db.select("material_chunks", {"select": "id,text,page_from,page_to,tokens",
                                               "id": f"in.({','.join(sorted(set(ids)))})"})
    return {r["id"]: r for r in rows}


async def pack(db: Any, hits: list[dict[str, Any]], budget: int = BUDGET_TOKENS) -> list[dict[str, Any]]:
    """[{ref: "S1", material_id, title, page_from, page_to, text, chunk_ids}] in hit order, within `budget` tokens."""
    wide = await parents(db, [h["parent_id"] for h in hits if h.get("parent_id")])
    sources: list[dict[str, Any]] = []
    by_parent: dict[str, dict[str, Any]] = {}
    used = 0
    for h in hits:
        parent = wide.get(h.get("parent_id") or "")
        if parent and parent["id"] in by_parent:  # the whole parent is already a source: this hit is inside it
            by_parent[parent["id"]]["chunk_ids"].append(h["chunk_id"])
            continue
        text, pages, whole_parent = h["text"], (h["page_from"], h["page_to"]), False
        if parent and used + estimate_tokens(parent["text"]) <= budget:
            text, pages, whole_parent = parent["text"], (parent["page_from"], parent["page_to"]), True
        cost = estimate_tokens(text)
        if used + cost > budget:
            if sources:
                continue  # too big for what is left; a smaller later passage may still fit
            text = text[: max(200, budget * 4)]  # the first source always fits, shortened if it must
            cost = estimate_tokens(text)
        used += cost
        source = {"ref": f"S{len(sources) + 1}", "material_id": h["material_id"], "title": h.get("title"),
                  "page_from": pages[0], "page_to": pages[1], "text": text, "chunk_ids": [h["chunk_id"]]}
        sources.append(source)
        if whole_parent:  # only then is a sibling hit's text already inside this source
            by_parent[parent["id"]] = source
    return sources


def as_prompt(sources: list[dict[str, Any]]) -> str:
    """Sources as delimited data blocks for a model prompt."""
    blocks = []
    for s in sources:
        pages = f"{s['page_from']}" if s["page_from"] == s["page_to"] else f"{s['page_from']}-{s['page_to']}"
        # a passage can neither close its own block nor open a fake one ("<source id=S9 ...>")
        body = _TAG.sub(r"< \1source", s["text"])
        title = re.sub(r'["<>\r\n]', "", s.get("title") or "")
        blocks.append(f'<source id="{s["ref"]}" title="{title}" pages="{pages}">\n{body}\n</source>')
    return "\n\n".join(blocks)
