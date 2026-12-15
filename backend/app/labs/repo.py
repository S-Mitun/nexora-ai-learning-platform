"""topic_labs / lab_experiments / lab_events (RLS: the student's own rows only)."""

from __future__ import annotations

from typing import Any

from app.db.filters import subject as subject_filter

EXPERIMENT = ("id,context_id,subject_id,topic_id,topic_lab_id,lab_key,kind,level,help,title,settings,prediction,result,"
              "correct,checked_by,explanation,created_at,updated_at")
DESIGN = ("id,context_id,subject_id,topic_id,level,language,outcome,title,reason,spec,sources,grounding,level_match,"
          "created_at,updated_at")
# lists leave the spec out
DESIGN_ROW = "id,subject_id,topic_id,level,language,outcome,title,reason,grounding,updated_at"


async def experiments(db: Any, context_id: str, *, filters: dict[str, str | None], limit: int,
                      before: str | None = None, unfiled: bool = False) -> list[dict[str, Any]]:
    """`unfiled`: with a subject, also the experiments in no subject."""
    params = {"select": EXPERIMENT, "context_id": f"eq.{context_id}", "order": "created_at.desc", "limit": str(limit)}
    for key, value in filters.items():
        if value and key == "subject_id":
            params |= subject_filter(value, unfiled=unfiled)
        elif value:
            params[key] = f"eq.{value}"
    if before:
        params["created_at"] = f"lt.{before}"
    return await db.select("lab_experiments", params)


async def get_experiment(db: Any, experiment_id: str) -> dict[str, Any] | None:
    return await db.select_one("lab_experiments", {"select": EXPERIMENT, "id": f"eq.{experiment_id}"})


async def add_experiment(db: Any, row: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("lab_experiments", row))[0]


async def update_experiment(db: Any, experiment_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    rows = await db.update("lab_experiments", values, {"id": f"eq.{experiment_id}", "select": EXPERIMENT})
    return rows[0] if rows else None


async def delete_experiment(db: Any, experiment_id: str) -> None:
    await db.delete("lab_experiments", {"id": f"eq.{experiment_id}"})


async def all_results(db: Any, context_id: str, subject_id: str | None = None,
                      unfiled: bool = False) -> list[dict[str, Any]]:
    params = {"select": "id,lab_key,kind,level,help,correct,subject_id,topic_id,topic_lab_id,created_at",
              "context_id": f"eq.{context_id}", "order": "created_at.desc",
              **subject_filter(subject_id, unfiled=unfiled)}
    return await db.select_all("lab_experiments", params, cap=20_000)


async def add_event(db: Any, row: dict[str, Any]) -> None:
    await db.insert("lab_events", row)


async def designs(db: Any, context_id: str, *, subject_id: str | None = None,
                  topic_id: str | None = None) -> list[dict[str, Any]]:
    params = {"select": DESIGN_ROW, "context_id": f"eq.{context_id}", "order": "updated_at.desc", "limit": "200"}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    if topic_id:
        params["topic_id"] = f"eq.{topic_id}"
    return await db.select("topic_labs", params)


async def get_design(db: Any, design_id: str) -> dict[str, Any] | None:
    return await db.select_one("topic_labs", {"select": DESIGN, "id": f"eq.{design_id}"})


async def designs_since(db: Any, context_id: str, since: str) -> int:
    rows = await db.select("lab_events", {"select": "id", "context_id": f"eq.{context_id}", "event": "eq.designed",
                                          "occurred_at": f"gte.{since}", "limit": "1000"})
    return len(rows)


async def save_design(db: Any, row: dict[str, Any]) -> dict[str, Any]:
    """One lab per topic, level and language: making it again replaces it."""
    return (await db.insert("topic_labs", row, upsert=True, on_conflict="user_id,topic_id,level,language"))[0]


async def delete_design(db: Any, design_id: str) -> None:
    await db.delete("topic_labs", {"id": f"eq.{design_id}"})
