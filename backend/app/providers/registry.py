"""Builds the configured provider instances and reports their status (never secrets)."""

from __future__ import annotations

from functools import lru_cache
from typing import Any

from app.core.config import Settings, get_settings
from app.providers.embeddings import GeminiEmbeddings, LocalEmbeddings
from app.providers.llm import FallbackLLM, GroqLLM, OllamaLLM


def _secret(value: Any) -> str | None:
    return value.get_secret_value() if value is not None else None


def build_llm(settings: Settings) -> FallbackLLM | None:
    """Groq first (if configured), Ollama as local fallback."""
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


@lru_cache
def get_llm() -> FallbackLLM | None:
    return build_llm(get_settings())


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
            "ocr_chain": (["sarvam"] if settings.SARVAM_API_KEY else []) + ["tesseract"],
            "translation": "sarvam" if settings.SARVAM_API_KEY else None,
        },
        "supabase": {"configured": settings.supabase_configured},
    }
