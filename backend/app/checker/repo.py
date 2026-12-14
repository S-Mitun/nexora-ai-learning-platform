"""checker_history / formula_sheet, and the pages formulas are looked for on (RLS: the student's own rows only)."""

from __future__ import annotations

from typing import Any

CHECK = "id,subject_id,kind,title,input,result,created_at"
FORMULA = ("id,subject_id,topic_id,name,formula,latex,words,symbols,units,origin,material_id,page_no,page_text,"
           "created_at,updated_at,materials(title)")


async def add_check(db: Any, row: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("checker_history", row))[0]


async def checks(db: Any, context_id: str, kind: str | None, limit: int) -> list[dict[str, Any]]:
    params = {"select": "id,subject_id,kind,title,created_at", "context_id": f"eq.{context_id}",
              "order": "created_at.desc", "limit": str(limit)}
    if kind:
        params["kind"] = f"eq.{kind}"
    return await db.select("checker_history", params)


async def get_check(db: Any, check_id: str) -> dict[str, Any] | None:
    return await db.select_one("checker_history", {"select": CHECK, "id": f"eq.{check_id}"})


async def delete_check(db: Any, check_id: str) -> None:
    await db.delete("checker_history", {"id": f"eq.{check_id}"})


async def checks_since(db: Any, since: str) -> int:
    return len(await db.select("checker_history", {"select": "id", "created_at": f"gte.{since}", "limit": "1000"}))


async def formulas(db: Any, context_id: str, subject_id: str | None) -> list[dict[str, Any]]:
    params = {"select": FORMULA, "context_id": f"eq.{context_id}", "order": "created_at", "limit": "1000"}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    return await db.select("formula_sheet", params)


async def get_formula(db: Any, formula_id: str) -> dict[str, Any] | None:
    return await db.select_one("formula_sheet", {"select": FORMULA, "id": f"eq.{formula_id}"})


async def add_formula(db: Any, row: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("formula_sheet", row))[0]


async def update_formula(db: Any, formula_id: str, values: dict[str, Any]) -> None:
    await db.update("formula_sheet", values, {"id": f"eq.{formula_id}"})


async def delete_formula(db: Any, formula_id: str) -> None:
    await db.delete("formula_sheet", {"id": f"eq.{formula_id}"})


async def formula_pages(db: Any, context_id: str, subject_id: str | None, offset: int,
                        limit: int) -> tuple[list[dict[str, Any]], dict[str, str]]:
    """(pages with an "=" on them, {material id: title}) of the newest version of each file that is not deleted."""
    params = {"select": "id,title,current_version_id", "context_id": f"eq.{context_id}", "deleted_at": "is.null",
              "current_version_id": "not.is.null", "order": "created_at", "limit": "500"}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    files = await db.select("materials", params)
    if not files:
        return [], {}
    rows = await db.select("material_pages", {
        "select": "material_id,page_no,text", "text": "like.*=*",
        "material_version_id": f"in.({','.join(f['current_version_id'] for f in files)})",
        "order": "material_id,page_no", "limit": str(limit), "offset": str(offset)})
    return rows, {f["id"]: f["title"] for f in files}


async def page_text(db: Any, material_id: str, page_no: int) -> list[str]:
    rows = await db.select("material_pages", {"select": "text", "material_id": f"eq.{material_id}",
                                              "page_no": f"eq.{page_no}"})
    return [r["text"] for r in rows]
