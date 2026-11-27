"""Index a material version for search (11R): split → tag topics → embed.

* **Split** — the layout Nexora read in 09R (headings, paragraphs, lists, tables, picture text, speaker notes, with
  their section path) becomes parent passages (~1200 tokens) and child passages (~300 tokens) — see
  app/documents/chunking.py.
* **Tag** — every passage inherits the syllabus topics whose linked pages it overlaps. Confirmed links go into
  `verified_topic_ids` as well, so search can trust them more than suggestions.
* **Embed** — child passages get a vector in the active embedding space. A passage whose exact text was embedded before
  (an unchanged page in a new version, a re-read) reuses that vector instead of calling the model again.

Only the current version is kept searchable; older versions' passages are removed.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any

from app.documents import chunking
from app.vectors import spaces

logger = logging.getLogger("nexora.vectors")
EMBED_BATCH = 100
SHA_BATCH = 80


async def _noop(*_: Any, **__: Any) -> None:
    return None


async def request_index(db: Any, material_id: str) -> None:
    """Queue (re)building the material's passages — after reading, or when a sweep finds a file without them."""
    from app.worker import queue

    await queue.enqueue(db, "index_material", {"material_id": str(material_id)}, dedupe=f"index:{material_id}")


async def request_retag(db: Any, material_id: str) -> None:
    """Links changed (suggested, confirmed, rejected, removed, moved subject): passages learn their topics again."""
    from app.worker import queue

    # one job key per material: index and re-tag never run at the same time (they would delete / insert the same
    # passages); a request made while a job runs is caught by that job's own "did anything change?" check
    await queue.enqueue(db, "index_material", {"material_id": str(material_id), "retag": True},
                        dedupe=f"index:{material_id}")


async def flagged_pages(db: Any, version_id: str) -> set[int]:
    """Pages the 09R safety check found instructions to an AI on — their passages are never returned by search."""
    from app.documents.analyse import INJECTION_FLAG

    rows = await db.select_all("material_pages", {"select": "page_no", "material_version_id": f"eq.{version_id}",
                                                  "injection_score": f"gte.{INJECTION_FLAG}", "order": "page_no"})
    return {r["page_no"] for r in rows}


async def units(db: Any, version_id: str) -> list[tuple[int, list[str], str]]:
    """(page, section path, text) in reading order — from the layout, or the plain page text for older readings."""
    elements = await db.select_all("document_elements", {
        "select": "page_no,seq,kind,text,section_path", "material_version_id": f"eq.{version_id}",
        "order": "page_no,seq"})
    if elements:
        return [(e["page_no"], list(e.get("section_path") or []), e["text"]) for e in elements if e.get("text")]
    pages = await db.select_all("material_pages", {
        "select": "page_no,text", "material_version_id": f"eq.{version_id}", "order": "page_no"})
    return [(p["page_no"], [], p["text"]) for p in pages if (p.get("text") or "").strip()]


def topic_tags(page_from: int, page_to: int, links: list[dict[str, Any]]) -> tuple[list[str], list[str]]:
    """(topic ids, verified topic ids) of the links whose pages overlap these pages (a whole-file link covers all)."""
    topics: set[str] = set()
    verified: set[str] = set()
    for link in links:
        if link.get("status") == "rejected":
            continue
        lo = link.get("location_from")
        hi = link.get("location_to") or lo
        whole = link.get("location_kind") == "whole" or lo is None
        if whole or (lo <= page_to and hi >= page_from):
            topics.add(link["topic_id"])
            if link.get("status") == "verified":
                verified.add(link["topic_id"])
    return sorted(topics), sorted(verified)


async def _links(db: Any, material_id: str) -> list[dict[str, Any]]:
    return await db.select_all("material_topic_mappings", {
        "select": "id,topic_id,status,location_kind,location_from,location_to", "material_id": f"eq.{material_id}",
        "status": "neq.rejected", "order": "id"})


async def links_fingerprint(db: Any, material_id: str) -> str:
    """Changes whenever a link of this material is added, removed, confirmed, rejected or moved."""
    links = await _links(db, material_id)
    return "|".join(sorted(f"{x['topic_id']}:{x['status']}:{x.get('location_kind')}:{x.get('location_from')}:"
                           f"{x.get('location_to')}" for x in links))


async def has_passages(db: Any, version_id: str) -> bool:
    return bool(await db.select("material_chunks", {"select": "id", "material_version_id": f"eq.{version_id}",
                                                    "limit": "1"}))


async def _reusable(db: Any, shas: list[str], space_id: int) -> dict[str, str]:
    """text sha → stored vector (text form) of the student's earlier passages with exactly the same text."""
    found: dict[str, str] = {}
    for start in range(0, len(shas), SHA_BATCH):
        part = shas[start : start + SHA_BATCH]
        rows = await db.select("material_chunks", {
            "select": "text_sha,chunk_embeddings(space_id,embedding)", "kind": "eq.child",
            "text_sha": f"in.({','.join(part)})", "limit": "1000"})
        for row in rows:
            for e in row.get("chunk_embeddings") or []:
                if e.get("space_id") == space_id and e.get("embedding"):
                    found.setdefault(row["text_sha"], e["embedding"])
    return found


