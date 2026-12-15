"""Building AI maps and the concept panel (19R): the database and AI side around `graph` and `extract`."""

from __future__ import annotations

import asyncio
import logging
import re
import uuid
from typing import Any

from app.maps import extract, repo
from app.maps import graph as g
from app.practice import generate as practice_gen
from app.practice import questions as qs
from app.practice import sections
from app.repositories import knowledge as knowledge_repo

logger = logging.getLogger("nexora.maps")
LANGUAGE = {"en": "en-IN", "ta": "ta-IN", "te": "te-IN"}


def _topic_of_chunk(hits: list[dict[str, Any]]) -> dict[str, str]:
    """Passage → the topic its page is linked to (confirmed links first)."""
    out = {}
    for h in hits:
        topics = (h.get("confirmed_topic_ids") or []) + (h.get("topic_ids") or [])
        if topics:
            out[h["chunk_id"]] = topics[0]
    return out


async def _papers(db: Any, topic_id: str | None) -> list[dict[str, Any]]:
    """Research papers the Advanced article of this topic already found (arXiv, kept 14 days); none is made up."""
    if not topic_id:
        return []
    try:
        cached = await knowledge_repo.get_sources(db, uuid.UUID(topic_id))
    except ValueError:
        return []
    return [p for p in (cached or {}).get("papers") or [] if p.get("title") and p.get("url")][:5]


async def build(db: Any, *, place: dict[str, Any], tree: dict[str, Any], level: str, llm: Any,
                groq: Any) -> dict[str, Any]:
    """{graph, report, grounding, prerequisites}: the syllabus part always; key phrases and checked relations from the
    passages when there are any and the AI is reachable (the report says what happened)."""
    ordered = g.sequence(tree["units"], tree["topics"])
    nodes, edges, root = g.syllabus_part(scope=place["scope"], subject=tree, units=tree["units"],
                                         topics=tree["topics"], unit_id=place["unit_id"], topic_id=place["topic_id"],
                                         level=level)
    report: dict[str, Any] = {"level": level, "passages": 0, "asked": 0, "kept": 0, "rejected": {}, "ai": "not_used",
                              "level_match": "unknown"}
    sources: list[dict[str, Any]] = []
    hits: list[dict[str, Any]] = []
    grounding = "syllabus"
    try:
        got = await practice_gen.gather_sources(db, about=place["about"], level=level, topic_id=place["topic_id"],
                                                subject_id=place["subject_id"], groq=groq, section=1)
        sources, hits, grounding = got["sources"], got["hits"], got["grounding"]
        report["level_match"] = got["level_match"]
    except practice_gen.NotEnoughMaterial:
        report["ai"] = "no_passages"
    report["passages"] = len(sources)
    found: dict[str, Any] = {"relations": [], "rejected": {}, "asked": 0}
    if sources and llm is not None:
        names = [n["label"] for n in nodes if n["type"] == "topic"]
        found = await extract.relations(llm, sources=sources, about=place["about"], topics=names,
                                        limit=min(30, g.LEVEL_SHAPE[level]["concepts"] + 6))
        report["ai"] = "used"
    elif sources:
        report["ai"] = "not_configured"
    report.update(asked=found["asked"], kept=len(found["relations"]), rejected=found["rejected"])
    phrases = g.key_phrases(sources, {g.key(n["label"]) for n in nodes}, g.LEVEL_SHAPE[level]["phrases"])
    graph = g.assemble(nodes, edges, root, relations=found["relations"], phrases=phrases, level=level,
                       topic_of_chunk=_topic_of_chunk(hits))
    if level == "advanced" and place["topic_id"]:
        for p in await _papers(db, place["topic_id"]):
            node = g.make_node(p["title"], "paper", "research", node_id="p-" + g.concept_id(p["title"])[2:],
                               url=p["url"])
            graph["nodes"].append(node)
            graph["edges"].append(g.make_edge(node["id"], root, "research", "research"))
    return {"graph": graph, "report": report, "grounding": grounding, "ordered": ordered,
            "prerequisites": extract.topic_prerequisites(found["relations"], ordered)}


