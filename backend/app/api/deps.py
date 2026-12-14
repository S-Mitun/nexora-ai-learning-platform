"""Request dependencies: verified user and an RLS-bound database client."""

from __future__ import annotations

from functools import lru_cache
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import get_settings
from app.core.security import AuthenticatedUser, AuthError, JWKSCache, TokenVerifier
from app.db.storage import StorageClient
from app.db.supabase import SupabaseRest
from app.providers import usage

_bearer = HTTPBearer(auto_error=False, description="Supabase access token")


@lru_cache
def get_jwks_cache() -> JWKSCache:
    settings = get_settings()
    if not settings.jwks_url:
        raise RuntimeError("SUPABASE_URL is not configured")
    return JWKSCache(settings.jwks_url, ttl_seconds=settings.JWKS_CACHE_SECONDS)


@lru_cache
def get_token_verifier() -> TokenVerifier:
    return TokenVerifier(get_settings(), get_jwks_cache())


def _unauthorized(reason: str) -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED, detail=f"Authentication required: {reason}.",
        headers={"WWW-Authenticate": "Bearer"},
    )


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    verifier: Annotated[TokenVerifier, Depends(get_token_verifier)],
) -> AuthenticatedUser:
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise _unauthorized("missing bearer token")
    try:
        return await verifier.verify(credentials.credentials)
    except AuthError as exc:
        raise _unauthorized(exc.reason) from exc


CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]


def get_user_db(user: CurrentUser) -> SupabaseRest:
    settings = get_settings()
    if not settings.supabase_configured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Supabase is not configured.")
    assert settings.SUPABASE_URL and settings.SUPABASE_PUBLISHABLE_KEY
    db = SupabaseRest(settings.SUPABASE_URL, settings.SUPABASE_PUBLISHABLE_KEY, user.token)
    usage.attach(db)  # AI calls of this request are recorded as this student's
    return db


UserDB = Annotated[SupabaseRest, Depends(get_user_db)]


def get_user_storage(user: CurrentUser) -> StorageClient:
    settings = get_settings()
    if not settings.supabase_configured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Supabase is not configured.")
    assert settings.SUPABASE_URL and settings.SUPABASE_PUBLISHABLE_KEY
    return StorageClient(settings.SUPABASE_URL, settings.SUPABASE_PUBLISHABLE_KEY, user.token)


UserStorage = Annotated[StorageClient, Depends(get_user_storage)]
