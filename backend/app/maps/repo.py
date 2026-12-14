"""concept_maps, concept_map_versions, topic_prerequisites, prerequisite_labels, the syllabus tree (RLS: own rows)."""

from __future__ import annotations

from typing import Any

MAP = ("id,context_id,subject_id,unit_id,topic_id,copied_from,scope,origin,grounding,level,title,graph,report,"
       "node_count,edge_count,rev,created_at,updated_at")
MAP_HEAD = ("id,subject_id,unit_id,topic_id,copied_from,scope,origin,grounding,level,title,node_count,edge_count,rev,"
            "created_at,updated_at")
PREREQUISITE = ("id,context_id,subject_id,topic_id,needs_topic_id,basis,confidence,shared,evidence,status,created_at,"
                "updated_at")
LABEL_TARGET = 400  # pairs the trained prerequisite model needs (docs/plans/upgrade-and-17R-26R-plan.md, 19R)


def _in(ids: Any) -> str:
    return f"in.({','.join(sorted({str(i) for i in ids}))})"


async def by_ids(db: Any, table: str, fields: str, ids: Any) -> list[dict[str, Any]]:
    """Rows by id, 100 at a time: the ids travel in the address of the request, which must not get too long."""
    wanted = sorted({str(i) for i in ids})
    out: list[dict[str, Any]] = []
    for start in range(0, len(wanted), 100):
        out += await db.select(table, {"select": fields, "id": _in(wanted[start:start + 100])})
    return out


# ----------------------------------------------------------------- the syllabus (07R), one subject or a whole course
async def course_tree(db: Any, context_id: str, subject_id: str | None = None) -> list[dict[str, Any]]:
    """[{id, name, version_id, units, topics}] of the active syllabuses; topics carry their status in `status`.
    A subject without a syllabus has version_id None and no units."""
    params = {"select": "id,name,position", "context_id": f"eq.{context_id}", "archived_at": "is.null",
              "order": "position,name"}
    if subject_id:
        params["id"] = f"eq.{subject_id}"
    subjects = await db.select("subjects", params)
    if not subjects:
        return []
    versions = await db.select("syllabus_versions", {"select": "id,subject_id", "is_active": "is.true",
                                                     "subject_id": _in(s["id"] for s in subjects)})
    by_subject = {v["subject_id"]: v["id"] for v in versions}
    units: list[dict[str, Any]] = []
    topics: list[dict[str, Any]] = []
    if by_subject:
        ids = _in(by_subject.values())
        units = await db.select_all("syllabus_units", {"select": "id,version_id,number,title,hours,position",
                                                       "version_id": ids, "order": "position,id"})
        topics = await db.select_all("syllabus_topics", {
            "select": "id,version_id,unit_id,parent_id,title,position,topic_progress(status)", "version_id": ids,
            "order": "position,id"})
    for t in topics:
        progress = t.pop("topic_progress", None)
        rows = progress if isinstance(progress, list) else [progress] if progress else []
        t["status"] = t.get("status") or (rows[0].get("status") if rows else None) or "not_started"
    out = []
    for s in subjects:
        version = by_subject.get(s["id"])
        out.append({"id": s["id"], "name": s["name"], "version_id": version,
                    "units": [u for u in units if version and u.get("version_id") == version],
                    "topics": [t for t in topics if version and t.get("version_id") == version]})
    return out


# ----------------------------------------------------------------- maps
async def list_maps(db: Any, context_id: str, subject_id: str | None = None) -> list[dict[str, Any]]:
    params = {"select": MAP_HEAD, "context_id": f"eq.{context_id}", "order": "updated_at.desc", "limit": "200"}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    return await db.select("concept_maps", params)


async def get_map(db: Any, map_id: str) -> dict[str, Any] | None:
    return await db.select_one("concept_maps", {"select": MAP, "id": f"eq.{map_id}"})


