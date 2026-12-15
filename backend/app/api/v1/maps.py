"""Mind maps and the knowledge graph (19R), shown in the Pathways hub: "How do these ideas connect?"

- AI maps of a topic, unit or subject at four levels: the syllabus structure, key phrases, and relations the AI read in
  the student's passages. Every AI node and edge keeps its passage ids and a checked quote; what fails is dropped.
- My maps: the student's own maps and edited copies. Each save is a new version; a save based on an older version is
  refused, so two open tabs never overwrite each other.
- What to learn first: links between topics from the syllabus order and from quotes, with the reason and the confidence
  in words. The student confirms, removes or turns them round; each answer is also kept as a label. The trained
  prerequisite model needs 400 such labels and does not exist yet, so no score of it is shown.
"""

from __future__ import annotations

import logging
from collections import Counter
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, UserDB
from app.api.v1.practice import _scope
from app.assistant import repo as chat_repo
from app.core.errors import AppError
from app.maps import extract, repo, service
from app.maps import graph as g
from app.practice import generate as practice_gen
from app.providers.base import ProviderError
from app.providers.registry import get_groq_services, get_practice_llm
from app.repositories import academics as academics_repo
from app.repositories import events

router = APIRouter(prefix="/maps")
logger = logging.getLogger("nexora.maps.api")

AI_MAPS_PER_DAY = 60  # building, expanding and looking for links: the free AI allowance is shared by everyone
Level = Literal["easy", "moderate", "difficult", "advanced"]
Lang = Literal["en", "ta", "te"]


class PlaceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subject_id: UUID | None = None
    unit_id: UUID | None = None
    topic_id: UUID | None = None


class BuildIn(PlaceIn):
    level: Level = "moderate"


class GraphIn(BaseModel):
    """Checked in detail by graph.clean; here only the size is limited."""
    nodes: list[dict[str, Any]] = Field(default_factory=list, max_length=g.MAX_NODES)
    edges: list[dict[str, Any]] = Field(default_factory=list, max_length=g.MAX_EDGES)


class CreateIn(PlaceIn):
    title: str = Field(min_length=1, max_length=200)
    graph: GraphIn = Field(default_factory=GraphIn)
    copied_from: UUID | None = None


class SaveIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    base_rev: int = Field(ge=1)
    title: str | None = Field(default=None, min_length=1, max_length=200)
    graph: GraphIn | None = None


class ExpandIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str = Field(min_length=2, max_length=200)
    subject_id: UUID | None = None
    topic_id: UUID | None = None
    level: Level = "moderate"


class FindIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subject_id: UUID
    unit_id: UUID | None = None


class LabelIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic_id: UUID
    needs_topic_id: UUID
    decision: Literal["confirm", "remove", "reverse"]


