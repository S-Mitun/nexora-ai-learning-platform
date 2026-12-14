"""pathway_suggestions, learning_paths (+ steps), exam_plans (+ tasks): the student's own rows only (RLS)."""

from __future__ import annotations

from typing import Any

PATH = "id,context_id,subject_id,title,created_at,updated_at"
STEP = "id,path_id,topic_id,title,position,done_at"
PLAN = ("id,context_id,subject_id,title,exam_date,daily_minutes,topic_minutes,days_off,off_dates,unit_ids,summary,"
        "planned_on,created_at,updated_at")
TASK = "id,plan_id,topic_id,day,position,kind,minutes,part,parts,reason,done_at"


def _in(ids: Any) -> str:
    return f"in.({','.join(sorted({str(i) for i in ids}))})"


# ----------------------------------------------------------------- suggestions
async def handled(db: Any, context_id: str) -> set[str]:
    """Keys of suggestions that were done or dismissed."""
    rows = await db.select_all("pathway_suggestions", {"select": "id,key", "context_id": f"eq.{context_id}",
                                                       "status": "in.(done,dismissed)"}, cap=20_000)
    return {r["key"] for r in rows}


async def record(db: Any, row: dict[str, Any]) -> None:
    await db.insert("pathway_suggestions", row, upsert=True, on_conflict="user_id,context_id,key")


# ----------------------------------------------------------------- own pathways
async def paths(db: Any, context_id: str, subject_id: str | None = None) -> list[dict[str, Any]]:
    params = {"select": PATH, "context_id": f"eq.{context_id}", "order": "created_at.desc", "limit": "100"}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    rows = await db.select("learning_paths", params)
    if not rows:
        return []
    steps = await db.select_all("learning_path_steps", {"select": STEP, "path_id": _in(r["id"] for r in rows),
                                                        "order": "position,id"}, cap=10_000)
    return [{**r, "steps": [s for s in steps if s["path_id"] == r["id"]]} for r in rows]


async def get_path(db: Any, path_id: str) -> dict[str, Any] | None:
    row = await db.select_one("learning_paths", {"select": PATH, "id": f"eq.{path_id}"})
    if row is None:
        return None
    steps = await db.select("learning_path_steps", {"select": STEP, "path_id": f"eq.{path_id}",
                                                    "order": "position,id"})
    return {**row, "steps": steps}


async def create_path(db: Any, values: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("learning_paths", values))[0]


async def rename_path(db: Any, path_id: str, title: str) -> None:
    await db.update("learning_paths", {"title": title}, {"id": f"eq.{path_id}", "select": "id"})


async def delete_path(db: Any, path_id: str) -> None:
    await db.delete("learning_paths", {"id": f"eq.{path_id}"})


async def add_steps(db: Any, rows: list[dict[str, Any]]) -> None:
    if rows:
        await db.insert("learning_path_steps", rows)


async def place_steps(db: Any, rows: list[dict[str, Any]]) -> None:
    """New positions of existing steps, all in one statement (an upsert on the id)."""
    if rows:
        await db.insert("learning_path_steps", rows, upsert=True, on_conflict="id")


async def update_step(db: Any, path_id: str, step_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    rows = await db.update("learning_path_steps", values, {"id": f"eq.{step_id}", "path_id": f"eq.{path_id}",
                                                           "select": STEP})
    return rows[0] if rows else None


async def delete_step(db: Any, path_id: str, step_id: str) -> None:
    await db.delete("learning_path_steps", {"id": f"eq.{step_id}", "path_id": f"eq.{path_id}"})


# ----------------------------------------------------------------- exam plans
async def plans(db: Any, context_id: str, subject_id: str | None = None) -> list[dict[str, Any]]:
    params = {"select": PLAN, "context_id": f"eq.{context_id}", "order": "exam_date", "limit": "100"}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    return await db.select("exam_plans", params)


async def get_plan(db: Any, plan_id: str) -> dict[str, Any] | None:
    return await db.select_one("exam_plans", {"select": PLAN, "id": f"eq.{plan_id}"})


async def create_plan(db: Any, values: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("exam_plans", values))[0]


async def update_plan(db: Any, plan_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    rows = await db.update("exam_plans", values, {"id": f"eq.{plan_id}", "select": PLAN})
    return rows[0] if rows else None


async def delete_plan(db: Any, plan_id: str) -> None:
    await db.delete("exam_plans", {"id": f"eq.{plan_id}"})


async def tasks(db: Any, plan_ids: list[str]) -> list[dict[str, Any]]:
    if not plan_ids:
        return []
    return await db.select_all("exam_plan_tasks", {"select": TASK, "plan_id": _in(plan_ids),
                                                   "order": "day,position,id"}, cap=20_000)


async def replace_tasks(db: Any, plan_id: str, planned_on: str, summary: dict[str, Any],
                        rows: list[dict[str, Any]]) -> None:
    """One transaction in the database: ticked tasks stay, the others are replaced."""
    await db.rpc("replace_exam_plan_tasks", {"p_plan_id": plan_id, "p_planned_on": planned_on, "p_summary": summary,
                                             "p_tasks": rows})


async def tick(db: Any, plan_id: str, task_id: str, done_at: str | None) -> dict[str, Any] | None:
    rows = await db.update("exam_plan_tasks", {"done_at": done_at}, {"id": f"eq.{task_id}", "plan_id": f"eq.{plan_id}",
                                                                     "select": TASK})
    return rows[0] if rows else None
