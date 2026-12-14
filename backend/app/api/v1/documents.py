"""09R document understanding: what Nexora read in a material — outline, per-page text and layout, language,
keyphrases, reading level, OCR quality and safety screening — plus "Read again" for older uploads."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Path, Response, status

from app.api.deps import CurrentUser, UserDB, UserStorage
from app.api.limits import limited
from app.core.errors import AppError
from app.documents import nlp
from app.documents.analyse import INJECTION_FLAG
from app.repositories import documents as repo
from app.repositories import materials as materials_repo
from app.vectors import index as vector_index
from app.worker import queue

router = APIRouter(prefix="/materials")
STALE_READING = timedelta(minutes=15)


async def _current(db: UserDB, material_id: UUID) -> tuple[dict[str, Any], dict[str, Any] | None]:
    material = await materials_repo.get_material(db, material_id)
    if material is None or material.get("deleted_at"):
        raise AppError("NOT_FOUND", "Material not found.", status.HTTP_404_NOT_FOUND)
    versions = await materials_repo.versions(db, material_id)
    return material, next((v for v in versions if v["id"] == material.get("current_version_id")), None)


def _stale(row: dict[str, Any]) -> bool:
    started = datetime.fromisoformat(str(row["started_at"]).replace("Z", "+00:00"))
    return row["status"] == "reading" and datetime.now(UTC) - started > STALE_READING


def shape_page(p: dict[str, Any]) -> dict[str, Any]:
    return {
        "page_no": p["page_no"],
        "method": p["method"],
        "engine": p.get("engine"),
        "language": p.get("language"),
        "mixed_script": bool(p.get("mixed_script")),
        "ocr_confidence": p.get("ocr_confidence"),
        "ocr_quality": nlp.ocr_quality(p.get("ocr_confidence")),
        "keyphrases": p.get("keyphrases") or [],
        "level": p.get("level"),
        "level_confidence": p.get("level_confidence"),
        "flagged": (p.get("injection_score") or 0) >= INJECTION_FLAG,
    }


@router.get("/{material_id}/document", summary="What Nexora read in this material: outline, pages, language, level")
async def document(material_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    material, version = await _current(db, material_id)
    base = {"material_status": material["status"], "kind": material["kind"]}
    if version is None or material["kind"] in ("doc", "ppt"):
        return {**base, "status": "not_readable", "summary": None, "pages": []}
    row = await repo.get_analysis(db, version["id"])
    if row is None:
        return {**base, "status": "not_read", "version_id": version["id"], "summary": None, "pages": []}
    state = "failed" if _stale(row) else row["status"]
    error = "Reading was interrupted (the server restarted). Press Read again." if _stale(row) else row.get("error")
    pages = await repo.pages_overview(db, version["id"]) if state == "ready" else []
    search = await vector_index.status(db, version["id"]) if state == "ready" else {"passages": 0, "searchable": 0}
    return {**base, "status": state, "version_id": version["id"], "error": error,
            "analysed_at": row.get("analysed_at"), "summary": row.get("summary") if state == "ready" else None,
            "pages": [shape_page(p) for p in pages], "search": search}


@router.get("/{material_id}/document/pages/{page_no}", summary="One page/slide: its text and layout elements")
async def document_page(
    material_id: UUID, _: CurrentUser, db: UserDB, page_no: int = Path(ge=1, le=5000)
) -> dict[str, Any]:
    _, version = await _current(db, material_id)
    if version is None:
        raise AppError("NOT_FOUND", "This material has no readable version.", status.HTTP_404_NOT_FOUND)
    row, elements = await repo.page(db, version["id"], page_no)
    if row is None:
        raise AppError("NOT_FOUND", "Nothing was read on this page.", status.HTTP_404_NOT_FOUND)
    return {"page": {**shape_page(row), "text": row["text"]}, "elements": elements}


@router.post(
    "/{material_id}/document/read",
    dependencies=[limited("read_again", 10)],
    status_code=status.HTTP_202_ACCEPTED,
    summary="Read the material (again) in the background — poll GET /document",
)
async def read_again(
    material_id: UUID, _: CurrentUser, db: UserDB, storage: UserStorage, background: BackgroundTasks,
    response: Response,
) -> dict[str, Any]:
    material, version = await _current(db, material_id)
    if version is None or material["kind"] in ("doc", "ppt"):
        raise AppError("NOT_READABLE", "Old .doc/.ppt files need converting before they can be read.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    row = await repo.get_analysis(db, version["id"])
    if row is not None and row["status"] == "reading" and not _stale(row):
        response.status_code = status.HTTP_200_OK
        return {"status": "reading"}
    await repo.start(db, material["id"], version["id"])
    await queue.enqueue(db, "read_document", {"material_id": material["id"], "version_id": version["id"]},
                        dedupe=f"read:{version['id']}", priority=5)
    return {"status": "reading"}
