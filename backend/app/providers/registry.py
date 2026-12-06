"""Builds the configured provider instances and reports their status (never secrets)."""

from __future__ import annotations

from functools import lru_cache
from typing import Any

from app.core.config import Settings, get_settings
from app.providers.embeddings import GeminiEmbeddings, LocalEmbeddings
from app.providers.gemini import GeminiChat, GeminiText
from app.providers.groq_services import GroqServices
from app.providers.llm import FallbackLLM, GroqLLM, OllamaLLM
from app.providers.sarvam import SarvamClient
from app.providers.tesseract import Tesseract


def _secret(value: Any) -> str | None:
    return value.get_secret_value() if value is not None else None


def build_llm(settings: Settings) -> FallbackLLM | None:
    """Groq first (if configured): gpt-oss, then a backup model with its own free allowance; Ollama last (local)."""
    chain: list[GroqLLM | OllamaLLM] = []
    groq = GroqLLM(
        _secret(settings.GROQ_API_KEY),
        model=settings.GROQ_MODEL,
        fast_model=settings.GROQ_FAST_MODEL,
        base_url=settings.GROQ_BASE_URL,
        timeout=settings.LLM_TIMEOUT_SECONDS,
    )
    ollama = OllamaLLM(base_url=settings.OLLAMA_BASE_URL, model=settings.OLLAMA_MODEL)
    if settings.LLM_PROVIDER == "groq":
        if groq.configured:
            chain.append(groq)
            if settings.GROQ_BACKUP_MODEL:
                chain.append(GroqLLM(_secret(settings.GROQ_API_KEY), model=settings.GROQ_BACKUP_MODEL,
                                     fast_model=settings.GROQ_BACKUP_MODEL, base_url=settings.GROQ_BASE_URL,
                                     timeout=settings.LLM_TIMEOUT_SECONDS))
        chain.append(ollama)
    elif settings.LLM_PROVIDER == "ollama":
        chain.append(ollama)
    return FallbackLLM(chain) if chain else None


def build_embeddings(settings: Settings) -> GeminiEmbeddings | LocalEmbeddings | None:
    """Exactly one active embedding space — vectors from different models never mix.

    There is deliberately no silent per-request fallback: switching providers changes the
    embedding space and requires re-embedding (handled by the 11R re-embed job).
    """
    if settings.EMBEDDING_PROVIDER == "none":
        return None
    gemini = GeminiEmbeddings(
        _secret(settings.GEMINI_API_KEY),
        model=settings.GEMINI_EMBEDDING_MODEL,
        dim=settings.GEMINI_EMBEDDING_DIM,
        base_url=settings.GEMINI_BASE_URL,
    )
    if settings.EMBEDDING_PROVIDER == "gemini" and gemini.configured:
        return gemini
    return LocalEmbeddings(model=settings.LOCAL_EMBEDDING_MODEL, dim=settings.LOCAL_EMBEDDING_DIM)


def build_sarvam(settings: Settings) -> SarvamClient:
    return SarvamClient(
        _secret(settings.SARVAM_API_KEY),
        base_url=settings.SARVAM_BASE_URL,
        translate_model=settings.SARVAM_TRANSLATE_MODEL,
        stt_model=settings.SARVAM_STT_MODEL,
        tts_model=settings.SARVAM_TTS_MODEL,
        chat_model=settings.SARVAM_CHAT_MODEL,
    )


def build_gemini_text(settings: Settings) -> GeminiText:
    return GeminiText(
        _secret(settings.GEMINI_API_KEY), model=settings.GEMINI_TEXT_MODEL, base_url=settings.GEMINI_BASE_URL,
        timeout=240.0,  # a full article is long output; a busy model fails fast (503), a working one may need minutes
    )


@lru_cache
def get_gemini_text() -> GeminiText:
    return build_gemini_text(get_settings())


def build_gemini_fast(settings: Settings) -> GeminiText:
    """The quick writer for topic articles: flash-lite models first (an article in ~6-19 s), full flash last."""
    return GeminiText(
        _secret(settings.GEMINI_API_KEY), model=settings.GEMINI_FAST_MODEL, base_url=settings.GEMINI_BASE_URL,
        fallback_models=("gemini-3.1-flash-lite", "gemini-flash-lite-latest", settings.GEMINI_TEXT_MODEL),
        timeout=30.0,
    )