async def find_ai_map(db: Any, context_id: str, place: dict[str, Any], level: str) -> dict[str, Any] | None:
    """The AI map of this place and level, if there is one (building again makes its next version)."""
    params = {"select": MAP, "context_id": f"eq.{context_id}", "origin": "eq.ai", "level": f"eq.{level}",
              "scope": f"eq.{place['scope']}", "subject_id": f"eq.{place['subject_id']}"}
    if place["scope"] == "unit":
        params["unit_id"] = f"eq.{place['unit_id']}"
    if place["scope"] == "topic":
        params["topic_id"] = f"eq.{place['topic_id']}"
    return await db.select_one("concept_maps", params)


def counts(graph: dict[str, Any]) -> dict[str, int]:
    return {"node_count": len(graph["nodes"]), "edge_count": len(graph["edges"])}


async def create_map(db: Any, values: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("concept_maps", {"rev": 1, "report": {}, **values, **counts(values["graph"])}))[0]


async def save_map(db: Any, map_id: str, base_rev: int, values: dict[str, Any]) -> dict[str, Any] | None:
    """The next version of a map, only if nobody saved it since `base_rev` (else None). A database trigger copies
    every version aside, so an earlier one is never lost."""
    change = {**values, "rev": base_rev + 1}
    if "graph" in values:
        change.update(counts(values["graph"]))
    rows = await db.update("concept_maps", change, {"id": f"eq.{map_id}", "rev": f"eq.{base_rev}", "select": MAP})
    return rows[0] if rows else None


async def delete_map(db: Any, map_id: str) -> None:
    await db.delete("concept_maps", {"id": f"eq.{map_id}"})


async def versions(db: Any, map_id: str) -> list[dict[str, Any]]:
    return await db.select("concept_map_versions", {"select": "rev,title,saved_at", "map_id": f"eq.{map_id}",
                                                    "order": "rev.desc", "limit": "50"})


async def get_version(db: Any, map_id: str, rev: int) -> dict[str, Any] | None:
    return await db.select_one("concept_map_versions", {"select": "rev,title,graph,saved_at", "map_id": f"eq.{map_id}",
                                                        "rev": f"eq.{rev}"})


# ----------------------------------------------------------------- what to learn first
async def prerequisites(db: Any, context_id: str, subject_id: str | None = None) -> list[dict[str, Any]]:
    params = {"select": PREREQUISITE, "context_id": f"eq.{context_id}", "order": "created_at"}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    return await db.select_all("topic_prerequisites", params, cap=5000)


async def save_prerequisites(db: Any, rows: list[dict[str, Any]]) -> None:
    if rows:
        await db.insert("topic_prerequisites", rows, upsert=True, on_conflict="user_id,topic_id,needs_topic_id")


async def save_label(db: Any, row: dict[str, Any]) -> None:
    await db.insert("prerequisite_labels", row, upsert=True, on_conflict="user_id,topic_id,needs_topic_id")


async def labels(db: Any) -> list[dict[str, Any]]:
    """Every pair the student has labelled, in all courses (they train one model)."""
    return await db.select_all("prerequisite_labels", {
        "select": "id,subject_id,topic_id,needs_topic_id,decision,shown_basis,shown_confidence,labelled_at"},
        cap=20_000)


# ----------------------------------------------------------------- passages behind the evidence
async def chunks(db: Any, ids: list[str]) -> dict[str, dict[str, Any]]:
    """Passages by id, each with the text of its wider parent passage (a quote may come from either)."""
    if not ids:
        return {}
    fields = "id,parent_id,material_id,page_from,page_to,text,topic_ids,verified_topic_ids"
    rows = await by_ids(db, "material_chunks", fields, ids)
    parents = {r["parent_id"] for r in rows if r.get("parent_id")}
    wide = {p["id"]: p for p in await by_ids(db, "material_chunks", "id,text", parents)}
    return {r["id"]: {**r, "wide": (wide.get(r.get("parent_id") or "") or r)["text"]} for r in rows}
