"""Revision hub (16R): flashcards and spaced repetition (FSRS) — "What must I remember?"

Practice checks what you can apply; Revision keeps what you learned from fading.

- AI cards from the student's materials / notes / open sources at four levels (Easy definition → Advanced proof
  cards), each labelled with where it came from; the student's own cards.
- Today's revision: due cards (FSRS), then new cards up to the daily limit; each button shows when the card would
  come back ("Good → in 3 days").
- Difficult concepts (cards forgotten again and again, or rated hard), forgotten cards (lapses), review history,
  schedule calendar and retention analytics.
- Due reminders: Settings › Notifications (on/off, time, time zone); sent by a pg_cron job in the database.
"""

from __future__ import annotations

import asyncio
import logging
from collections import Counter, defaultdict
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, UserDB
from app.api.limits import ai_route, limited
from app.api.v1.practice import _scope
from app.core.errors import AppError
from app.notes import repo as notes_repo
from app.practice import generate as practice_gen
from app.practice import sections
from app.providers.base import ProviderError
from app.providers.registry import get_embeddings, get_groq_services, get_practice_llm, get_sarvam
from app.repositories import academics as academics_repo
from app.repositories import events
from app.revision import cards as writer
from app.revision import personal, repo, srs
from app.services import ai_budget
from app.worker import queue as jobs

router = APIRouter(prefix="/revision")
logger = logging.getLogger("nexora.revision")

LEARN_AHEAD = timedelta(minutes=20)  # a learning step due within 20 minutes is shown now (as Anki does)
Level = Literal["easy", "moderate", "difficult", "advanced"]
Lang = Literal["en", "ta", "te"]
Rating = Literal["again", "hard", "good", "easy"]
IST = ZoneInfo("Asia/Kolkata")


class GenerateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section: Literal[1, 2]  # 1: from your syllabus (syllabus, official books, open references) · 2: from your notes
    subject_id: UUID | None = None
    unit_id: UUID | None = None
    topic_id: UUID | None = None
    level: Level = "moderate"
    count: int = Field(default=10, ge=3, le=writer.MAX_CARDS)
    language: Lang = "en"


class FromNoteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    level: Level = "moderate"
    count: int = Field(default=10, ge=3, le=writer.MAX_CARDS)
    language: Lang | None = None  # default: the note's language


class CardIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    front: str = Field(min_length=3, max_length=1000)
    back: str = Field(min_length=1, max_length=3000)
    subject_id: UUID | None = None
    topic_id: UUID | None = None
    level: Level = "moderate"
    language: Lang = "en"


class CardUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    front: str | None = Field(default=None, min_length=3, max_length=1000)
    back: str | None = Field(default=None, min_length=1, max_length=3000)
    suspended: bool | None = None


class ReviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rating: Rating
    duration_ms: int | None = Field(default=None, ge=0, le=3_600_000)


class SessionDoneIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    started_at: datetime
    subject_id: UUID | None = None


class SettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reminders_enabled: bool | None = None
    reminder_time: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    timezone: str | None = Field(default=None, min_length=1, max_length=64)
    new_per_day: int | None = Field(default=None, ge=0, le=200)
    retention: float | None = Field(default=None, ge=0.75, le=0.97)


