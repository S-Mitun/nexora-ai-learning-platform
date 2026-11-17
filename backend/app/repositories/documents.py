"""Document understanding rows (09R): per-page NLP in material_pages, layout in document_elements, summary in
document_analyses. All requests use the user's JWT, so RLS keeps every row owner-only."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from app.db.supabase import SupabaseRest

ANALYSIS_COLUMNS = "material_version_id,status,summary,error,started_at,analysed_at"
PAGE_OVERVIEW = (
    "page_no,method,engine,language,ocr_confidence,keyphrases,level,level_confidence,injection_score,mixed_script"
)
ELEMENT_COLUMNS = "page_no,seq,kind,text,heading_level,bbox,section_path"


async def get_analysis(db: SupabaseRest, version_id: str) -> dict[str, Any] | None:
    return await db.select_one(
        "document_analyses", {"select": ANALYSIS_COLUMNS, "material_version_id": f"eq.{version_id}"}
    )


async def start(db: SupabaseRest, material_id: str, version_id: str) -> None:
    await db.insert(
        "document_analyses",
        {"material_id": material_id, "material_version_id": version_id, "status": "reading", "error": None,
         "started_at": datetime.now(UTC).isoformat()},
        upsert=True,
        on_conflict="material_version_id",
    )


async def finish(db: SupabaseRest, version_id: str, values: dict[str, Any]) -> None:
    await db.update("document_analyses", values, {"material_version_id": f"eq.{version_id}", "select": "id"})


async def replace(
    db: SupabaseRest, version_id: str, pages: list[dict[str, Any]], elements: list[dict[str, Any]]
) -> None:
    """Swap a version's page rows and layout for a fresh reading (re-reading replaces, never duplicates)."""
    await db.delete("document_elements", {"material_version_id": f"eq.{version_id}"})
    await db.delete("material_pages", {"material_version_id": f"eq.{version_id}"})
    for start_at in range(0, len(pages), 100):
        await db.insert("material_pages", pages[start_at : start_at + 100])
    for start_at in range(0, len(elements), 500):
        await db.insert("document_elements", elements[start_at : start_at + 500])


async def pages_overview(db: SupabaseRest, version_id: str) -> list[dict[str, Any]]:
    return await db.select(
        "material_pages",
        {"select": PAGE_OVERVIEW, "material_version_id": f"eq.{version_id}", "order": "page_no", "limit": "5000"},
    )


async def page(db: SupabaseRest, version_id: str, page_no: int) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    row = await db.select_one(
        "material_pages",
        {"select": PAGE_OVERVIEW + ",text", "material_version_id": f"eq.{version_id}", "page_no": f"eq.{page_no}"},
    )
    elements = await db.select(
        "document_elements",
        {"select": ELEMENT_COLUMNS, "material_version_id": f"eq.{version_id}", "page_no": f"eq.{page_no}",
         "order": "seq", "limit": "2000"},
    )
    return row, elements
