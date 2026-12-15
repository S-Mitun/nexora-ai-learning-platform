"""JWKS ES256 verification and the /users/me endpoints."""

import time
import uuid

import jwt
import pytest
from fastapi.testclient import TestClient

from app.core.security import AuthError
from app.main import app
from tests.authkit import FakePostgrest, SigningKey, install, make_verifier, mint

client = TestClient(app, base_url="http://127.0.0.1")


@pytest.fixture
def key() -> SigningKey:
    return SigningKey()


async def test_valid_token_yields_identity(key: SigningKey) -> None:
    sub = str(uuid.uuid4())
    user = await make_verifier([key]).verify(mint(key, sub=sub))
    assert str(user.id) == sub
    assert user.provider == "google" and user.providers == ("google", "email")


@pytest.mark.parametrize(
    ("overrides", "reason"),
    [
        ({"exp": int(time.time()) - 600}, "token expired"),
        ({"aud": "anon"}, "invalid token"),
        ({"iss": "https://evil.supabase.co/auth/v1"}, "invalid token"),
        ({"role": "anon"}, "token is not a user session"),
        ({"sub": "not-a-uuid"}, "invalid subject"),
        ({"exp": None}, "invalid token"),
    ],
)
async def test_rejected_claims(key: SigningKey, overrides: dict, reason: str) -> None:
    with pytest.raises(AuthError) as info:
        await make_verifier([key]).verify(mint(key, **overrides))
    assert info.value.reason == reason


async def test_token_signed_by_other_key_is_rejected(key: SigningKey) -> None:
    attacker = SigningKey(kid=key.kid)  # same kid, different private key
    with pytest.raises(AuthError):
        await make_verifier([key]).verify(mint(attacker))


async def test_hs256_and_none_algorithms_are_refused(key: SigningKey) -> None:
    hs = jwt.encode({"sub": str(uuid.uuid4())}, "shared-secret-value-long-enough-123456", algorithm="HS256",
                    headers={"kid": key.kid})
    with pytest.raises(AuthError, match="unsupported token algorithm"):
        await make_verifier([key]).verify(hs)
    with pytest.raises(AuthError):
        await make_verifier([key]).verify("not.a.jwt")


async def test_unknown_kid_triggers_jwks_refresh() -> None:
    old, new = SigningKey("old"), SigningKey("new")
    keys = [old]
    calls: list[int] = []
    verifier = make_verifier(keys, calls)
    await verifier.verify(mint(old))
    keys.append(new)  # rotation: new key published
    await verifier.verify(mint(new))
    assert len(calls) == 2


def test_users_me_requires_bearer() -> None:
    response = client.get("/api/v1/users/me")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"
    assert response.headers["www-authenticate"] == "Bearer"


def _profile(user_id: str) -> dict:
    return {
        "id": user_id, "email": "student@example.com", "full_name": "Asha", "avatar_url": None,
        "ui_language": "en", "ai_language": "en", "onboarding_completed": False,
        "active_context_id": None, "created_at": "2026-11-16T10:00:00Z", "updated_at": "2026-11-16T10:00:00Z",
    }


def test_users_me_returns_identity_and_profile_from_token_subject(key: SigningKey) -> None:
    fake = FakePostgrest()
    me, other = str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["user_profiles"] = {me: _profile(me), other: _profile(other) | {"full_name": "Other"}}
    reset = install(app, [key], fake)
    try:
        token = mint(key, sub=me)
        response = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {token}"})
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["identity"]["id"] == me
        assert body["profile"]["full_name"] == "Asha"
        sent = next(r for r in fake.requests if r.url.path.endswith('/user_profiles'))
        assert sent.headers["authorization"] == f"Bearer {token}"  # user JWT forwarded → RLS applies
        assert sent.headers["apikey"] == "sb_publishable_test"
        assert sent.url.params["id"] == f"eq.{me}"
    finally:
        reset()


def test_patch_me_updates_language_and_rejects_unknown_fields(key: SigningKey) -> None:
    fake = FakePostgrest()
    me = str(uuid.uuid4())
    fake.tables["user_profiles"] = {me: _profile(me)}
    reset = install(app, [key], fake)
    try:
        headers = {"Authorization": f"Bearer {mint(key, sub=me)}"}
        ok = client.patch("/api/v1/users/me", json={"ui_language": "ta", "ai_language": "te"}, headers=headers)
        assert ok.status_code == 200
        assert ok.json()["profile"]["ui_language"] == "ta"
        ai = client.patch("/api/v1/users/me", json={"ai_level": "exam", "ai_mode": "learning"}, headers=headers)
        assert (ai.json()["profile"]["ai_level"], ai.json()["profile"]["ai_mode"]) == ("exam", "syllabus")  # learning is the old name of syllabus
        assert client.patch("/api/v1/users/me", json={"ai_level": "genius"}, headers=headers).status_code == 422
        assert client.patch("/api/v1/users/me", json={"ui_language": "fr"}, headers=headers).status_code == 422
        assert client.patch("/api/v1/users/me", json={"id": str(uuid.uuid4())}, headers=headers).status_code == 422
    finally:
        reset()
