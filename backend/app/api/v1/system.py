"""System information endpoints (no secrets are ever returned)."""

from typing import Any

from fastapi import APIRouter

from app.core.config import get_settings
from app.providers.registry import provider_status

router = APIRouter(prefix="/system")


@router.get("/providers", summary="Active AI providers and fallbacks")
async def get_providers() -> dict[str, Any]:
    return provider_status(get_settings())
