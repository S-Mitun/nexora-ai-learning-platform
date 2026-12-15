"""Official school syllabi (NCERT books, Tamil Nadu SCERT tables) copied into a student's subject.

`official_syllabi` holds one syllabus per catalog subject and class, written with the server key by the load SQL of
`ml/school_catalog/build.py`. When a school student picks a board, a class and its subjects, each subject gets a copy:
an ordinary syllabus version with source 'official', whose topics keep their official key. A subject or class with no
official syllabus gets nothing, and onboarding says so, so the student knows to upload one.

Until the migration that adds the table is applied, every subject simply has none.
"""

from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from app.core.errors import AppError
from app.db.newer import missing
from app.db.supabase import SupabaseRest
from app.repositories import academics as academics_repo
from app.repositories import curriculum as curriculum_repo
from app.services import curriculum as curriculum_service

logger = logging.getLogger("nexora.official")

UNKNOWN_TABLE = {"PGRST205", "42P01"}  # PostgREST / Postgres: no such table


def _not_there_yet(exc: AppError) -> bool:
    """The database does not have `official_syllabi` yet (its migration is not applied)."""
    return missing(exc) and (exc.details or {}).get("code") in UNKNOWN_TABLE


async def available(db: SupabaseRest, catalog_subject_ids: list[str], class_no: int | None) -> set[str]:
    """The catalog subjects that have an official syllabus for this class."""
    ids = sorted({str(i) for i in catalog_subject_ids if i})
    if not ids or class_no is None:
        return set()
    try:
        rows = await db.select("official_syllabi", {"select": "catalog_subject_id", "class": f"eq.{class_no}",
                                                    "catalog_subject_id": f"in.({','.join(ids)})"})
    except AppError as exc:
        if _not_there_yet(exc):
            return set()
        raise
    return {str(r["catalog_subject_id"]) for r in rows}


async def copy_into(db: SupabaseRest, subject_id: str | UUID, catalog_subject_id: str | UUID | None,
                    class_no: int | None) -> str | None:
    """Save the class's official syllabus of a catalog subject as the subject's current syllabus version (source
    'official'). Returns the new version's id, or None when there is no official syllabus for this class."""
    if not catalog_subject_id or class_no is None:
        return None
    try:
        row = await db.select_one("official_syllabi", {"select": "payload", "class": f"eq.{class_no}",
                                                       "catalog_subject_id": f"eq.{catalog_subject_id}"})
    except AppError as exc:
        if _not_there_yet(exc):
            return None
        raise
    if row is None or not (row.get("payload") or {}).get("units"):
        return None
    payload = {**row["payload"], "source": "official", "activate": True}
    version = await curriculum_repo.save_version(db, UUID(str(subject_id)), payload)
    return str(version["id"])


async def copy_for_context(db: SupabaseRest, context_id: UUID, class_no: int | None) -> list[dict[str, Any]]:
    """Copy the official syllabus into every catalog subject of a new workspace. One entry per such subject:
    status 'copied' (with the version), 'none' (no official syllabus for this class) or 'failed' (the copy did not
    save; the workspace and subject stay)."""
    subjects = [s for s in await academics_repo.list_subjects(db, context_id) if s.get("catalog_subject_id")]
    have = await available(db, [s["catalog_subject_id"] for s in subjects], class_no)
    out: list[dict[str, Any]] = []
    for s in subjects:
        entry: dict[str, Any] = {"subject_id": s["id"], "name": s["name"], "status": "none", "version_id": None}
        if str(s["catalog_subject_id"]) in have:
            try:
                version = await copy_into(db, s["id"], s["catalog_subject_id"], class_no)
            except AppError as exc:
                logger.warning("official syllabus not copied into subject %s: %s", s["id"], exc.code)
                entry["status"] = "failed"
            else:
                if version:
                    entry.update(status="copied", version_id=version)
        out.append(entry)
    if any(e["status"] == "copied" for e in out):
        try:
            await curriculum_service.refresh_context_profile(db, context_id)
        except AppError as exc:  # the vocabulary is rebuilt on the next syllabus change; onboarding goes on
            logger.warning("context profile not refreshed after the official copy: %s", exc.code)
    return out