# ----------------------------------------------------------------- helpers
async def _context(db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Choose your class or course first.", status.HTTP_409_CONFLICT)
    return ctx


async def _schedule(db: UserDB) -> tuple[dict[str, Any], Any]:
    """The student's settings and their FSRS scheduler (their own fitted numbers when those won)."""
    settings, own = await asyncio.gather(repo.settings(db), personal.row(db))
    return settings, srs.scheduler(settings["retention"], personal.in_use(own))


def _now() -> datetime:
    return datetime.now(UTC)


def zone(name: str | None) -> ZoneInfo:
    try:
        return ZoneInfo(name or "Asia/Kolkata")
    except (ZoneInfoNotFoundError, ValueError):
        return IST


def day_start(now: datetime, tz: ZoneInfo) -> datetime:
    """Midnight today in the student's time zone (as a UTC time)."""
    local = now.astimezone(tz)
    return datetime.combine(local.date(), time(0), tz).astimezone(UTC)


def public(card: dict[str, Any], now: datetime, sched: Any = None) -> dict[str, Any]:
    out = {k: card.get(k) for k in ("id", "subject_id", "topic_id", "note_id", "origin", "grounding", "level", "kind",
                                     "front", "back", "sources", "language", "due", "last_review", "reps", "lapses",
                                     "suspended", "created_at")}
    out["section"] = card.get("section") or sections.backfill("revision_cards", [card.get("grounding")])
    out["stage"] = srs.stage(card)
    out["stability_days"] = round(float(card["stability"]), 1) if card.get("stability") else None
    out["difficulty"] = round(float(card["difficulty"]), 1) if card.get("difficulty") else None
    out["recall"] = srs.retrievability(card, now, sched)
    out["difficult"] = srs.is_difficult(card)
    return out


async def _card_or_404(db: UserDB, card_id: UUID) -> dict[str, Any]:
    row = await repo.get_card(db, str(card_id))
    if row is None:
        raise AppError("NOT_FOUND", "Card not found.", status.HTTP_404_NOT_FOUND)
    return row


async def _log(db: UserDB, context_id: str, event: str, subject_id: str | None, payload: dict[str, Any],
               entity_id: str | None = None) -> None:
    try:
        await events.log_event(db, context_id=context_id, event_type=event, subject_id=subject_id,
                               entity_type="revision", entity_id=entity_id, payload=payload)
    except Exception as exc:  # noqa: BLE001 — the cards are saved; activity is a convenience
        logger.info("revision activity not recorded: %s", exc)


async def _place(db: UserDB, context_id: str, subject_id: Any, topic_id: Any) -> dict[str, Any]:
    """Subject must be in this workspace; a topic sets its subject; a topic of another subject is refused."""
    topic = None
    if topic_id:
        topic = await db.select_one("syllabus_topics", {"select": "id,syllabus_versions(subject_id)",
                                                        "id": f"eq.{topic_id}"})
        if not topic:
            raise AppError("NOT_FOUND", "Topic not found.", status.HTTP_404_NOT_FOUND)
    topic_subject = ((topic or {}).get("syllabus_versions") or {}).get("subject_id")
    subject_id = subject_id or topic_subject
    if subject_id:
        if not await db.select_one("subjects", {"select": "id", "id": f"eq.{subject_id}",
                                                "context_id": f"eq.{context_id}"}):
            raise AppError("WRONG_CONTEXT", "That subject is not in your current course.",
                           status.HTTP_422_UNPROCESSABLE_CONTENT)
        if topic_subject and str(topic_subject) != str(subject_id):
            raise AppError("WRONG_SUBJECT", "That topic belongs to another subject.",
                           status.HTTP_422_UNPROCESSABLE_CONTENT)
    return {"subject_id": str(subject_id) if subject_id else None, "topic_id": str(topic_id) if topic_id else None}


async def _new_started_today(db: UserDB, since: datetime, today: set[str] | None = None) -> int:
    """Cards studied for the first time today (they count against the daily limit of new cards). `today`: the ids
    of cards reviewed since then, when the caller has them already (saves a round trip)."""
    if today is None:
        today = {r["card_id"] for r in await repo.reviews(db, since=since.isoformat(), limit=5000)}
    if not today:
        return 0
    earlier = {r["card_id"] for r in await repo.reviews(db, card_ids=sorted(today), before=since.isoformat(),
                                                        limit=5000)}
    return len(today - earlier)


def _due(card: dict[str, Any], now: datetime) -> bool:
    if card["suspended"] or not card["reps"]:
        return False
    due = srs.parse(card["due"])
    ahead = LEARN_AHEAD if card["state"] in (1, 3) else timedelta(0)
    return due is not None and due <= now + ahead


# ----------------------------------------------------------------- overview and today's revision
@router.get("/overview", summary="Due today, new cards, collections by subject and topic, streak and settings")
async def overview(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    now = _now()
    # three rounds of lookups instead of four (measured live: 1–2.5 s, each Supabase call ≈ 0.3–0.5 s from here):
    # the review history and settings do not depend on the course, today's new cards come from that history
    ctx, settings, recent = await asyncio.gather(
        _context(db), repo.settings(db), repo.reviews(db, since=(now - timedelta(days=61)).isoformat(), limit=5000))
    tz = zone(settings["timezone"])
    start = day_start(now, tz)
    today_ids = {r["card_id"] for r in recent if srs.parse(r["reviewed_at"]) >= start}  # type: ignore[operator]
    rows, subject_rows, new_today = await asyncio.gather(
        repo.cards(db, ctx["id"]),
        db.select("subjects", {"select": "id,name", "context_id": f"eq.{ctx['id']}", "archived_at": "is.null"}),
        _new_started_today(db, start, today_ids))
    subjects = {s["id"]: s["name"] for s in subject_rows}
    topic_ids = sorted({c["topic_id"] for c in rows if c.get("topic_id")})
    titles = {t["id"]: t["title"] for t in await db.select("syllabus_topics", {
        "select": "id,title", "id": f"in.({','.join(topic_ids)})"})} if topic_ids else {}
    active = [c for c in rows if not c["suspended"]]
    due = [c for c in active if _due(c, now)]
    fresh = [c for c in active if not c["reps"]]
    groups: dict[str | None, dict[str, Any]] = {}
    for c in rows:
        sid = c.get("subject_id")
        g = groups.setdefault(sid, {"subject_id": sid, "name": subjects.get(sid or "", ""), "total": 0, "due": 0,
                                    "new": 0, "difficult": 0, "topics": {}})
        g["total"] += 1
        g["due"] += 1 if _due(c, now) else 0
        g["new"] += 1 if not c["reps"] and not c["suspended"] else 0
        g["difficult"] += 1 if c["reps"] and srs.is_difficult(c) else 0
        if c.get("topic_id"):
            t = g["topics"].setdefault(c["topic_id"], {"topic_id": c["topic_id"],
                                                       "title": titles.get(c["topic_id"], ""), "total": 0, "due": 0})
            t["total"] += 1
            t["due"] += 1 if _due(c, now) else 0
    collections = sorted(({**g, "topics": sorted(g["topics"].values(), key=lambda t: -t["total"])[:30]}
                          for g in groups.values()), key=lambda g: (g["subject_id"] is None, -g["due"], -g["total"]))
    days = {srs.parse(r["reviewed_at"]).astimezone(tz).date() for r in recent}  # type: ignore[union-attr]
    streak, day = 0, now.astimezone(tz).date()
    if day not in days:
        day -= timedelta(days=1)  # today not done yet: the streak still counts up to yesterday
    while day in days:
        streak += 1
        day -= timedelta(days=1)
    upcoming = [srs.parse(c["due"]) for c in active if c["reps"] and not _due(c, now)]
    return {
        "counts": {
            "total": len(rows), "due": len(due), "new_waiting": len(fresh),
            "new_today": min(len(fresh), max(0, int(settings["new_per_day"]) - new_today)),
            "learning": sum(1 for c in active if c["reps"] and c["state"] in (1, 3)),
            "review": sum(1 for c in active if c["reps"] and c["state"] == 2),
            "suspended": len(rows) - len(active),
            "difficult": sum(1 for c in active if c["reps"] and srs.is_difficult(c)),
            "mature": sum(1 for c in active if c["state"] == 2 and float(c.get("stability") or 0) >= srs.MATURE_DAYS),
            "reviewed_today": sum(1 for r in recent if srs.parse(r["reviewed_at"]) >= start),  # type: ignore[operator]
        },
        "next_due": min(upcoming).isoformat() if upcoming else None,  # type: ignore[type-var]
        "streak": streak,
        "collections": collections,
        "settings": {k: settings[k] for k in ("reminders_enabled", "reminder_time", "timezone", "new_per_day",
                                              "retention")},
    }


@router.get("/queue", summary="Today's revision: due cards first, then new cards up to your daily limit")
async def queue(_: CurrentUser, db: UserDB, subject_id: UUID | None = None, topic_id: UUID | None = None,
                mode: Literal["today", "difficult"] = "today", limit: int = Query(default=60, ge=1, le=200),
                unfiled: bool = False) -> dict[str, Any]:
    """`unfiled`: with a subject, also the cards in no subject (the Revision hub reviews them with its subject)."""
    ctx = await _context(db)
    now = _now()
    settings, sched = await _schedule(db)
    rows = [c for c in await repo.cards(db, ctx["id"], subject_id=str(subject_id) if subject_id else None,
                                        topic_id=str(topic_id) if topic_id else None, unfiled=unfiled)
            if not c["suspended"]]
    if mode == "difficult":  # reviewing a difficult card early is allowed: FSRS counts the shorter gap
        picked = sorted((c for c in rows if c["reps"] and srs.is_difficult(c)),
                        key=lambda c: (-int(c["lapses"]), -float(c.get("difficulty") or 0)))[:limit]
        new_left = 0
    else:
        due = sorted((c for c in rows if _due(c, now)), key=lambda c: c["due"])
        start = day_start(now, zone(settings["timezone"]))
        new_left = max(0, int(settings["new_per_day"]) - await _new_started_today(db, start))
        fresh = sorted((c for c in rows if not c["reps"]), key=lambda c: c["created_at"])[:new_left]
        picked = (due + fresh)[:limit]
    return {"cards": [{**public(c, now, sched), "preview": srs.preview(c, now, sched)} for c in picked],
            "new_left": new_left, "now": now.isoformat()}


@router.post("/cards/{card_id}/review", summary="Record Again / Hard / Good / Easy and schedule the next review")
async def review_card(card_id: UUID, body: ReviewIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    card = await _card_or_404(db, card_id)
    if card["suspended"]:
        raise AppError("SUSPENDED", "This card is paused. Resume it to review.", status.HTTP_409_CONFLICT)
    settings, sched = await _schedule(db)
    now = _now()
    values, log = srs.review(card, body.rating, now, sched, body.duration_ms)
    updated = await repo.update_card(db, card["id"], values) or {**card, **values}
    await repo.add_review(db, log)
    return {"card": {**public(updated, now, sched), "preview": srs.preview(updated, now, sched)},
            "interval_s": log["interval_s"], "lapse": values["lapses"] > int(card["lapses"])}


@router.post("/sessions/done", summary="Finish a revision session (recorded in your activity)")
async def session_done(body: SessionDoneIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    now = _now()
    since = max(body.started_at.astimezone(UTC) if body.started_at.tzinfo else body.started_at.replace(tzinfo=UTC),
                now - timedelta(hours=6))
    done = await repo.reviews(db, since=since.isoformat(), limit=2000)
    if not done:
        return {"reviewed": 0, "forgotten": 0, "minutes": 0}
    forgotten = sum(1 for r in done if r["rating"] == 1 and r["state_before"] == 2)
    minutes = max(1, round((now - min(srs.parse(r["reviewed_at"]) for r in done)).total_seconds() / 60))  # type: ignore[type-var,operator]
    result = {"reviewed": len(done), "cards": len({r["card_id"] for r in done}), "forgotten": forgotten,
              "again": sum(1 for r in done if r["rating"] == 1), "minutes": minutes}
    await _log(db, ctx["id"], "revision.session_completed", str(body.subject_id) if body.subject_id else None, result)
    return result


# ----------------------------------------------------------------- cards
@router.get("/cards", summary="Your cards (filter by subject, topic, note, AI / mine, stage; search)")
async def list_cards(
    _: CurrentUser, db: UserDB, subject_id: UUID | None = None, topic_id: UUID | None = None,
    note_id: UUID | None = None, origin: Literal["ai", "mine"] | None = None,
    state: Literal["all", "due", "new", "learning", "review", "difficult", "suspended"] = "all",
    q: str | None = Query(default=None, max_length=100), section: int | None = Query(default=None, ge=1, le=2),
    unfiled: bool = False,
) -> dict[str, Any]:
    """`section`: only the cards of that section (1: from your syllabus, 2: from your notes). `unfiled`: with a
    subject, also the cards in no subject."""
    ctx = await _context(db)
    now = _now()
    _settings, sched = await _schedule(db)
    rows = await repo.cards(db, ctx["id"], subject_id=str(subject_id) if subject_id else None,
                            topic_id=str(topic_id) if topic_id else None, note_id=str(note_id) if note_id else None,
                            unfiled=unfiled)
    words = [w for w in (q or "").lower().split() if w][:8]
    out = []
    for c in rows:
        if origin and c["origin"] != origin:
            continue
        if section and public(c, now)["section"] != section:
            continue
        if state == "suspended" and not c["suspended"]:
            continue
        if state not in ("all", "suspended") and c["suspended"]:
            continue
        if state == "due" and not _due(c, now):
            continue
        if state == "difficult" and not (c["reps"] and srs.is_difficult(c)):
            continue
        if state in ("new", "learning", "review") and srs.stage(c) != state and not (
                state == "learning" and srs.stage(c) == "relearning"):
            continue
        text = f"{c['front']} {c['back']}".lower()
        if words and not all(w in text for w in words):
            continue
        out.append(public(c, now, sched))
    return {"cards": out[:1000], "total": len(out)}


@router.post("/cards", status_code=status.HTTP_201_CREATED, summary="Write your own card")
async def create_card(body: CardIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _place(db, ctx["id"], body.subject_id, body.topic_id)
    front, back = " ".join(body.front.split()), body.back.strip()
    made, existed = await repo.insert_cards(db, [{
        "context_id": ctx["id"], **place, "origin": "mine", "grounding": "mine", "section": 2, "level": body.level,
        "kind": "custom", "front": front, "back": back, "sources": [], "language": body.language,
        "fingerprint": writer.fingerprint(front)}])
    if existed:
        raise AppError("DUPLICATE", "You already have a card with this front.", status.HTTP_409_CONFLICT)
    await repo.ensure_settings(db)
    await _log(db, ctx["id"], "revision.cards_made", place["subject_id"], {"count": 1, "how": "mine",
                                                                            "title": front[:120]}, made[0]["id"])
    return {"card": public(made[0], _now())}


@router.patch("/cards/{card_id}", summary="Edit a card, or pause / resume it")
async def update_card(card_id: UUID, body: CardUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    card = await _card_or_404(db, card_id)
    values: dict[str, Any] = {}
    if body.front is not None:
        values["front"] = " ".join(body.front.split())
        values["fingerprint"] = writer.fingerprint(values["front"])
    if body.back is not None:
        values["back"] = body.back.strip()
    if body.suspended is not None:
        values["suspended"] = body.suspended
    if not values:
        return {"card": public(card, _now())}
    updated = await repo.update_card(db, card["id"], values)
    return {"card": public(updated or {**card, **values}, _now())}


@router.delete("/cards/{card_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a card and its history")
async def delete_card(card_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    card = await _card_or_404(db, card_id)
    await repo.delete_card(db, card["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


async def _allowance(db: UserDB, context_id: str) -> None:
    if await repo.ai_cards_since(db, context_id, ai_budget.today_start_utc()) >= ai_budget.DAILY["cards"]:
        raise ai_budget.limit_reached("cards")


def _llm() -> Any:
    llm = get_practice_llm()
    if llm is None:
        raise AppError("AI_NOT_CONFIGURED", "Revision cards are not set up on the server yet.",
                       status.HTTP_503_SERVICE_UNAVAILABLE)
    return llm


async def _save(db: UserDB, ctx: dict[str, Any], made: dict[str, Any], *, subject_id: str | None,
                topic_id: str | None, note_id: str | None, hits: list[dict[str, Any]],
                allowed_topics: set[str] | None, how: str, title: str, section: Literal[1, 2]) -> dict[str, Any]:
    by_chunk = {h["chunk_id"]: h for h in hits}
    rows = []
    for c in made["cards"]:
        s = c["source"]
        hit = by_chunk.get((s.get("chunk_ids") or [None])[0])
        topics = [t for t in ((hit or {}).get("confirmed_topic_ids") or []) + ((hit or {}).get("topic_ids") or [])
                  if allowed_topics is None or t in allowed_topics]
        grounding = "note" if s.get("kind") == "note" else ("general" if s.get("kind") == "open" else "material")
        rows.append({"context_id": ctx["id"], "subject_id": subject_id,
                     "topic_id": topic_id or (topics[0] if topics else None), "note_id": note_id, "origin": "ai",
                     "section": section, "grounding": grounding, "level": c["level"], "kind": c["kind"],
                     "front": c["front"],
                     "back": c["back"], "language": c["language"], "fingerprint": c["fingerprint"],
                     "sources": [{**writer.public_source(s, hit), "ref": "S1"}]})
    new, existed = await repo.insert_cards(db, rows)
    if new:
        await repo.ensure_settings(db)
        await _log(db, ctx["id"], "revision.cards_made", subject_id, {"count": len(new), "how": how,
                                                                      "title": title[:120]})
    now = _now()
    return {"cards": [public(c, now) for c in new], "made": {"new": len(new), "already_had": existed,
                                                              "rejected": made["rejected"]}}


@router.post("/cards/generate", status_code=status.HTTP_201_CREATED, dependencies=[ai_route("cards")],
             summary="AI cards on a topic / unit / subject from your materials, at the level you choose")
async def generate_cards(body: GenerateIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _scope(db, ctx["id"], body)  # type: ignore[arg-type] — the same subject / unit / topic fields
    await _allowance(db, ctx["id"])
    llm = _llm()
    subject_id = place["subject"]["id"]
    groq = get_groq_services()
    try:
        got = await writer.material_sources(db, about=place["about"], level=body.level, topic_id=place["topic_id"],
                                            subject_id=subject_id, groq=groq,
                                            section=body.section)
        made = await writer.write_cards(sources=got["sources"], about=place["about"], level=body.level,
                                        count=body.count, existing=await repo.fronts(db, ctx["id"], subject_id),
                                        language=body.language, llm=llm, groq=groq, sarvam=get_sarvam(),
                                        embedder=get_embeddings())
    except practice_gen.NotEnoughMaterial as exc:
        raise AppError("NOT_ENOUGH_MATERIAL",
                       "Not enough material to make cards. Upload a book or slides, or pick one topic.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT) from exc
    except ProviderError as exc:
        raise AppError("AI_BUSY", "The AI service is busy right now. Try again in a minute.",
                       status.HTTP_503_SERVICE_UNAVAILABLE) from exc
    if not made["cards"]:
        raise _no_cards(made["rejected"])
    out = await _save(db, ctx, made, subject_id=subject_id, topic_id=place["topic_id"], note_id=None,
                      hits=got["hits"], allowed_topics=place["topics"], how="ai", title=place["title"],
                      section=body.section)
    return {**out, "made": {**out["made"], "grounding": got["grounding"], "level_match": got["level_match"]}}


def _no_cards(rejected: dict[str, int]) -> AppError:
    """No card was made — say why in plain words (the reasons are in details)."""
    if not rejected:  # the AI found nothing it could ask about (found live: only short stubs to work from)
        message = "Nothing here could be turned into cards. Pick one topic, or upload a book or slides."
    elif set(rejected) == {writer.DUPLICATE}:
        message = "You already have these cards. Try another topic or level."
    else:
        message = "No card passed the checks. Try again or pick another level."
    return AppError("NO_CARDS", message, status.HTTP_422_UNPROCESSABLE_CONTENT, details={"rejected": rejected})


def _about_course(rejected: dict[str, int]) -> AppError:
    return AppError("NOTE_ABOUT_COURSE",
                    "This note describes the course, not the ideas. Make cards from a topic instead.",
                    status.HTTP_422_UNPROCESSABLE_CONTENT, details={"rejected": rejected})


@router.post("/cards/from-note/{note_id}", status_code=status.HTTP_201_CREATED, dependencies=[ai_route("cards")],
             summary="Turn a note into revision cards")
async def cards_from_note(note_id: UUID, body: FromNoteIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    note = await notes_repo.get_note(db, str(note_id))
    if note is None or note["context_id"] != ctx["id"]:
        raise AppError("NOT_FOUND", "Note not found.", status.HTTP_404_NOT_FOUND)
    if len((note.get("body") or "").split()) < 25:
        raise AppError("NOTE_TOO_SHORT", "This note is too short to make cards from.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    if writer.describes_course(note.get("body") or ""):
        raise _about_course({})
    await _allowance(db, ctx["id"])
    llm = _llm()
    groq = get_groq_services()
    sources = await writer.note_sources(groq, note)
    if not sources:
        raise AppError("NOTE_TOO_SHORT", "Nothing in this note can be used for cards.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    try:
        made = await writer.write_cards(sources=sources, about=note["title"], level=body.level, count=body.count,
                                        existing=await repo.fronts(db, ctx["id"], note.get("subject_id")),
                                        language=body.language or note.get("language") or "en", llm=llm, groq=groq,
                                        sarvam=get_sarvam(), embedder=get_embeddings())
    except ProviderError as exc:
        raise AppError("AI_BUSY", "The AI service is busy right now. Try again in a minute.",
                       status.HTTP_503_SERVICE_UNAVAILABLE) from exc
    if not made["cards"]:
        rejected = made["rejected"]
        if rejected and max(rejected, key=rejected.get) == writer.ABOUT_COURSE:
            raise _about_course(rejected)
        raise _no_cards(rejected)
    return await _save(db, ctx, made, subject_id=note.get("subject_id"), topic_id=note.get("topic_id"),
                       note_id=note["id"], hits=[], allowed_topics=None, how="note", title=note["title"],
                       section=2)  # a note is the student's own


# ----------------------------------------------------------------- difficult concepts, history, analytics
@router.get("/difficult", summary="Difficult concepts: cards you forget again and again, or find hard")
async def difficult(_: CurrentUser, db: UserDB, subject_id: UUID | None = None,
                    unfiled: bool = False) -> dict[str, Any]:
    """`unfiled`: with a subject, also the cards in no subject (the Revision hub reviews them with its subject)."""
    ctx = await _context(db)
    now = _now()
    rows = [c for c in await repo.cards(db, ctx["id"], subject_id=str(subject_id) if subject_id else None,
                                        unfiled=unfiled)
            if c["reps"] and srs.is_difficult(c) and not c["suspended"]]
    rows.sort(key=lambda c: (-int(c["lapses"]), -float(c.get("difficulty") or 0)))
    forgotten = [c for c in rows if c["lapses"]]
    return {"cards": [public(c, now) for c in rows[:100]], "forgotten": len(forgotten),
            "lapses": sum(int(c["lapses"]) for c in rows)}


@router.get("/history", summary="Your reviews, newest first")
async def history(_: CurrentUser, db: UserDB, before: datetime | None = None,
                  limit: int = Query(default=50, ge=1, le=200)) -> dict[str, Any]:
    ctx = await _context(db)
    rows = await repo.reviews(db, before=before.isoformat() if before else None, limit=limit)
    ids = sorted({r["card_id"] for r in rows})
    cards = {c["id"]: c for c in await db.select("revision_cards", {
        "select": "id,front,subject_id,context_id", "id": f"in.({','.join(ids)})"})} if ids else {}
    out = [{**r, "front": cards[r["card_id"]]["front"], "subject_id": cards[r["card_id"]]["subject_id"]}
           for r in rows if r["card_id"] in cards and cards[r["card_id"]]["context_id"] == ctx["id"]]
    return {"reviews": out, "next_before": rows[-1]["reviewed_at"] if len(rows) == limit else None}


@router.get("/stats", summary="Retention analytics and the schedule calendar")
async def stats(_: CurrentUser, db: UserDB, days: int = Query(default=30, ge=7, le=180),
                subject_id: UUID | None = None, unfiled: bool = False) -> dict[str, Any]:
    """`unfiled`: with a subject, also the cards in no subject (the Revision hub reviews them with its subject)."""
    ctx = await _context(db)
    now = _now()
    settings, sched = await _schedule(db)
    tz = zone(settings["timezone"])
    start = day_start(now, tz)
    rows = await repo.cards(db, ctx["id"], subject_id=str(subject_id) if subject_id else None, unfiled=unfiled)
    by_id = {c["id"]: c for c in rows}
    since = start - timedelta(days=days - 1)
    done = [r for r in await repo.reviews(db, since=since.isoformat(), limit=20000) if r["card_id"] in by_id]
    per_day: dict[date, dict[str, int]] = defaultdict(lambda: {"reviews": 0, "again": 0, "checked": 0,
                                                                "recalled": 0})
    for r in done:
        d = per_day[srs.parse(r["reviewed_at"]).astimezone(tz).date()]  # type: ignore[union-attr]
        d["reviews"] += 1
        d["again"] += 1 if r["rating"] == 1 else 0
        if r["state_before"] == 2:  # true retention: only cards that were already learned
            d["checked"] += 1
            d["recalled"] += 1 if r["rating"] > 1 else 0
    today = now.astimezone(tz).date()
    daily = []
    for i in range(days - 1, -1, -1):
        day = today - timedelta(days=i)
        d = per_day.get(day, {"reviews": 0, "again": 0, "checked": 0, "recalled": 0})
        daily.append({"date": day.isoformat(), "reviews": d["reviews"], "again": d["again"],
                      "retention": round(d["recalled"] / d["checked"], 3) if d["checked"] else None})
    checked = [r for r in done if r["state_before"] == 2]
    active = [c for c in rows if not c["suspended"] and c["reps"]]
    forecast: Counter[str] = Counter()
    for c in active:
        due_day = max(srs.parse(c["due"]).astimezone(tz).date(), today)  # type: ignore[union-attr]
        if (due_day - today).days < 14:
            forecast[due_day.isoformat()] += 1
    recalls = [r for c in active if (r := srs.retrievability(c, now, sched)) is not None]
    subjects = {s["id"]: s["name"] for s in await db.select("subjects", {"select": "id,name",
                                                                         "context_id": f"eq.{ctx['id']}"})}
    per_subject: dict[str, list[int]] = defaultdict(list)
    for r in checked:
        sid = by_id[r["card_id"]].get("subject_id")
        if sid:
            per_subject[sid].append(1 if r["rating"] > 1 else 0)
    ratings = Counter(r["rating"] for r in done)
    return {
        "days": days,
        "reviews": len(done),
        "retention": round(sum(1 for r in checked if r["rating"] > 1) / len(checked), 3) if checked else None,
        "target": settings["retention"],
        "average_recall": round(sum(recalls) / len(recalls), 3) if recalls else None,
        "ratings": {name: ratings.get(i, 0) for i, name in enumerate(("again", "hard", "good", "easy"), start=1)},
        "daily": daily,
        "forecast": [{"date": (today + timedelta(days=i)).isoformat(),
                      "due": forecast.get((today + timedelta(days=i)).isoformat(), 0)} for i in range(14)],
        "stages": dict(Counter(srs.stage(c) for c in rows if not c["suspended"])),
        "mature": sum(1 for c in active if c["state"] == 2 and float(c.get("stability") or 0) >= srs.MATURE_DAYS),
        "subjects": sorted(({"subject_id": sid, "name": subjects.get(sid, ""), "checked": len(v),
                             "retention": round(sum(v) / len(v), 3)} for sid, v in per_subject.items()),
                           key=lambda s: s["retention"]),
    }


# ----------------------------------------------------------------- settings (Settings › Notifications)
@router.get("/settings", summary="Due reminders and daily limits")
async def get_settings(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    s = await repo.settings(db)
    return {k: s[k] for k in ("reminders_enabled", "reminder_time", "timezone", "new_per_day", "retention")}


@router.put("/settings", summary="Change due reminders (on/off, time, time zone) and daily limits")
async def put_settings(body: SettingsIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    values = body.model_dump(exclude_none=True)
    if "timezone" in values:
        try:
            ZoneInfo(values["timezone"])
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise AppError("BAD_TIMEZONE", "Unknown time zone.", status.HTTP_422_UNPROCESSABLE_CONTENT) from exc
    if "reminder_time" in values:
        values["reminder_time"] += ":00"
    current = await repo.settings(db)
    saved = await repo.save_settings(db, {**{k: current[k] for k in ("reminders_enabled", "reminder_time", "timezone",
                                                                    "new_per_day", "retention")}, **values})
    return {k: saved[k] for k in ("reminders_enabled", "reminder_time", "timezone", "new_per_day", "retention")}


# ----------------------------------------------------------------- personal FSRS settings (U5)
class PersonalIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool


async def _personal(db: UserDB) -> dict[str, Any]:
    """Where the student's own settings stand, with the numbers each statement is based on."""
    saved, counted, running = await asyncio.gather(
        personal.row(db), db.rpc("revision_spaced_reviews"),
        db.select("processing_jobs", {"select": "id,status", "kind": "eq.fit_revision",
                                      "status": "in.(queued,running)", "limit": "1"}))
    counted = int(counted or 0)
    working = bool(running)
    state = "working" if working else "not_enough" if counted < personal.NEEDED and not saved else (
        "kept" if saved and saved["kept"] else "defaults_better" if saved else "ready")
    return {"status": state, "counted": counted, "needed": personal.NEEDED,
            # worth fitting again once there is a tenth more to learn from
            "can_fit": not working and counted >= personal.NEEDED and (not saved or counted >= saved["reviews"] * 1.1),
            "in_use": personal.in_use(saved) is not None,
            "result": {k: saved[k] for k in ("kept", "enabled", "reviews", "held_out", "loss_default", "loss_personal",
                                             "fitted_at")} if saved else None}


@router.get("/personal", summary="Your own FSRS settings: how many reviews there are, and if they beat the defaults")
async def get_personal(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    return await _personal(db)


@router.post("/personal/fit", status_code=status.HTTP_202_ACCEPTED, dependencies=[limited("fit_revision", 3)],
             summary="Work out your own FSRS settings in the background")
async def fit_personal(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    now = await _personal(db)
    if now["counted"] < personal.NEEDED:
        raise AppError("NOT_ENOUGH_REVIEWS", f"Not enough reviews yet: {now['counted']} of {personal.NEEDED}.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT, details={"counted": now["counted"],
                                                                      "needed": personal.NEEDED})
    if now["can_fit"]:
        await jobs.enqueue(db, "fit_revision", {}, dedupe="fit_revision")
        now = {**now, "status": "working", "can_fit": False}
    return now


@router.patch("/personal", summary="Use your own settings, or go back to the defaults")
async def switch_personal(body: PersonalIn, user: CurrentUser, db: UserDB) -> dict[str, Any]:
    rows = await db.update("revision_personal", {"enabled": body.enabled}, {"user_id": f"eq.{user.id}"})
    if not rows:
        raise AppError("NOT_FOUND", "Your own settings are not worked out yet.", status.HTTP_404_NOT_FOUND)
    return await _personal(db)