def add_topic_order(graph: dict[str, Any], links: list[dict[str, Any]]) -> None:
    """Draw "learn this first" between the syllabus topics of a map (Difficult and Advanced maps)."""
    here = {n.get("ref_id"): n["id"] for n in graph["nodes"] if n["type"] == "topic"}
    have = {e["id"] for e in graph["edges"]}
    for p in links:
        a, b = here.get(p["needs_topic_id"]), here.get(p["topic_id"])
        if not a or not b or len(graph["edges"]) >= g.MAX_EDGES:
            continue
        edge = g.make_edge(a, b, "prerequisite", "ai" if p.get("evidence") else
                           "mine" if p["status"] == "confirmed" else "syllabus", confidence=p["confidence"])
        if p.get("evidence"):
            edge["evidence"] = p["evidence"][:3]
        if edge["id"] not in have:
            graph["edges"].append(edge)
            have.add(edge["id"])


async def store_found(db: Any, context_id: str, subject_id: str, found: list[dict[str, Any]],
                      stored: list[dict[str, Any]]) -> int:
    """Keep newly quoted prerequisites; a pair the student has decided (or its opposite) is never changed."""
    decided = {(s["topic_id"], s["needs_topic_id"]) for s in stored if s["status"] != "suggested"}
    rows = [{**f, "context_id": context_id, "subject_id": subject_id} for f in found
            if (f["topic_id"], f["needs_topic_id"]) not in decided
            and (f["needs_topic_id"], f["topic_id"]) not in decided]
    await repo.save_prerequisites(db, rows)
    return len(rows)


# ----------------------------------------------------------------- "More about this" on one node
async def expand(db: Any, *, label: str, topic_id: str | None, subject_id: str, about: str, level: str, llm: Any,
                 groq: Any) -> dict[str, Any]:
    """Ideas tied to one node, only from the student's own files: {nodes, edges, rejected}. Nothing is saved here."""
    got = await practice_gen.gather_sources(db, about=f"{label}, {about}", level=level, topic_id=topic_id,
                                            subject_id=subject_id, groq=groq, section=2)
    sources = [s for s in got["sources"] if s.get("material_id")]
    if not sources:
        raise practice_gen.NotEnoughMaterial(label)
    found = await extract.relations(llm, sources=sources, about=label, topics=[label], limit=12)
    centre = g.key(label)
    near = [r for r in found["relations"] if centre in (g.key(r["from"]), g.key(r["to"]))]
    nodes: dict[str, dict[str, Any]] = {}
    edges = []
    for r in near[:10]:
        other = r["to"] if g.key(r["from"]) == centre else r["from"]
        node = g.make_node(other, "concept", "ai", evidence=[r["evidence"]])
        nodes.setdefault(node["id"], node)
        ends = ("@", node["id"]) if g.key(r["from"]) == centre else (node["id"], "@")  # "@": the node being expanded
        edges.append({"source": ends[0], "target": ends[1], "kind": r["kind"], "origin": "ai",
                      "confidence": r["confidence"], "evidence": [r["evidence"]]})
    return {"nodes": list(nodes.values()), "edges": edges, "rejected": found["rejected"]}


async def trusted_proofs(db: Any, graph: dict[str, Any],
                         stored: dict[g.Proof, dict[str, Any]]) -> dict[g.Proof, dict[str, Any]]:
    """Evidence that may stay in a saved map: what was stored before, and new pieces whose quote is found again in the
    student's own passage. Anything else is dropped by graph.clean."""
    trusted = dict(stored)
    new = {k: p for k, p in g.proofs_in(graph).items() if k not in trusted and p.get("chunk_ids") and not p.get("url")}
    ids = [c for _, cs in new for c in cs]
    valid = []
    for c in ids:
        try:
            valid.append(str(uuid.UUID(c)))
        except ValueError:
            continue
    passages = await repo.chunks(db, valid[:400])
    for k, p in new.items():
        for c in k[1]:
            row = passages.get(c)
            if row and (qs.quoted_in(p.get("quote") or "", row["wide"]) or qs.quoted_in(p.get("quote") or "",
                                                                                        row["text"])):
                trusted[k] = {"quote": " ".join(str(p["quote"]).split())[:600], "chunk_ids": list(k[1])[:8],
                              "title": str(p.get("title") or "")[:200] or None, "material_id": row["material_id"],
                              "page_from": row["page_from"], "page_to": row["page_to"]}
                break
    return trusted


