"""The tutor's two modes. `syllabus` (Section 1) answers from official and open sources and never reads the student's
files; `notes` (Section 2) answers only from the student's files. Before the section columns were added the modes were
called `learning` and `grounded`: both old names are still understood, and saved sessions and settings keep working."""

from __future__ import annotations

from typing import Any

SYLLABUS = "syllabus"
NOTES = "notes"
OLD = {"learning": SYLLABUS, "grounded": NOTES}
BACK = {SYLLABUS: "learning", NOTES: "grounded"}  # what a database without the new values can hold


def canonical(mode: str | None) -> str:
    """notes or syllabus, from either spelling. Nothing, or something unknown, is notes (the strict one)."""
    mode = mode or NOTES
    mode = OLD.get(mode, mode)
    return mode if mode in (SYLLABUS, NOTES) else NOTES


def shown(row: dict[str, Any] | None, key: str = "mode") -> dict[str, Any] | None:
    """The row with its mode under the new name (stored rows are not rewritten)."""
    if row is None or key not in row:
        return row
    return {**row, key: canonical(row[key])}


def old_names(values: dict[str, Any], key: str = "mode") -> dict[str, Any]:
    """The same values with the mode under the old name, for a database that does not know the new ones yet."""
    return {**values, key: BACK[canonical(values[key])]} if key in values else values