@lru_cache
def get_gemini_fast() -> GeminiText:
    return build_gemini_fast(get_settings())


def build_groq_services(settings: Settings) -> GroqServices:
    return GroqServices(
        _secret(settings.GROQ_API_KEY),
        base_url=settings.GROQ_BASE_URL,
        reasoning_model=settings.GROQ_MODEL,
        tools_model=settings.GROQ_FAST_MODEL,
        vision_model=settings.GROQ_VISION_MODEL,
        safety_model=settings.GROQ_SAFETY_MODEL,
        prompt_guard_model=settings.GROQ_PROMPT_GUARD_MODEL,
        stt_model=settings.GROQ_STT_MODEL,
        stt_translate_model=settings.GROQ_STT_TRANSLATE_MODEL,
        tts_model=settings.GROQ_TTS_MODEL,
        tts_voice=settings.GROQ_TTS_VOICE,
    )


@lru_cache
def get_sarvam() -> SarvamClient:
    return build_sarvam(get_settings())


@lru_cache
def get_groq_services() -> GroqServices:
    return build_groq_services(get_settings())


@lru_cache
def get_tesseract() -> Tesseract:
    settings = get_settings()
    return Tesseract(settings.TESSERACT_CMD, languages=settings.TESSERACT_LANGS)


def capabilities(settings: Settings) -> list[dict[str, Any]]:
    """What each AI capability uses and whether it is configured — model ids only, never keys."""
    groq = settings.GROQ_API_KEY is not None
    sarvam = settings.SARVAM_API_KEY is not None
    tesseract = Tesseract(settings.TESSERACT_CMD, languages=settings.TESSERACT_LANGS).configured
    gemini = settings.GEMINI_API_KEY is not None

    def cap(
        key: str, provider: str, model: str | None, configured: bool, used_for: str, note: str | None = None
    ) -> dict:
        return {
            "key": key,
            "provider": provider,
            "model": model,
            "configured": configured,
            "used_for": used_for,
            "note": note,
        }

    return [
        cap("text_generation", "groq", settings.GROQ_MODEL, groq, "syllabus structuring (07R), notes, answers (13R+)"),
        cap("reasoning", "groq", settings.GROQ_MODEL, groq, "explanations, practice grading (13R, 15R)"),
        cap("vision_ocr", "groq", settings.GROQ_VISION_MODEL, groq, "reading images and diagrams in materials (09R)"),
        cap("moderation", "groq", settings.GROQ_SAFETY_MODEL, groq, "checking what students send to AI (13R)"),
        cap(
            "prompt_injection",
            "groq",
            settings.GROQ_PROMPT_GUARD_MODEL,
            groq,
            "screening syllabus/material text before AI",
        ),
        cap("speech_to_text", "groq", settings.GROQ_STT_MODEL, groq, "voice questions in English (20R)"),
        cap(
            "speech_translate", "groq", settings.GROQ_STT_TRANSLATE_MODEL, groq, "speech in any language → English text"
        ),
        cap(
            "text_to_speech_en",
            "groq",
            settings.GROQ_TTS_MODEL,
            groq,
            "English read-aloud (optional)",
            "accept the model terms in the Groq console to enable",
        ),
        cap(
            "builtin_tools",
            "groq",
            settings.GROQ_FAST_MODEL,
            groq,
            "web search / Python on Groq's servers (Research mode)",
        ),
        cap(
            "remote_mcp",
            "groq",
            settings.GROQ_MODEL,
            groq and bool(settings.GROQ_MCP_SERVER_URL),
            "connecting the AI to an external MCP server",
            None if settings.GROQ_MCP_SERVER_URL else "set GROQ_MCP_SERVER_URL",
        ),
        cap("language_id", "sarvam", "text-lid", sarvam, "detecting the language of materials and questions"),
        cap(
            "translation",
            "sarvam",
            settings.SARVAM_TRANSLATE_MODEL,
            sarvam,
            "Tamil/Telugu versions of pages and answers",
        ),
        cap("transliteration", "sarvam", "transliterate", sarvam, "typing Tamil/Telugu in English letters"),
        cap("speech_to_text_indic", "sarvam", settings.SARVAM_STT_MODEL, sarvam, "voice questions in Indian languages"),
        cap(
            "text_to_speech",
            "sarvam",
            settings.SARVAM_TTS_MODEL,
            sarvam,
            "read-aloud in English, Tamil, Telugu and more",
        ),
        cap(
            "document_ai",
            "sarvam",
            "doc-ai parse (Sarvam Vision)",
            sarvam,
            "OCR of scanned/flattened syllabus and material pages",
        ),
        cap("document_translation", "sarvam", "translate/document", sarvam, "translating whole documents (20R)"),
        cap(
            "pronunciation_dictionary",
            "sarvam",
            settings.SARVAM_TTS_MODEL,
            sarvam,
            "correct read-aloud of terms like BFS",
        ),
        cap("chat_indic", "sarvam", settings.SARVAM_CHAT_MODEL, sarvam, "Indian-language answers (13R, 20R)"),
        cap("ocr_offline", "tesseract", settings.TESSERACT_LANGS, tesseract, "offline OCR fallback (eng+tam+tel)"),
        cap(
            "embeddings",
            "gemini",
            f"{settings.GEMINI_EMBEDDING_MODEL} ({settings.GEMINI_EMBEDDING_DIM}d)",
            gemini,
            "meaning-based search and topic matching (10R–12R)",
        ),
        cap(
            "long_context",
            "gemini",
            settings.GEMINI_TEXT_MODEL,
            gemini,
            "topic knowledge pages from many passages; background jobs (13R-K)",
        ),
        cap(
            "document_reading",
            "gemini",
            settings.GEMINI_TEXT_MODEL,
            gemini,
            "reading whole PDFs/images directly for outlines and figures (09R)",
        ),
    ]