# ----------------------------------------------------------------- helpers
async def _context(db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Choose your class or course first.", status.HTTP_409_CONFLICT)
    return ctx


async def _log(db: UserDB, context_id: str, event: str, subject_id: str | None, payload: dict[str, Any],
               entity_id: str | None = None) -> None:
    try:
        await events.log_event(db, context_id=context_id, event_type=event, subject_id=subject_id,
                               entity_type="concept_map", entity_id=entity_id, payload=payload)
    except Exception as exc:  # noqa: BLE001 - the map is saved; activity is a convenience
        logger.info("map activity not recorded: %s", exc)


def _busy(exc: Exception) -> AppError:
    logger.info("map AI unavailable: %s", exc)
    return AppError("AI_BUSY", "The AI service is busy right now. Try again in a minute.",
                    status.HTTP_503_SERVICE_UNAVAILABLE)


async def _allowance(db: UserDB, context_id: str) -> None:
    rows = await db.select("learning_events", {
        "select": "id", "context_id": f"eq.{context_id}", "event_type": "in.(map.built,map.expanded,map.links_found)",
        "occurred_at": f"gte.{chat_repo.today_start_utc()}", "limit": "200"})
    if len(rows) >= AI_MAPS_PER_DAY:
        raise AppError("DAILY_LIMIT", f"Daily limit reached ({AI_MAPS_PER_DAY} AI maps). It resets at midnight.",
                       status.HTTP_429_TOO_MANY_REQUESTS)


async def _place(db: UserDB, context_id: str, body: PlaceIn) -> dict[str, Any]:
    got = await _scope(db, context_id, body)  # type: ignore[arg-type]  # the same subject / unit / topic fields
    return {"scope": got["scope"], "subject_id": got["subject"]["id"], "unit_id": got["unit_id"],
            "topic_id": got["topic_id"], "about": got["about"].replace(" \u2014 ", ", "), "title": got["title"]}


async def _tree(db: UserDB, context_id: str, subject_id: str) -> dict[str, Any]:
    tree = await repo.course_tree(db, context_id, subject_id)
    if not tree:  # of another course, or archived
        raise AppError("WRONG_CONTEXT", "That subject is not in your current course.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    return tree[0]


async def _map_or_404(db: UserDB, map_id: UUID) -> dict[str, Any]:
    row = await repo.get_map(db, str(map_id))
    if row is None:
        raise AppError("NOT_FOUND", "Map not found.", status.HTTP_404_NOT_FOUND)
    return row


async def _refs(db: UserDB, context_id: str, subject_id: str | None) -> set[str]:
    """Ids of the student's subjects, units and topics a node may point to."""
    tree = await repo.course_tree(db, context_id, subject_id)
    return {s["id"] for s in tree} | {u["id"] for s in tree for u in s["units"]} | {
        t["id"] for s in tree for t in s["topics"]}


async def _cleaned(db: UserDB, context_id: str, subject_id: str | None, graph: GraphIn,
                   stored: dict[str, Any] | None) -> dict[str, Any]:
    raw = graph.model_dump()
    old = (stored or {}).get("graph") or {"nodes": [], "edges": []}
    trusted = await service.trusted_proofs(db, raw, g.proofs_in(old))
    refs = await _refs(db, context_id, subject_id) | {n["ref_id"] for n in old["nodes"] if n.get("ref_id")}
    out = g.clean(raw, trusted=trusted, known_refs=refs)
    if not out["nodes"]:
        raise AppError("EMPTY_MAP", "Add at least one idea first.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    return out


# ----------------------------------------------------------------- what to learn first (declared before /{map_id})
def _shown(edge: dict[str, Any], titles: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    a, b = titles.get(edge["needs_topic_id"]), titles.get(edge["topic_id"])
    if not a or not b:
        return None  # a topic of an older syllabus version
    return {**{k: edge.get(k) for k in ("topic_id", "needs_topic_id", "basis", "confidence", "shared", "evidence",
                                        "status")},
            "topic": b["title"], "needs": a["title"], "unit": b.get("unit_number"), "needs_unit": a.get("unit_number")}


async def dependencies(db: Any, context_id: str, subject: dict[str, Any],
                       stored: list[dict[str, Any]] | None = None) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(topics in syllabus order, every prerequisite link of a subject: the student's decisions, quoted, computed)."""
    ordered = g.sequence(subject["units"], subject["topics"])
    if stored is None:
        stored = await repo.prerequisites(db, context_id, subject["id"])
    here = {t["id"] for t in ordered}
    mine = [s for s in stored if s["topic_id"] in here and s["needs_topic_id"] in here]
    return ordered, g.merge_prerequisites(mine, g.order_prerequisites(ordered))


@router.get("/prerequisites", summary="What to learn first: links between topics, with reason and confidence")
async def list_prerequisites(_: CurrentUser, db: UserDB, subject_id: UUID) -> dict[str, Any]:
    ctx = await _context(db)
    tree = await _tree(db, ctx["id"], str(subject_id))
    ordered, edges = await dependencies(db, ctx["id"], tree)
    titles = {t["id"]: t for t in ordered}
    links = [x for e in edges if (x := _shown(e, titles)) is not None]
    labelled = await repo.labels(db)
    return {
        "subject": {"id": tree["id"], "name": tree["name"], "has_syllabus": tree["version_id"] is not None},
        "topics": [{"id": t["id"], "title": t["title"], "unit": t["unit_number"], "unit_title": t["unit_title"]}
                   for t in ordered],
        "links": links,
        "labels": {"total": len(labelled), "here": sum(1 for x in labelled if x["subject_id"] == tree["id"]),
                   "needed": repo.LABEL_TARGET, **Counter(x["decision"] for x in labelled)},
    }


@router.post("/prerequisites/find", summary="Look in your files for sentences that say what must be learned first")
async def find_prerequisites(body: FindIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _place(db, ctx["id"], PlaceIn(subject_id=body.subject_id, unit_id=body.unit_id))
    tree = await _tree(db, ctx["id"], place["subject_id"])
    ordered = g.sequence(tree["units"], tree["topics"])
    if len(ordered) < 2:
        raise AppError("NO_SYLLABUS", "Add a syllabus with topics first.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    await _allowance(db, ctx["id"])
    llm = get_practice_llm()
    if llm is None:
        raise AppError("AI_NOT_CONFIGURED", "The AI is not set up on the server yet.",
                       status.HTTP_503_SERVICE_UNAVAILABLE)
    try:
        got = await practice_gen.gather_sources(db, about=place["about"], level="moderate", topic_id=None,
                                                subject_id=place["subject_id"], groq=get_groq_services(), section=2)
        sources = [s for s in got["sources"] if s.get("material_id")]
        if not sources:
            raise practice_gen.NotEnoughMaterial(place["about"])
        names = [t["title"] for t in ordered if not body.unit_id or t["unit_id"] == str(body.unit_id)]
        found = await extract.relations(llm, sources=sources, about=f"what must be learned first in {place['about']}",
                                        topics=names, limit=20)
    except practice_gen.NotEnoughMaterial as exc:
        raise AppError("NOT_ENOUGH_MATERIAL", "Nothing in your files covers this yet. Upload a book or slides.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT) from exc
    except ProviderError as exc:
        raise _busy(exc) from exc
    rows = extract.topic_prerequisites(found["relations"], ordered)
    stored = await repo.prerequisites(db, ctx["id"], tree["id"])
    saved = await service.store_found(db, ctx["id"], tree["id"], rows, stored)
    await _log(db, ctx["id"], "map.links_found", tree["id"], {"title": place["title"][:120], "count": saved})
    return {"found": saved, "passages": len(sources), "rejected": found["rejected"]}


@router.post("/prerequisites/label", summary="Confirm, remove or turn round a link between two topics")
async def label_prerequisite(body: LabelIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    then, first = str(body.topic_id), str(body.needs_topic_id)
    if then == first:
        raise AppError("SAME_TOPIC", "Choose two different topics.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    topic = await db.select_one("syllabus_topics", {"select": "id,version_id", "id": f"eq.{then}"})
    version = await db.select_one("syllabus_versions", {"select": "id,subject_id", "id": f"eq.{topic['version_id']}"}) \
        if topic else None
    tree = await repo.course_tree(db, ctx["id"], version["subject_id"]) if version else []
    ordered, edges = await dependencies(db, ctx["id"], tree[0]) if tree else ([], [])
    here = {t["id"] for t in ordered}
    if then not in here or first not in here:
        raise AppError("NOT_FOUND", "Topic not found in this syllabus.", status.HTTP_404_NOT_FOUND)
    shown = next((e for e in edges if e["topic_id"] == then and e["needs_topic_id"] == first), None)
    base = {"context_id": ctx["id"], "subject_id": tree[0]["id"]}
    kept = {k: (shown or {}).get(k) for k in ("shared", "evidence")}
    row = {**base, "topic_id": then, "needs_topic_id": first, "basis": shown["basis"] if shown else "student",
           "confidence": shown["confidence"] if shown else "high", "shared": kept["shared"],
           "evidence": kept["evidence"] or [], "status": "confirmed" if body.decision == "confirm" else "removed"}
    rows = [row]
    if body.decision == "reverse":
        rows.append({**base, "topic_id": first, "needs_topic_id": then, "basis": "student", "confidence": "high",
                     "shared": None, "evidence": [], "status": "confirmed"})
    elif body.decision == "confirm":  # both ways round cannot be true: the opposite is taken out
        opposite = next((e for e in edges if e["topic_id"] == first and e["needs_topic_id"] == then), None)
        if opposite is not None and opposite.get("id"):
            rows.append({**{k: opposite[k] for k in ("topic_id", "needs_topic_id", "basis", "confidence", "shared",
                                                      "evidence")}, **base, "status": "removed"})
    await repo.save_prerequisites(db, rows)
    await repo.save_label(db, {**base, "topic_id": then, "needs_topic_id": first, "decision": body.decision,
                               "shown_basis": row["basis"], "shown_confidence": row["confidence"]})
    return {"labels": len(await repo.labels(db)), "needed": repo.LABEL_TARGET}


@router.get("/concept", summary="One idea: what your article says, your notes, pages, questions and cards")
async def concept(_: CurrentUser, db: UserDB, label: str = Query(min_length=2, max_length=200),
                  topic_id: UUID | None = None, language: Lang = "en", level: Level = "moderate") -> dict[str, Any]:
    ctx = await _context(db)
    return await service.concept(db, context_id=ctx["id"], topic_id=str(topic_id) if topic_id else None,
                                 label=label, language=language, level=level)


# ----------------------------------------------------------------- AI maps
@router.post("/build", status_code=status.HTTP_201_CREATED, summary="AI map of a topic, unit or subject at a level")
async def build_map(body: BuildIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _place(db, ctx["id"], body)
    tree = await _tree(db, ctx["id"], place["subject_id"])
    await _allowance(db, ctx["id"])
    try:
        made = await service.build(db, place=place, tree=tree, level=body.level, llm=get_practice_llm(),
                                   groq=get_groq_services())
    except ProviderError as exc:
        raise _busy(exc) from exc
    stored = await repo.prerequisites(db, ctx["id"], tree["id"])
    if made["prerequisites"]:
        await service.store_found(db, ctx["id"], tree["id"], made["prerequisites"], stored)
        stored = await repo.prerequisites(db, ctx["id"], tree["id"])
    if body.level in ("difficult", "advanced"):
        _, links = await dependencies(db, ctx["id"], tree, stored)
        service.add_topic_order(made["graph"], g.usable(links))
    if len(made["graph"]["nodes"]) < 2:
        raise AppError("NOT_ENOUGH_MATERIAL",
                       "Not enough to draw a map yet. Add the syllabus, or upload a book or slides.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT, details=made["report"])
    values = {"title": place["title"][:200], "graph": made["graph"], "report": made["report"],
              "grounding": made["grounding"]}
    old = await repo.find_ai_map(db, ctx["id"], place, body.level)
    row = None
    if old is not None:
        row = await repo.save_map(db, old["id"], old["rev"], values)
        if row is None:
            raise AppError("MAP_CHANGED", "This map was built again at the same time. Open it to see the newest one.",
                           status.HTTP_409_CONFLICT)
    else:
        row = await repo.create_map(db, {
            **values, "context_id": ctx["id"], "origin": "ai", "level": body.level,
            **{k: place[k] for k in ("scope", "subject_id", "unit_id", "topic_id")}})
    await _log(db, ctx["id"], "map.built", tree["id"], {"title": row["title"][:120]}, row["id"])
    return {"map": row}


@router.post("/expand", summary="More ideas around one node, from your own files (nothing is saved)")
async def expand(body: ExpandIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _place(db, ctx["id"], PlaceIn(subject_id=body.subject_id, topic_id=body.topic_id))
    await _allowance(db, ctx["id"])
    llm = get_practice_llm()
    if llm is None:
        raise AppError("AI_NOT_CONFIGURED", "The AI is not set up on the server yet.",
                       status.HTTP_503_SERVICE_UNAVAILABLE)
    try:
        out = await service.expand(db, label=body.label, topic_id=place["topic_id"], subject_id=place["subject_id"],
                                   about=place["title"], level=body.level, llm=llm, groq=get_groq_services())
    except practice_gen.NotEnoughMaterial as exc:
        raise AppError("NOT_ENOUGH_MATERIAL", "Your files say nothing more about this.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT) from exc
    except ProviderError as exc:
        raise _busy(exc) from exc
    await _log(db, ctx["id"], "map.expanded", place["subject_id"], {"title": body.label[:120],
                                                                    "count": len(out["nodes"])})
    return out


# ----------------------------------------------------------------- my maps
@router.get("", summary="Your maps in the current course: AI maps and your own")
async def list_maps(_: CurrentUser, db: UserDB, subject_id: UUID | None = None) -> dict[str, Any]:
    ctx = await _context(db)
    return {"maps": await repo.list_maps(db, ctx["id"], str(subject_id) if subject_id else None)}


@router.post("", status_code=status.HTTP_201_CREATED, summary="Your own map, or your copy of an AI map")
async def create_map(body: CreateIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    source = await _map_or_404(db, body.copied_from) if body.copied_from else None
    if source is not None and source["context_id"] != ctx["id"]:
        raise AppError("WRONG_CONTEXT", "That map belongs to another course.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    if source is not None:
        place = {k: source[k] for k in ("scope", "subject_id", "unit_id", "topic_id")}
    elif body.subject_id or body.unit_id or body.topic_id:
        got = await _place(db, ctx["id"], body)
        place = {k: got[k] for k in ("scope", "subject_id", "unit_id", "topic_id")}
    else:
        place = {"scope": "free", "subject_id": None, "unit_id": None, "topic_id": None}
    graph = await _cleaned(db, ctx["id"], place["subject_id"], body.graph, source)
    row = await repo.create_map(db, {
        **place, "context_id": ctx["id"], "origin": "mine", "level": source["level"] if source else "moderate",
        "grounding": source["grounding"] if source else "mine", "copied_from": source["id"] if source else None,
        "title": " ".join(body.title.split()) or "Map", "graph": graph})
    await _log(db, ctx["id"], "map.created", row["subject_id"], {"title": row["title"][:120]}, row["id"])
    return {"map": row}


@router.get("/{map_id}", summary="One map with its nodes and edges")
async def get_map(map_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    return {"map": await _map_or_404(db, map_id)}


def _not_ai(row: dict[str, Any]) -> None:
    if row["origin"] == "ai":
        raise AppError("AI_MAP", "An AI map stays as it was made. Save your changes as your own copy.",
                       status.HTTP_409_CONFLICT)


def _conflict(rev: int) -> AppError:
    return AppError("MAP_CHANGED", "This map was saved somewhere else since you opened it. Nothing was overwritten.",
                    status.HTTP_409_CONFLICT, details={"rev": rev})


@router.put("/{map_id}", summary="Save your map as its next version (refused when it changed since you opened it)")
async def save_map(map_id: UUID, body: SaveIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _map_or_404(db, map_id)
    _not_ai(row)
    if row["rev"] != body.base_rev:
        raise _conflict(row["rev"])
    values: dict[str, Any] = {}
    if body.title is not None and body.title.strip():
        values["title"] = " ".join(body.title.split())
    if body.graph is not None:
        values["graph"] = await _cleaned(db, row["context_id"], row["subject_id"], body.graph, row)
    if not values:
        return {"map": row}
    saved = await repo.save_map(db, row["id"], body.base_rev, {"graph": row["graph"], **values})
    if saved is None:
        raise _conflict(row["rev"] + 1)
    return {"map": saved}


@router.delete("/{map_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a map and its versions")
async def delete_map(map_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    row = await _map_or_404(db, map_id)
    await repo.delete_map(db, row["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{map_id}/versions", summary="Earlier versions of a map, newest first")
async def list_versions(map_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _map_or_404(db, map_id)
    return {"rev": row["rev"], "versions": await repo.versions(db, row["id"])}


@router.post("/{map_id}/versions/{rev}/restore", summary="Bring back an earlier version (as a new version)")
async def restore_version(map_id: UUID, rev: int, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _map_or_404(db, map_id)
    old = await repo.get_version(db, row["id"], rev)
    if old is None:
        raise AppError("NOT_FOUND", "That version is not kept any more.", status.HTTP_404_NOT_FOUND)
    saved = await repo.save_map(db, row["id"], row["rev"], {"title": old["title"], "graph": old["graph"]})
    if saved is None:
        raise _conflict(row["rev"] + 1)
    return {"map": saved}
