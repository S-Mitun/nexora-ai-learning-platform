"""Test helpers: an ES256 signing key, a mock JWKS endpoint, token minting and a fake PostgREST."""

from __future__ import annotations

import json
import time
import uuid
from collections.abc import Callable
from typing import Any

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import ec

from app.api.deps import CurrentUser, get_token_verifier, get_user_db
from app.core.config import get_settings
from app.core.security import JWKSCache, TokenVerifier
from app.db.supabase import SupabaseRest

ISSUER = "https://test-project.supabase.co/auth/v1"
KID = "test-kid-1"


class SigningKey:
    def __init__(self, kid: str = KID) -> None:
        self.kid = kid
        self.private = ec.generate_private_key(ec.SECP256R1())

    def jwk(self) -> dict[str, Any]:
        data = json.loads(jwt.algorithms.ECAlgorithm.to_jwk(self.private.public_key()))
        data.update({"kid": self.kid, "alg": "ES256", "use": "sig"})
        return data


def mint(key: SigningKey, *, sub: str | None = None, **overrides: Any) -> str:
    now = int(time.time())
    claims: dict[str, Any] = {
        "sub": sub or str(uuid.uuid4()),
        "aud": "authenticated",
        "iss": ISSUER,
        "iat": now,
        "exp": now + 3600,
        "role": "authenticated",
        "email": "student@example.com",
        "aal": "aal1",
        "session_id": "s-1",
        "app_metadata": {"provider": "google", "providers": ["google", "email"]},
    }
    claims.update(overrides)
    claims = {k: v for k, v in claims.items() if v is not None}
    return jwt.encode(claims, key.private, algorithm="ES256", headers={"kid": key.kid})


def jwks_transport(keys: list[SigningKey], calls: list[int] | None = None) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append(1)
        return httpx.Response(200, json={"keys": [k.jwk() for k in keys]})

    return httpx.MockTransport(handler)


def make_verifier(keys: list[SigningKey], calls: list[int] | None = None) -> TokenVerifier:
    cache = JWKSCache(f"{ISSUER}/.well-known/jwks.json", min_refresh_seconds=0,
                      transport=jwks_transport(keys, calls))
    return TokenVerifier(get_settings(), cache)


class FakePostgrest:
    """Minimal PostgREST emulation for a single table keyed by `id`, honouring `eq.` filters."""

    def __init__(self) -> None:
        self.tables: dict[str, dict[str, dict[str, Any]]] = {}
        self.requests: list[httpx.Request] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        table = request.url.path.rsplit("/", 1)[-1]
        rows = self.tables.setdefault(table, {})
        filters = {k: v[3:] for k, v in request.url.params.items() if v.startswith("eq.")}
        matched = [r for r in rows.values() if all(str(r.get(k)) == v for k, v in filters.items())]
        if request.method == "GET":
            return httpx.Response(200, json=matched)
        if request.method == "PATCH":
            body = json.loads(request.content)
            for r in matched:
                r.update(body)
            return httpx.Response(200, json=matched)
        return httpx.Response(405, json={"message": "unsupported"})


def install(app, keys: list[SigningKey], fake: FakePostgrest) -> Callable[[], None]:
    verifier = make_verifier(keys)
    client = httpx.AsyncClient(transport=httpx.MockTransport(fake.handler))

    def user_db(user: CurrentUser) -> SupabaseRest:
        return SupabaseRest("https://test-project.supabase.co", "sb_publishable_test", user.token, client=client)

    app.dependency_overrides[get_token_verifier] = lambda: verifier
    app.dependency_overrides[get_user_db] = user_db
    return app.dependency_overrides.clear
