"""Health check API endpoints."""

from datetime import UTC, datetime

import httpx
from fastapi import APIRouter, status
from fastapi.responses import JSONResponse

from app.api.deps import get_jwks_cache
from app.core.config import settings
from app.db.supabase import shared_http_client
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


@router.get("/health/ready", summary="Readiness: Supabase Auth, signing keys")
async def get_readiness() -> JSONResponse:
    """Checks the dependencies a request needs: Supabase reachable and JWKS signing keys loadable."""
    checks: dict[str, str] = {}
    if not settings.supabase_configured:
        checks["supabase"] = "not_configured"
    else:
        try:
            response = await shared_http_client().get(
                f"{settings.SUPABASE_URL}/auth/v1/health",
                headers={"apikey": settings.SUPABASE_PUBLISHABLE_KEY or ""},
            )
            checks["supabase_auth"] = "ok" if response.status_code == 200 else f"http_{response.status_code}"
        except httpx.HTTPError:
            checks["supabase_auth"] = "unreachable"
        checks["jwks"] = "ok" if await get_jwks_cache().reachable() else "unreachable"
    ready = all(v == "ok" for v in checks.values())
    return JSONResponse(
        {"status": "ready" if ready else "degraded", "checks": checks},
        status_code=status.HTTP_200_OK if ready else status.HTTP_503_SERVICE_UNAVAILABLE,
    )
