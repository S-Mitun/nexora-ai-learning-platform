"""Supabase access-token verification (asymmetric JWT via JWKS).

The backend never trusts a user id sent by the client: the identity is the `sub` claim of an
access token whose signature, issuer, audience and expiry have been verified here.
"""

from __future__ import annotations

import asyncio
import time
import uuid
from dataclasses import dataclass, field
from typing import Any

import httpx
import jwt
from jwt import PyJWK

from app.core.config import Settings


class AuthError(Exception):
    """Token rejected. `reason` is safe to show; details are never echoed back."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class AuthenticatedUser:
    id: uuid.UUID
    email: str | None
    role: str
    provider: str | None
    providers: tuple[str, ...]
    aal: str | None
    session_id: str | None
    token: str = field(repr=False)
    claims: dict[str, Any] = field(repr=False, default_factory=dict)


class JWKSCache:
    """Fetches and caches the project's JWKS; refetches (rate-limited) on an unknown `kid`."""

    def __init__(
        self, url: str, *, ttl_seconds: int = 600, min_refresh_seconds: float = 30.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._url = url
        self._ttl = ttl_seconds
        self._min_refresh = min_refresh_seconds
        self._transport = transport
        self._keys: dict[str, PyJWK] = {}
        self._fetched_at = 0.0
        self._lock = asyncio.Lock()

    async def _refresh(self) -> None:
        async with httpx.AsyncClient(timeout=5.0, transport=self._transport) as client:
            response = await client.get(self._url)
        response.raise_for_status()
        keys: dict[str, PyJWK] = {}
        for jwk in response.json().get("keys", []):
            kid = jwk.get("kid")
            if not kid:
                continue
            try:
                keys[kid] = PyJWK(jwk)
            except jwt.PyJWTError:
                continue  # unsupported key type — ignore rather than fail all verification
        self._keys = keys
        self._fetched_at = time.monotonic()

    async def get(self, kid: str) -> PyJWK:
        async with self._lock:
            age = time.monotonic() - self._fetched_at
            if not self._keys or age > self._ttl or (kid not in self._keys and age >= self._min_refresh):
                try:
                    await self._refresh()
                except httpx.HTTPError as exc:
                    if not self._keys:
                        raise AuthError("signing keys unavailable") from exc
        key = self._keys.get(kid)
        if key is None:
            raise AuthError("unknown signing key")
        return key

    async def reachable(self) -> bool:
        try:
            async with self._lock:
                await self._refresh()
            return bool(self._keys)
        except httpx.HTTPError:
            return False


class TokenVerifier:
    def __init__(self, settings: Settings, jwks: JWKSCache) -> None:
        if not settings.jwt_issuer:
            raise RuntimeError("SUPABASE_URL is not configured")
        self._issuer = settings.jwt_issuer
        self._audience = settings.SUPABASE_JWT_AUDIENCE
        self._algorithms = list(settings.SUPABASE_JWT_ALGORITHMS)
        self._jwks = jwks

    async def verify(self, token: str) -> AuthenticatedUser:
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError as exc:
            raise AuthError("malformed token") from exc
        alg = header.get("alg")
        if alg not in self._algorithms:
            raise AuthError("unsupported token algorithm")
        kid = header.get("kid")
        if not kid:
            raise AuthError("token has no key id")
        key = await self._jwks.get(kid)
        try:
            claims = jwt.decode(
                token,
                key=key.key,
                algorithms=[alg],
                audience=self._audience,
                issuer=self._issuer,
                leeway=30,
                options={"require": ["exp", "iat", "sub", "aud", "iss"]},
            )
        except jwt.ExpiredSignatureError as exc:
            raise AuthError("token expired") from exc
        except jwt.PyJWTError as exc:
            raise AuthError("invalid token") from exc

        if claims.get("role") != "authenticated":
            raise AuthError("token is not a user session")
        try:
            user_id = uuid.UUID(str(claims["sub"]))
        except ValueError as exc:
            raise AuthError("invalid subject") from exc

        app_meta = claims.get("app_metadata") or {}
        return AuthenticatedUser(
            id=user_id,
            email=claims.get("email"),
            role=claims["role"],
            provider=app_meta.get("provider"),
            providers=tuple(app_meta.get("providers") or ()),
            aal=claims.get("aal"),
            session_id=claims.get("session_id"),
            token=token,
            claims=claims,
        )