# ----------------------------------------------------------------- the concept panel
def explain_from_article(content: dict[str, Any] | None, label: str, *, whole: bool) -> dict[str, Any] | None:
    """What the topic's article says about this idea: its key-term definition, else the part about it, else (for the
    topic itself) the summary → {text, sources, from: definition | part | summary}."""
    if not content:
        return None
    want = g.key(label)
    if whole:
        return {"text": content.get("summary") or "", "sources": [], "from": "summary"} if content.get("summary") \
            else None
    for k in content.get("key_terms") or []:
        if g.key(k.get("term")) == want and k.get("definition"):
            return {"text": k["definition"], "sources": k.get("sources") or [], "from": "definition"}
    blocks = [*(content.get("parts") or []), *(content.get("sections") or [])]
    for b in blocks:
        if want and want in g.key(b.get("title")):
            return {"text": b.get("markdown") or "", "sources": b.get("sources") or [], "from": "part"}
    for b in blocks:
        for paragraph in re.split(r"\n\s*\n", b.get("markdown") or ""):
            if want and f" {want} " in f" {' '.join(g.name_words(paragraph))} ":
                return {"text": paragraph, "sources": b.get("sources") or [], "from": "part"}
    return None


async def concept(db: Any, *, context_id: str, topic_id: str | None, label: str, language: str,
                  level: str) -> dict[str, Any]:
    """Everything the student has about one idea: the article's words on it, notes, pages, questions and cards."""
    words = [w for w in qs.norm(label).split() if len(w) > 2][:4]

    async def article() -> dict[str, Any] | None:
        if not topic_id:
            return None
        rows = await db.select("topic_articles", {"select": "language,level,content,sources,status",
                                                  "topic_id": f"eq.{topic_id}", "status": "eq.ready"})
        if not rows:
            return None
        want = LANGUAGE.get(language, "en-IN")
        return min(rows, key=lambda r: (r["language"] != want, r["language"] != "en-IN", r["level"] != level,
                                        r["level"] != "moderate"))

    async def notes() -> list[dict[str, Any]]:
        params = {"select": "id,title,body,topic_id,updated_at", "context_id": f"eq.{context_id}",
                  "order": "updated_at.desc", "limit": "300"}
        rows = await db.select("notes", params)
        key = g.key(label)
        near = [n for n in rows if (topic_id and n.get("topic_id") == topic_id)
                or (key and f" {key} " in f" {' '.join(g.name_words(n['title']))} ")
                or (words and f" {key} " in f" {' '.join(g.name_words((n.get('body') or '')[:6000]))} ")]
        return [{"id": n["id"], "title": n["title"]} for n in near[:6]]

    async def pages() -> list[dict[str, Any]]:
        if not topic_id:
            return []
        rows = await db.select("material_topic_mappings", {
            "select": "material_id,location_from,location_to,status,materials(title,deleted_at)",
            "topic_id": f"eq.{topic_id}", "status": "in.(verified,suggested)"})
        return [{"material_id": r["material_id"], "title": (r.get("materials") or {}).get("title"),
                 "page_from": r.get("location_from"), "page_to": r.get("location_to"),
                 "confirmed": r["status"] == "verified"}
                for r in rows if not (r.get("materials") or {}).get("deleted_at")][:8]

    async def count(table: str) -> int:
        if not topic_id:
            return 0
        params = {"select": "id", "context_id": f"eq.{context_id}", "topic_id": f"eq.{topic_id}", "limit": "500"}
        if table == "revision_cards":  # the map is Section 1: cards from the student's files are not counted
            return len(await sections.filtered(lambda p: db.select(table, p), params, 1, table))
        return len(await db.select(table, params))

    topic = await db.select_one("syllabus_topics", {"select": "id,title,syllabus_versions(subject_id)",
                                                    "id": f"eq.{topic_id}"}) if topic_id else None
    art, found_notes, found_pages, questions, cards = await asyncio.gather(
        article(), notes(), pages(), count("practice_questions"), count("revision_cards"))
    whole = bool(topic) and g.key((topic or {}).get("title")) == g.key(label)
    text = explain_from_article((art or {}).get("content"), label, whole=whole)
    if text and art:
        by_ref = {s.get("id"): s for s in art.get("sources") or []}
        text = {**text, "level": art["level"], "language": art["language"],
                "sources": [{"id": i, "title": by_ref[i].get("title"), "material_id": by_ref[i].get("material_id"),
                             "page": by_ref[i].get("page"), "url": by_ref[i].get("url")}
                            for i in text["sources"] if i in by_ref][:6]}
    return {"topic": {"id": topic["id"], "title": topic["title"],
                      "subject_id": (topic.get("syllabus_versions") or {}).get("subject_id")} if topic else None,
            "explanation": text, "has_article": art is not None, "notes": found_notes, "pages": found_pages,
            "practice_questions": questions, "revision_cards": cards}