async def embed_missing(db: Any, version_id: str, *, reuse: dict[str, str] | None = None) -> dict[str, int]:
    """Give every child passage of this version a vector in the active space."""
    space = await spaces.active_space(db)
    if space is None:
        return {"embedded": 0, "reused": 0, "waiting": 1}
    rows = await db.select_all("material_chunks", {
        "select": "id,text,text_sha,section_path,chunk_embeddings(space_id)", "material_version_id": f"eq.{version_id}",
        "kind": "eq.child", "order": "seq"})
    todo = [r for r in rows if not any(e.get("space_id") == space["id"] for e in r.get("chunk_embeddings") or [])]
    if not todo:
        return {"embedded": 0, "reused": 0}
    reuse = reuse if reuse is not None else await _reusable(db, sorted({r["text_sha"] for r in todo}), space["id"])
    reused = [{"chunk_id": r["id"], "space_id": space["id"], "embedding": reuse[r["text_sha"]]}
              for r in todo if r["text_sha"] in reuse]
    fresh = [r for r in todo if r["text_sha"] not in reuse]
    for start in range(0, len(reused), EMBED_BATCH):  # upsert: a retried job never trips over its own rows
        await db.insert("chunk_embeddings", reused[start : start + EMBED_BATCH], upsert=True,
                        on_conflict="chunk_id,space_id")
    model = spaces.embedder(space)
    for start in range(0, len(fresh), EMBED_BATCH):
        part = fresh[start : start + EMBED_BATCH]
        texts = [chunking.Chunk("child", 0, 1, 1, list(r.get("section_path") or []), r["text"], 1).embed_text()
                 for r in part]
        vectors = await model.embed_documents(texts)  # ProviderError (e.g. rate limit) → the job retries later
        await db.insert("chunk_embeddings", [
            {"chunk_id": r["id"], "space_id": space["id"], "embedding": spaces.to_pg(v)}
            for r, v in zip(part, vectors, strict=True)], upsert=True, on_conflict="chunk_id,space_id")
    return {"embedded": len(fresh), "reused": len(reused)}


async def retag(db: Any, material_id: str, version_id: str) -> int:
    """Refresh the topics of every passage after links changed. Returns how many passages changed."""
    links = await _links(db, material_id)
    rows = await db.select_all("material_chunks", {
        "select": "id,page_from,page_to,topic_ids,verified_topic_ids", "material_version_id": f"eq.{version_id}",
        "order": "id"})
    groups: dict[tuple[tuple[str, ...], tuple[str, ...]], list[str]] = {}
    for r in rows:
        topics, verified = topic_tags(r["page_from"], r["page_to"], links)
        if sorted(r.get("topic_ids") or []) != topics or sorted(r.get("verified_topic_ids") or []) != verified:
            groups.setdefault((tuple(topics), tuple(verified)), []).append(r["id"])
    changed = 0
    for (topics, verified), ids in groups.items():
        for start in range(0, len(ids), 100):
            part = ids[start : start + 100]
            await db.update("material_chunks", {"topic_ids": list(topics), "verified_topic_ids": list(verified)},
                            {"id": f"in.({','.join(part)})"})
            changed += len(part)
    return changed


async def index(db: Any, material_id: str, version_id: str, *, on_stage: Any = None) -> dict[str, Any]:
    """Split, tag and embed one version; replaces earlier passages of the material."""
    report = on_stage or _noop
    await report("split into passages")
    parents = chunking.build(await units(db, version_id))
    children = [c for p in parents for c in p.children]
    space = await spaces.active_space(db)
    reuse = await _reusable(db, sorted({c.text_sha for c in children}), space["id"]) if space and children else {}
    # the new passages replace the material's earlier ones (any version); their vectors go with them
    await db.delete("material_chunks", {"material_id": f"eq.{material_id}"})
    await report("split into passages", "done", note=f"{len(children)} passages")

    await report("link to topics")
    links = await _links(db, material_id)
    unsafe = await flagged_pages(db, version_id)
    base = {"material_id": material_id, "material_version_id": version_id}

    def row(c: chunking.Chunk, parent_id: str | None = None) -> dict[str, Any]:
        topics, verified = topic_tags(c.page_from, c.page_to, links)
        return {**base, "id": str(uuid.uuid4()), "parent_id": parent_id, "kind": c.kind, "seq": c.seq,
                "page_from": c.page_from, "page_to": c.page_to, "section_path": c.section_path[:6],
                "text": c.text, "text_sha": c.text_sha, "tokens": min(c.tokens, 4000),
                "topic_ids": topics, "verified_topic_ids": verified,
                "flagged": any(n in unsafe for n in range(c.page_from, c.page_to + 1))}

    parent_rows = [row(p) for p in parents]
    child_rows = [row(c, pr["id"]) for p, pr in zip(parents, parent_rows, strict=True) for c in p.children]
    for start in range(0, len(parent_rows), 200):
        await db.insert("material_chunks", parent_rows[start : start + 200])
    for start in range(0, len(child_rows), 200):
        await db.insert("material_chunks", child_rows[start : start + 200])
    tagged = sum(1 for r in child_rows if r["topic_ids"])
    await report("link to topics", "done", note=f"{tagged} passages on linked pages")

    await report("find meaning")
    embedded = await embed_missing(db, version_id, reuse=reuse)
    await report("find meaning", "done", note=f"{embedded['embedded']} new, {embedded['reused']} reused")
    return {"parents": len(parent_rows), "passages": len(child_rows), "tagged": tagged, **embedded}


async def status(db: Any, version_id: str) -> dict[str, int]:
    """How many passages a version has and how many can be found by meaning (have a vector in the active space)."""
    space = await spaces.active_space(db)
    rows = await db.select_all("material_chunks", {"select": "id,chunk_embeddings(space_id)", "kind": "eq.child",
                                                   "material_version_id": f"eq.{version_id}", "order": "id"})
    searchable = sum(1 for r in rows if space and any(e.get("space_id") == space["id"]
                                                      for e in r.get("chunk_embeddings") or []))
    return {"passages": len(rows), "searchable": searchable}