def _with_gemini(base: FallbackLLM | None, gemini: GeminiText) -> FallbackLLM | None:
    """Gemini (its own free allowance) after the online models and before local Ollama, which is usually not
    running — found 2026-12-06: with Groq's per-minute limit used up by article builds, the assistant fell through
    to Ollama and the student only saw "busy"."""
    if not gemini.configured:
        return base
    chat = GeminiChat(gemini)
    if base is None:
        return FallbackLLM([chat])  # type: ignore[list-item]
    online = [p for p in base.providers if p.name != "ollama"]
    local = [p for p in base.providers if p.name == "ollama"]
    return FallbackLLM([*online, chat, *local])  # type: ignore[list-item]


@lru_cache
def get_llm() -> FallbackLLM | None:
    """Groq's models, then Gemini flash-lite (a few seconds), then local Ollama."""
    return _with_gemini(build_llm(get_settings()), get_gemini_fast())


@lru_cache
def get_practice_llm() -> FallbackLLM | None:
    """The chain for practice questions and grading (JSON, no streaming): the Groq models, Gemini flash-lite, then
    Gemini's larger flash model, then local Ollama."""
    return _with_gemini(get_llm(), get_gemini_text())


@lru_cache
def get_embeddings() -> GeminiEmbeddings | LocalEmbeddings | None:
    return build_embeddings(get_settings())


def provider_status(settings: Settings) -> dict[str, Any]:
    llm = build_llm(settings)
    embeddings = build_embeddings(settings)
    return {
        "llm": {
            "requested": settings.LLM_PROVIDER,
            "chain": [{"provider": p.name, "model": p.model} for p in (llm.providers if llm else [])],
            "groq_configured": settings.GROQ_API_KEY is not None,
        },
        "embeddings": {
            "requested": settings.EMBEDDING_PROVIDER,
            "active": embeddings.name if embeddings else None,
            "model": embeddings.model if embeddings else None,
            "dim": embeddings.dim if embeddings else None,
            "space": embeddings.space_key if embeddings else None,
            "gemini_configured": settings.GEMINI_API_KEY is not None,
        },
        "indic": {
            "sarvam_configured": settings.SARVAM_API_KEY is not None,
            "ocr_chain": [p.strip() for p in settings.OCR_PROVIDER_ORDER.split(",") if p.strip()],
            "translation": "sarvam" if settings.SARVAM_API_KEY else None,
        },
        "capabilities": capabilities(settings),
        "supabase": {"configured": settings.supabase_configured},
    }
