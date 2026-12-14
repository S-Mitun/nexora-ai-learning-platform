"""Language & speech services for every hub: translate, read aloud, transcribe, and what each AI capability uses.

All endpoints need a signed-in user. Inputs are size-limited; provider keys never leave the server.
"""

from __future__ import annotations

import asyncio
from typing import Annotated, Any, Literal

from fastapi import APIRouter, File, Form, Response, UploadFile, status
from pydantic import BaseModel, Field

from app.api.deps import CurrentUser, UserDB
from app.api.limits import ai_route
from app.assistant import repo as chat_repo
from app.core.config import get_settings
from app.core.errors import AppError
from app.notes import repo as notes_repo
from app.practice import repo as practice_repo
from app.providers.base import ProviderError
from app.providers.registry import capabilities, get_groq_services, get_sarvam
from app.repositories import academics as academics_repo
from app.revision import repo as revision_repo
from app.services import ai_budget

router = APIRouter(prefix="/ai")
LANGUAGE = [ai_route("language", per_minute=30)]  # read aloud, translate and voice share one limit

# Languages Nexora offers today (UI: en/ta/te; Sarvam supports more for translation and speech).
Lang = Literal["en-IN", "ta-IN", "te-IN", "hi-IN", "kn-IN", "ml-IN", "mr-IN", "bn-IN", "gu-IN", "pa-IN", "od-IN"]
MAX_TRANSLATE_CHARS = 8000
MAX_SPEAK_CHARS = 2500
MAX_AUDIO_BYTES = 10 * 1024 * 1024


def _unavailable(exc: ProviderError) -> AppError:
    return AppError(
        "AI_SERVICE_UNAVAILABLE",
        f"The language service could not complete this: {exc}",
        status.HTTP_503_SERVICE_UNAVAILABLE if exc.retryable else status.HTTP_502_BAD_GATEWAY,
    )


def _sarvam():
    client = get_sarvam()
    if not client.configured:
        raise AppError(
            "AI_NOT_CONFIGURED",
            "Translation and speech need a Sarvam API key on the server.",
            status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    return client


@router.get("/capabilities", summary="Each AI capability: provider, model and whether it is configured (no secrets)")
async def ai_capabilities(_: CurrentUser) -> dict[str, Any]:
    return {"capabilities": capabilities(get_settings())}


@router.get("/usage", summary="Your AI use today: every daily limit, the shared budget and when it starts again")
async def ai_usage(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    since = ai_budget.today_start_utc()

    async def nothing() -> int:
        return 0

    used, questions, notes, tests, cards = await asyncio.gather(
        ai_budget.usage_today(db), chat_repo.questions_today(db), notes_repo.ai_notes_today(db, since),
        practice_repo.sets_created_since(db, ctx["id"], since) if ctx else nothing(),
        revision_repo.ai_cards_since(db, ctx["id"], since) if ctx else nothing())
    made = {"assistant": questions, "notes": notes, "practice": tests, "cards": cards}
    tokens = None if used is None else int(used.get("tokens") or 0)  # None: today's use could not be read
    limit = get_settings().AI_DAILY_TOKENS
    return {
        "activities": [{"key": k, "used": min(made[k], n), "limit": n} for k, n in ai_budget.DAILY.items()],
        "budget": {"tokens": tokens, "limit": limit,
                   "share": None if tokens is None else round(min(1.0, tokens / limit), 4),
                   "calls": None if used is None else int(used.get("calls") or 0),
                   "by_purpose": {} if used is None else used.get("by_purpose") or {}},
        "resets_at": ai_budget.resets_at().isoformat(),
    }


class TranslateIn(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TRANSLATE_CHARS)
    target: Lang
    source: Lang | Literal["auto"] = "auto"


@router.post("/translate", dependencies=LANGUAGE,
             summary="Translate text (Sarvam): long text is split into safe chunks")
async def translate(body: TranslateIn, _: CurrentUser) -> dict[str, Any]:
    client = _sarvam()
    try:
        source = body.source
        if source == "auto":
            source = (await client.identify_language(body.text[:1000])).get("language_code") or "en-IN"
        if source == body.target:
            return {"text": body.text, "source": source, "target": body.target, "provider": "none"}
        text = await client.translate_long(body.text, source=source, target=body.target)
    except ProviderError as exc:
        raise _unavailable(exc) from exc
    return {
        "text": text,
        "source": source,
        "target": body.target,
        "provider": "sarvam",
        "model": client.translate_model,
    }


class SpeakIn(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_SPEAK_CHARS)
    language: Lang = "en-IN"
    pace: float = Field(default=1.0, ge=0.5, le=2.0)


@router.post("/speak", dependencies=LANGUAGE, response_class=Response,
             summary="Read text aloud (Sarvam Bulbul): returns WAV audio")
async def speak(body: SpeakIn, _: CurrentUser) -> Response:
    client = _sarvam()
    try:
        audio = await client.text_to_speech(body.text, language=body.language, pace=body.pace)
    except ProviderError as exc:
        raise _unavailable(exc) from exc
    return Response(content=audio, media_type="audio/wav", headers={"Cache-Control": "private, max-age=3600"})


@router.post("/transcribe", dependencies=LANGUAGE,
             summary="Speech to text: Indian languages via Sarvam, otherwise Groq Whisper")
async def transcribe(
    _: CurrentUser,
    file: Annotated[UploadFile, File(description="Short audio clip (≤ 10 MB; under 30 s for Indian languages)")],
    language: Annotated[str, Form()] = "unknown",
) -> dict[str, Any]:
    audio = await file.read(MAX_AUDIO_BYTES + 1)
    if not audio or len(audio) > MAX_AUDIO_BYTES:
        raise AppError("BAD_AUDIO", "Send an audio clip up to 10 MB.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    name = file.filename or "audio.wav"
    sarvam, groq = get_sarvam(), get_groq_services()
    try:
        if sarvam.configured and (language == "unknown" or language.endswith("-IN")):
            out = await sarvam.speech_to_text(audio, filename=name, language=language)
            return {**out, "provider": "sarvam"}
        if groq.configured:
            text = await groq.transcribe(
                audio, filename=name, language=language.split("-")[0] if "-" in language else None
            )
            return {"transcript": text, "language_code": language, "provider": "groq"}
    except ProviderError as exc:
        raise _unavailable(exc) from exc
    raise AppError(
        "AI_NOT_CONFIGURED", "Speech recognition needs a Sarvam or Groq API key.", status.HTTP_503_SERVICE_UNAVAILABLE
    )
