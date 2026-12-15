"""Academic identity rules: validating a context against the catalog and shaping responses."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import status

from app.academics import official
from app.core.errors import AppError
from app.db.supabase import SupabaseRest
from app.repositories import academics as repo


def _invalid(message: str) -> AppError:
    return AppError("INVALID_ACADEMIC_CONTEXT", message, status.HTTP_422_UNPROCESSABLE_CONTENT)


def subject_applies(subject: dict[str, Any], *, department_id: str | None, stream: str | None,
                    term: int | None) -> bool:
    """A catalog subject applies when its department/stream/term constraints match the context."""
    if subject.get("department_id") and subject["department_id"] != department_id:
        return False
    if subject.get("stream") and subject["stream"] != stream:
        return False
    if term is not None and subject.get("term_from") is not None:
        upper = subject.get("term_to") or subject["term_from"]
        if not subject["term_from"] <= term <= upper:
            return False
    return True


# Classes 11–12: the subjects a stream is made of (CBSE scheme of studies); they are ticked for the student, every
# other subject of the official list stays one click away.
STREAM_SUBJECTS = {
    "Science (PCM)": {"English Core", "Physics", "Chemistry", "Mathematics"},
    "Science (PCB)": {"English Core", "Physics", "Chemistry", "Biology"},
    "Commerce": {"English Core", "Accountancy", "Business Studies", "Economics"},
    "Arts / Humanities": {"English Core", "History", "Political Science", "Geography"},
}
KIND_ORDER = {"core": 0, "language": 1, "elective": 2}


def preselected(row: dict[str, Any], stream: str | None) -> bool:
    """Core subjects are part of every student's scheme; languages and electives are the student's choice."""
    if stream in STREAM_SUBJECTS:
        return row["name"] in STREAM_SUBJECTS[stream]
    return (row.get("kind") or "core") == "core"


async def suggested_subjects(db: SupabaseRest, programme_id: uuid.UUID, curriculum_id: uuid.UUID | None,
                             department_id: uuid.UUID | None, stream: str | None,
                             term: int | None) -> dict[str, Any]:
    """The official subject list for this board/university/exam, programme, department, stream and term, with the
    documents it was read from. Nothing is suggested without a verified list (the live lookup covers the rest).
    `official` says whether the subject has an official syllabus for this class (copied in at onboarding)."""
    rows = await repo.programme_subjects(db, programme_id, curriculum_id)
    dep = str(department_id) if department_id else None
    seen: set[str] = set()
    picked: list[dict[str, Any]] = []
    for row in rows:
        if subject_applies(row, department_id=dep, stream=stream, term=term) and row["name"] not in seen:
            seen.add(row["name"])
            picked.append(row)
    picked.sort(key=lambda r: KIND_ORDER.get(r.get("kind") or "core", 3))  # stable: alphabetical within a group
    have = await official.available(db, [r["id"] for r in picked], term)  # a class's official syllabus, if loaded
    subjects = [{"id": r["id"], "name": r["name"], "code": r.get("code"), "kind": r.get("kind") or "core",
                 "preselect": preselected(r, stream), "source_id": r.get("source_id"), "official": r["id"] in have}
                for r in picked]
    sources = await repo.catalog_sources(db, [s["source_id"] for s in subjects if s["source_id"]])
    return {"subjects": subjects, "sources": sources}


async def validate_new_context(db: SupabaseRest, body: Any) -> list[dict[str, Any]]:
    """Reject combinations the catalog says are impossible (wrong level, foreign department, term range…).
    Returns the catalog subjects the student picked."""
    if await repo.get_level(db, body.level_code) is None:
        raise _invalid("Unknown education level.")
    if body.curriculum_id and await repo.get_curriculum(db, body.curriculum_id) is None:
        raise _invalid("Unknown board / university.")
    programme = None
    if body.programme_id:
        programme = await repo.get_programme(db, body.programme_id)
        if programme is None or programme["level_code"] != body.level_code:
            raise _invalid("The programme does not belong to the selected level.")
        if body.term is not None and programme["term_min"] is not None and not (
            programme["term_min"] <= body.term <= (programme["term_max"] or body.term)
        ):
            raise _invalid(f"Term must be between {programme['term_min']} and {programme['term_max']}.")
        if programme["streams"] and body.stream and body.stream not in programme["streams"]:
            raise _invalid("Unknown stream for this programme.")
    if body.department_id:
        department = await repo.get_department(db, body.department_id)
        if department is None or programme is None or department["programme_id"] != programme["id"]:
            raise _invalid("The department does not belong to the selected programme.")
        if department.get("curriculum_id") and str(department["curriculum_id"]) != str(body.curriculum_id):
            raise _invalid("This paper / group belongs to another exam.")
    if not body.catalog_subject_ids:
        return []
    if programme is None:
        raise _invalid("Catalog subjects require a programme.")
    if not body.curriculum_id:
        raise _invalid("Catalog subjects require a board, university or exam.")
    allowed = {row["id"]: row for row in await repo.programme_subjects(db, body.programme_id, body.curriculum_id)}
    if any(str(sid) not in allowed for sid in body.catalog_subject_ids):
        raise _invalid("Some selected subjects are not part of this programme.")
    return [allowed[str(sid)] for sid in body.catalog_subject_ids]


async def regulation_of(db: SupabaseRest, picked: list[dict[str, Any]]) -> str | None:
    """The regulation / syllabus year the picked subjects come from, when they all come from one (e.g. 'R25')."""
    sources = await repo.catalog_sources(db, [r["source_id"] for r in picked if r.get("source_id")])
    regulations = {s["regulation"] for s in sources if s.get("regulation")}
    return regulations.pop() if len(regulations) == 1 else None


def shape_context(row: dict[str, Any]) -> dict[str, Any]:
    """Flatten PostgREST embedded resources into a stable API shape."""
    def name(key: str) -> str | None:
        value = row.get(key)
        return value.get("name") if isinstance(value, dict) else None

    subjects = row.get("subjects") or []
    programme = row.get("programmes") if isinstance(row.get("programmes"), dict) else {}
    return {
        "id": row["id"],
        "title": row["title"],
        "level_code": row["level_code"],
        "level_name": name("education_levels"),
        "curriculum_id": row.get("curriculum_id"),
        "curriculum_name": name("curricula") or row.get("custom_curriculum"),
        "programme_id": row.get("programme_id"),
        "programme_name": name("programmes"),
        "term_kind": programme.get("term_kind"),
        "department_id": row.get("department_id"),
        "department_name": name("departments"),
        "stream": row.get("stream"),
        "term": row.get("term"),
        "institution": row.get("institution"),
        "regulation": row.get("regulation"),
        "is_active": row["is_active"],
        "archived_at": row.get("archived_at"),
        "subject_count": subjects[0].get("count", 0) if subjects else 0,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }
