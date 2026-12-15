"""Which section a piece of work belongs to. Section 1 "From your syllabus" comes from the syllabus, official books and
open references; Section 2 "Doubts from your notes" comes from the student's own files. The Gap Map, Progress and
Pathways count Section 1 only.

`backfill` is the rule the migration `section_columns` applies to work made before the section existed: whatever was
made from the student's files is Section 2, everything else is Section 1.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Iterable
from typing import Any, Literal

from app.core.errors import AppError
from app.db.newer import missing

Section = Literal[1, 2]
# grounding values that mean "made from the student's own files", per table
FROM_FILES = {"practice_sets": {"material"}, "revision_cards": {"material", "note", "mine"},
              "coach_tasks": {"material", "mixed"}}


def backfill(table: str, groundings: Iterable[str | None]) -> Section:
    """`groundings`: the grounding of the thing itself (a card, a task) or of every question of a set."""
    return 2 if any(g in FROM_FILES[table] for g in groundings) else 1


async def filtered(fetch: Callable[[dict[str, str]], Awaitable[list[dict[str, Any]]]], params: dict[str, str],
                   section: int, table: str) -> list[dict[str, Any]]:
    """`fetch(params)` with only the rows of one section, chosen in the database (so a limit counts the right rows).
    Before the section column exists the same rows are chosen by what they were made from."""
    try:
        return await fetch({**params, "section": f"eq.{section}"})
    except AppError as exc:
        if not missing(exc):
            raise
        files = f"({','.join(sorted(FROM_FILES[table]))})"
        return await fetch({**params, "grounding": ("in." if section == 2 else "not.in.") + files})


def of_set(practice_set: dict[str, Any], questions: dict[str, dict[str, Any]]) -> Section:
    """A set's section: its own column, or (before the column exists) what its questions were made from."""
    if practice_set.get("section") in (1, 2):
        return practice_set["section"]
    return backfill("practice_sets", (questions.get(q, {}).get("grounding") for q in practice_set["question_ids"]))


def of_question(question: dict[str, Any]) -> Section:
    return backfill("practice_sets", [question.get("grounding")])
