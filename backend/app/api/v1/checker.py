"""Derivation and numerical checker (25R, Labs hub) and the formula sheet (25R, Notes hub).

No AI here. A derivation is checked line by line with algebra and test points; a worked number is worked out again from
the formula, the given values and their units; a formula on the sheet has the units of both sides compared. Whatever
cannot be decided is reported as "could not verify" with the reason.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.api.deps import CurrentUser, UserDB
from app.api.v1.revision import _context, _place
from app.assistant import repo as chat_repo
from app.checker import formulas as sheet
from app.checker import numeric, repo, runner
from app.checker.steps import MAX_LINES
from app.core.errors import AppError
from app.repositories import events

router = APIRouter(prefix="/checker")
formula_router = APIRouter(prefix="/formulas")
logger = logging.getLogger("nexora.checker.api")

CHECKS_PER_DAY = 300
PAGES_AT_ONCE = 200  # pages read for formulas in one request
Line = Annotated[str, StringConstraints(max_length=400)]
Word = Annotated[str, StringConstraints(pattern=r"^[A-Za-z][A-Za-z0-9_]{0,30}$")]
Words = Annotated[dict[Word, Literal["one", "split"]], Field(max_length=30)]


class StepsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lines: list[Line] = Field(min_length=1, max_length=MAX_LINES)
    givens: list[Line] = Field(default_factory=list, max_length=12)
    assume: Annotated[dict[Word, Literal["any", "positive", "not_zero", "whole"]], Field(max_length=30)] = Field(
        default_factory=dict)
    words: Words = Field(default_factory=dict)
    subject_id: UUID | None = None


class ValueIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    value: str = Field(min_length=1, max_length=60)
    unit: str = Field(default="", max_length=60)
    exact: bool = False


class NumberIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    formula: str = Field(min_length=3, max_length=400)
    values: list[ValueIn] = Field(max_length=20)
    answer: str = Field(min_length=1, max_length=60)
    unit: str = Field(default="", max_length=60)
    subject_id: UUID | None = None


class SymbolIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=30)
    meaning: str = Field(default="", max_length=160)
    unit: str = Field(default="", max_length=60)


class PreviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    formula: str = Field(min_length=1, max_length=400)
    symbols: list[SymbolIn] = Field(default_factory=list, max_length=30)
    words: Words = Field(default_factory=dict)


class FormulaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    formula: str = Field(min_length=3, max_length=400)
    name: str = Field(default="", max_length=160)
    subject_id: UUID | None = None
    topic_id: UUID | None = None
    symbols: list[SymbolIn] = Field(default_factory=list, max_length=30)
    words: Words = Field(default_factory=dict)
    # taken from one of the student's pages
    material_id: UUID | None = None
    page_no: int | None = Field(default=None, ge=1, le=5000)
    page_text: str | None = Field(default=None, max_length=400)


class FormulaUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    formula: str | None = Field(default=None, min_length=3, max_length=400)
    name: str | None = Field(default=None, max_length=160)
    subject_id: UUID | None = None
    topic_id: UUID | None = None
    symbols: list[SymbolIn] | None = Field(default=None, max_length=30)
    words: Words | None = None


# ----------------------------------------------------------------- helpers
async def _log(db: UserDB, context_id: str, event: str, subject_id: str | None, payload: dict[str, Any]) -> None:
    try:
        await events.log_event(db, context_id=context_id, event_type=event, subject_id=subject_id,
                               entity_type="checker", payload=payload)
    except Exception as exc:  # noqa: BLE001 - the check is done; activity is a convenience
        logger.info("checker activity not recorded: %s", exc)


async def _keep(db: UserDB, ctx: dict[str, Any], subject_id: UUID | None, kind: str, title: str,
                given: dict[str, Any], result: dict[str, Any]) -> str | None:
    """Saved so it can be opened again. The result is shown even when saving fails."""
    place = await _place(db, ctx["id"], subject_id, None)
    try:
        row = await repo.add_check(db, {"context_id": ctx["id"], "subject_id": place["subject_id"], "kind": kind,
                                        "title": " ".join(title.split())[:200] or kind, "input": given,
                                        "result": result})
    except Exception as exc:  # noqa: BLE001
        logger.warning("check not saved: %s", exc)
        return None
    await _log(db, ctx["id"], f"lab.{kind}_checked", place["subject_id"], {"title": row["title"][:120]})
    return row["id"]


async def _limit(db: UserDB) -> None:
    if await repo.checks_since(db, chat_repo.today_start_utc()) >= CHECKS_PER_DAY:
        raise AppError("DAILY_LIMIT", f"Daily limit reached ({CHECKS_PER_DAY} checks). It resets at midnight.",
                       status.HTTP_429_TOO_MANY_REQUESTS)


# ----------------------------------------------------------------- the checker
@router.post("/steps", summary="Check a derivation: does each line follow from the lines before it?")
async def check_steps(body: StepsIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    if sum(1 for ln in body.lines if ln.strip()) < 2 and not any("=" in ln for ln in body.lines):
        raise AppError("TOO_FEW_LINES", "Write at least two lines.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    await _limit(db)
    try:
        result = await asyncio.to_thread(runner.check_lines, body.lines, [g for g in body.givens if g.strip()],
                                         dict(body.assume), dict(body.words))
    except runner.Busy as exc:
        raise AppError("CHECKER_BUSY", "The checker is busy right now. Try again in a minute.",
                       status.HTTP_503_SERVICE_UNAVAILABLE) from exc
    title = next((ln.strip() for ln in body.lines if ln.strip()), "")
    given = body.model_dump(mode="json", exclude={"subject_id"})
    return {**result, "id": await _keep(db, ctx, body.subject_id, "steps", title, given, result)}


@router.post("/number", summary="Check a worked number: value, significant figures and unit")
async def check_number(body: NumberIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    await _limit(db)
    try:
        result = await asyncio.to_thread(numeric.check, body.formula, [v.model_dump() for v in body.values],
                                         body.answer, body.unit)
    except numeric.Problem as exc:
        raise AppError("CANNOT_CHECK", "This sum cannot be checked as it is written.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT, details={"code": exc.code, "detail": exc.detail}) from exc
    given = body.model_dump(mode="json", exclude={"subject_id"})
    return {**result, "id": await _keep(db, ctx, body.subject_id, "number", body.formula, given, result)}


@router.get("/history", summary="What you checked before, newest first")
async def history(_: CurrentUser, db: UserDB, kind: Literal["steps", "number"] | None = None,
                  limit: int = Query(default=20, ge=1, le=100)) -> dict[str, Any]:
    ctx = await _context(db)
    return {"checks": await repo.checks(db, ctx["id"], kind, limit)}


@router.get("/history/{check_id}", summary="One earlier check with its lines and result")
async def one_check(check_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await repo.get_check(db, str(check_id))
    if row is None:
        raise AppError("NOT_FOUND", "Check not found.", status.HTTP_404_NOT_FOUND)
    return {"check": row}


@router.delete("/history/{check_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete an earlier check")
async def delete_check(check_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    if await repo.get_check(db, str(check_id)) is None:
        raise AppError("NOT_FOUND", "Check not found.", status.HTTP_404_NOT_FOUND)
    await repo.delete_check(db, str(check_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ----------------------------------------------------------------- the formula sheet
def _shape(formula: str, symbols: list[dict[str, Any]], words: dict[str, str]) -> dict[str, Any]:
    got = sheet.read(formula, words)
    return {**got, "units": sheet.check_units(formula, symbols, words)}


def _public(row: dict[str, Any]) -> dict[str, Any]:
    return {**{k: row.get(k) for k in ("id", "subject_id", "topic_id", "name", "formula", "latex", "words", "symbols",
                                       "units", "origin", "material_id", "page_no", "page_text", "created_at")},
            "file": (row.get("materials") or {}).get("title")}


@formula_router.get("", summary="Your formula sheet")
async def list_formulas(_: CurrentUser, db: UserDB, subject_id: UUID | None = None) -> dict[str, Any]:
    ctx = await _context(db)
    rows = await repo.formulas(db, ctx["id"], str(subject_id) if subject_id else None)
    return {"formulas": [_public(r) for r in rows]}


@formula_router.get("/found", summary="Formulas on your own pages that are not on your sheet yet")
async def found_formulas(_: CurrentUser, db: UserDB, subject_id: UUID | None = None,
                         offset: int = Query(default=0, ge=0, le=100_000)) -> dict[str, Any]:
    ctx = await _context(db)
    subject = str(subject_id) if subject_id else None
    pages, titles = await repo.formula_pages(db, ctx["id"], subject, offset, PAGES_AT_ONCE)
    have = {r.get("page_text") for r in await repo.formulas(db, ctx["id"], subject)}
    out: dict[str, dict[str, Any]] = {}
    for page in pages:
        for f in sheet.find(page["text"]):
            if f["text"] in have:
                continue
            place = {"material_id": page["material_id"], "page_no": page["page_no"],
                     "file": titles.get(page["material_id"])}
            if f["text"] in out:
                if len(out[f["text"]]["pages"]) < 5:
                    out[f["text"]]["pages"].append(place)
            else:
                out[f["text"]] = {**f, "pages": [place]}
    return {"found": list(out.values())[:200], "pages_read": len(pages),
            "next_offset": offset + PAGES_AT_ONCE if len(pages) == PAGES_AT_ONCE else None}


@formula_router.post("/preview", summary="How a formula is read, and whether the units of both sides fit")
async def preview(body: PreviewIn, _: CurrentUser) -> dict[str, Any]:
    return _shape(body.formula, [s.model_dump() for s in body.symbols], dict(body.words))


@formula_router.post("", status_code=status.HTTP_201_CREATED, summary="Add a formula to your sheet")
async def add_formula(body: FormulaIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _place(db, ctx["id"], body.subject_id, body.topic_id)
    origin = "page" if body.material_id else "mine"
    if origin == "page":  # the page link is only kept when those words really are on that page
        wanted = "".join((body.page_text or "").split())
        texts = await repo.page_text(db, str(body.material_id), body.page_no or 0) if body.page_no else []
        if not wanted or not any(wanted in "".join(t.split()) for t in texts):
            raise AppError("NOT_ON_PAGE", "That formula is not on that page.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    symbols = [s.model_dump() for s in body.symbols]
    shape = _shape(body.formula, symbols, dict(body.words))
    row = await repo.add_formula(db, {
        "context_id": ctx["id"], **place, "name": " ".join(body.name.split()), "formula": body.formula.strip(),
        "latex": shape["latex"], "words": dict(body.words), "symbols": symbols, "units": shape["units"],
        "origin": origin, "material_id": str(body.material_id) if origin == "page" else None,
        "page_no": body.page_no if origin == "page" else None,
        "page_text": body.page_text if origin == "page" else None})
    await _log(db, ctx["id"], "note.formula_added", place["subject_id"], {"title": body.formula.strip()[:120]})
    return {"formula": _public(await repo.get_formula(db, row["id"]) or row)}


async def _formula_or_404(db: UserDB, formula_id: UUID) -> dict[str, Any]:
    row = await repo.get_formula(db, str(formula_id))
    if row is None:
        raise AppError("NOT_FOUND", "Formula not found.", status.HTTP_404_NOT_FOUND)
    return row


@formula_router.patch("/{formula_id}", summary="Change a formula, its name, symbols or units")
async def update_formula(formula_id: UUID, body: FormulaUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    row = await _formula_or_404(db, formula_id)
    values = {k: v for k, v in body.model_dump(exclude_unset=True, mode="json").items()
              if v is not None or k in ("subject_id", "topic_id")}
    if "subject_id" in values or "topic_id" in values:
        subject = values.get("subject_id", row.get("subject_id"))
        topic = values.get("topic_id", None if "subject_id" in values else row.get("topic_id"))
        values |= await _place(db, ctx["id"], subject, topic)
    if "name" in values:
        values["name"] = " ".join(values["name"].split())
    if {"formula", "symbols", "words"} & set(values):
        shape = _shape(values.get("formula", row["formula"]), values.get("symbols", row["symbols"]),
                       values.get("words", row["words"]))
        values |= {"latex": shape["latex"], "units": shape["units"]}
    if values:
        await repo.update_formula(db, row["id"], values)
    return {"formula": _public(await _formula_or_404(db, formula_id))}


@formula_router.delete("/{formula_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Take a formula off the sheet")
async def delete_formula(formula_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    row = await _formula_or_404(db, formula_id)
    await repo.delete_formula(db, row["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)
