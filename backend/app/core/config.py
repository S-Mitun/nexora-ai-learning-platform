"""Application configuration using Pydantic Settings."""

from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent.parent


class Settings(BaseSettings):
    """Nexora application settings model."""

    PROJECT_NAME: str = "Nexora API"
    VERSION: str = "0.1.0"
    DESCRIPTION: str = "AI-Powered Personalized Learning and Knowledge Workspace Backend"
    API_V1_PREFIX: str = "/api/v1"

    # Environment
    ENVIRONMENT: str = Field(default="development", description="Runtime environment")
    DEBUG: bool = Field(default=True, description="Debug mode flag")

    # Server Bindings
    HOST: str = Field(default="127.0.0.1", description="Server host interface")
    PORT: int = Field(default=8000, description="Server port")

    # CORS Configuration
    CORS_ORIGINS: list[str] = Field(
        default=["http://localhost:5173", "http://127.0.0.1:5173"],
        description="Allowed CORS origin URLs",
    )

    # Deferred Settings (Placeholders for upcoming milestones)
    SUPABASE_URL: str | None = None
    SUPABASE_ANON_KEY: str | None = None
    SUPABASE_JWT_SECRET: str | None = None

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )


settings = Settings()
