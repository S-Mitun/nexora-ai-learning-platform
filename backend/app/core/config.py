"""Application configuration (pydantic-settings).

Every external integration is configured here. Secrets are optional at import time so the
application can boot in fallback mode; `validate_for_environment` enforces what a given
environment actually requires.
"""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_DIR = BACKEND_DIR.parent

LEGACY_DATA_DIR = Path("D:/NexoraData")  # the owner's first laptop


def default_data_dir() -> Path:
    """`NexoraData` next to the repo folder, or the first laptop's `D:/NexoraData` if only that exists."""
    sibling = REPO_DIR.parent / "NexoraData"
    if not sibling.exists() and LEGACY_DATA_DIR.exists():
        return LEGACY_DATA_DIR
    return sibling


Environment = Literal["development", "test", "staging", "production"]
LLMProviderName = Literal["groq", "ollama", "none"]
EmbeddingProviderName = Literal["gemini", "local", "none"]


class Settings(BaseSettings):
    """Nexora backend settings, loaded from the environment and `backend/.env`."""

    PROJECT_NAME: str = "Nexora API"
    VERSION: str = "0.2.0"
    DESCRIPTION: str = "AI-Powered Personalised Learning Ecosystem — backend"
    API_V1_PREFIX: str = "/api/v1"

    ENVIRONMENT: Environment = "development"
    DEBUG: bool = False
    LOG_LEVEL: str = "INFO"

    HOST: str = "127.0.0.1"
    PORT: int = 8000
    CORS_ORIGINS: list[str] = Field(
        default=["http://localhost:5173", "http://127.0.0.1:5173"],
    )

    # --- Supabase -------------------------------------------------------------------------
    SUPABASE_URL: str | None = None
    SUPABASE_PUBLISHABLE_KEY: str | None = None  # browser-safe project key (sb_publishable_…)
    SUPABASE_SECRET_KEY: SecretStr | None = None  # server-only, bypasses RLS (worker/admin)
    SUPABASE_JWT_AUDIENCE: str = "authenticated"
    SUPABASE_JWT_ALGORITHMS: list[str] = Field(default=["ES256", "RS256"])
    JWKS_CACHE_SECONDS: int = 600

    # --- LLM ------------------------------------------------------------------------------
    LLM_PROVIDER: LLMProviderName = "groq"
    GROQ_API_KEY: SecretStr | None = None
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"
    GROQ_MODEL: str = "openai/gpt-oss-120b"
    GROQ_FAST_MODEL: str = "openai/gpt-oss-20b"
    # Backup answer model (its own free per-minute and daily allowance) when both gpt-oss models are rate-limited.
    GROQ_BACKUP_MODEL: str | None = "qwen/qwen3.8-27b"
    # Model ids verified live against GET /models on 2026-11-17 (retired: llama-3.x, llama-4, llama-guard, compound).
    GROQ_VISION_MODEL: str = "qwen/qwen3.8-27b"  # image understanding / OCR
    GROQ_SAFETY_MODEL: str = "openai/gpt-oss-safeguard-20b"  # policy-based content moderation
    GROQ_PROMPT_GUARD_MODEL: str = "meta-llama/llama-prompt-guard-2-86m"  # prompt-injection probability
    GROQ_STT_MODEL: str = "whisper-large-v3-turbo"
    GROQ_STT_TRANSLATE_MODEL: str = "whisper-large-v3"
    GROQ_TTS_MODEL: str = "canopylabs/orpheus-v1-english"  # needs terms accepted in the Groq console
    GROQ_TTS_VOICE: str = "hannah"
    GROQ_MCP_SERVER_URL: str | None = None  # optional remote MCP server for the Responses API (HTTPS only)
    OLLAMA_BASE_URL: str = "http://127.0.0.1:11434"
    OLLAMA_MODEL: str = "llama3.2:3b"
    LLM_TIMEOUT_SECONDS: float = 60.0

    # --- Embeddings -----------------------------------------------------------------------
    EMBEDDING_PROVIDER: EmbeddingProviderName = "local"  # 11R: offline multilingual-e5-small (ml/embedding_eval)
    GEMINI_API_KEY: SecretStr | None = None
    GEMINI_BASE_URL: str = "https://generativelanguage.googleapis.com/v1beta"
    GEMINI_EMBEDDING_MODEL: str = "gemini-embedding-001"
    GEMINI_TEXT_MODEL: str = "gemini-3.8-flash"  # long-context generation + native PDF reading
    # Topic articles: measured 2026-12-06 on this key — flash-lite writes a whole article in 6-19 s, flash in 35-70 s
    GEMINI_FAST_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_EMBEDDING_DIM: int = 768
    LOCAL_EMBEDDING_MODEL: str = "intfloat/multilingual-e5-small"
    LOCAL_EMBEDDING_DIM: int = 384

    # --- Indic language services / OCR ------------------------------------------------------
    SARVAM_API_KEY: SecretStr | None = None
    SARVAM_BASE_URL: str = "https://api.sarvam.ai"
    SARVAM_TRANSLATE_MODEL: str = "sarvam-translate:v1"  # 22 Indian languages + English
    SARVAM_STT_MODEL: str = "saaras:v4"
    SARVAM_TTS_MODEL: str = "bulbul:v3"
    SARVAM_CHAT_MODEL: str = "sarvam-105b"
    OCR_PROVIDER_ORDER: str = "sarvam,tesseract,rapidocr"  # for pages without a text layer
    TESSERACT_CMD: str | None = None
    TESSERACT_LANGS: str = "eng+tam+tel"
    # Data outside git (datasets, model weights). Empty means the default from `default_data_dir()`.
    NEXORA_DATA_DIR: str = ""
    # Nexora's own trained models. Weights live outside git; without them those checks are skipped.
    # Empty means `<NEXORA_DATA_DIR>/models/<name>`.
    LEVEL_MODEL_DIR: str = ""
    LEVEL_MODEL_V2_DIR: str = ""  # fine-tuned transformer
    LEVEL_MODEL_V3_DIR: str = ""  # tuned transformer (U4), used only when it beat v2 on the frozen test
    MAPPING_MODEL_DIR: str = ""  # page and topic scorer (gradient boosting)
    # 10R background jobs: run the worker inside the API process (set false when `python -m app.worker` runs it)
    RUN_WORKER: bool = True
    # Exact view of Office files: PDF made by PowerPoint/Word (Windows) or LibreOffice (documents/convert.py)
    OFFICE_CONVERTER: Literal["auto", "office", "libreoffice", "off"] = "auto"
    WORKER_BUILD_GAP_SECONDS: float = 60.0  # at most one background article build per minute (Groq budget)

    # --- Datasets (optional) ----------------------------------------------------------------
    HF_TOKEN: SecretStr | None = None

    # --- Limits -----------------------------------------------------------------------------
    MAX_UPLOAD_MB: int = 50
    RATE_LIMIT_PER_MINUTE: int = 120
    AI_RATE_LIMIT_PER_MINUTE: int = 20  # per student and activity (U5, shared in Postgres)
    # Tokens one student may use in a day over every AI service (U5). Large enough for the 150 questions a day that
    # were always allowed (about 5 to 6 thousand tokens each); bulk articles are what it really holds back.
    AI_DAILY_TOKENS: int = 1_000_000

    model_config = SettingsConfigDict(
        # NEXORA_ENV_FILE="" disables .env loading (hermetic tests).
        env_file=os.environ.get("NEXORA_ENV_FILE", str(BACKEND_DIR / ".env")) or None,
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
        env_ignore_empty=True,
    )

    @model_validator(mode="after")
    def _normalise(self) -> Settings:
        if self.SUPABASE_URL:
            self.SUPABASE_URL = self.SUPABASE_URL.rstrip("/")
        data = Path(self.NEXORA_DATA_DIR) if self.NEXORA_DATA_DIR else default_data_dir()
        self.NEXORA_DATA_DIR = data.as_posix()
        self.LEVEL_MODEL_DIR = self.LEVEL_MODEL_DIR or (data / "models" / "level_classifier").as_posix()
        self.LEVEL_MODEL_V2_DIR = self.LEVEL_MODEL_V2_DIR or (data / "models" / "level_classifier_v2").as_posix()
        self.LEVEL_MODEL_V3_DIR = self.LEVEL_MODEL_V3_DIR or (data / "models" / "level_classifier_v3").as_posix()
        self.MAPPING_MODEL_DIR = self.MAPPING_MODEL_DIR or (data / "models" / "mapping_scorer").as_posix()
        return self

    # --- Derived values ----------------------------------------------------------------------
    @property
    def data_dir(self) -> Path:
        """Folder outside git for datasets and model weights."""
        return Path(self.NEXORA_DATA_DIR)

    @property
    def supabase_configured(self) -> bool:
        return bool(self.SUPABASE_URL and self.SUPABASE_PUBLISHABLE_KEY)

    @property
    def jwt_issuer(self) -> str | None:
        return f"{self.SUPABASE_URL}/auth/v1" if self.SUPABASE_URL else None

    @property
    def jwks_url(self) -> str | None:
        return f"{self.SUPABASE_URL}/auth/v1/.well-known/jwks.json" if self.SUPABASE_URL else None

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT == "production"

    def validate_for_environment(self) -> list[str]:
        """Return configuration problems that must block startup in this environment."""
        problems: list[str] = []
        if self.ENVIRONMENT in ("staging", "production"):
            if not self.supabase_configured:
                problems.append("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required")
            if self.DEBUG:
                problems.append("DEBUG must be false outside development")
            if any(o.startswith("http://") and "localhost" not in o for o in self.CORS_ORIGINS):
                problems.append("CORS_ORIGINS must use https outside development")
        if self.SUPABASE_PUBLISHABLE_KEY and self.SUPABASE_PUBLISHABLE_KEY.startswith("sb_secret_"):
            problems.append("SUPABASE_PUBLISHABLE_KEY contains a secret key")
        return problems


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
