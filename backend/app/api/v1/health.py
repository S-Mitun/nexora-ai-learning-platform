"""Health check API endpoints."""

from datetime import UTC, datetime

from fastapi import APIRouter, status

from app.core.config import settings
from app.schemas.health import HealthResponse

router = APIRouter()


@router.get(
    "/health",
    response_model=HealthResponse,
    status_code=status.HTTP_200_OK,
    summary="Process Health Check",
    description=(
        "Returns live application process information, service version, and environment mode."
    ),
)
async def get_health() -> HealthResponse:
    """Return process health metadata.

    Note: This returns application process health only; external integrations
    (Supabase, Vector DB, LLM) are intentionally not checked at this foundation stage.
    """
    return HealthResponse(
        status="healthy",
        service=settings.PROJECT_NAME,
        version=settings.VERSION,
        environment=settings.ENVIRONMENT,
        timestamp=datetime.now(UTC).isoformat(),
    )
