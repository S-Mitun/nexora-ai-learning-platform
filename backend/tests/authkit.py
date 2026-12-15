"""Test helpers: an ES256 signing key, a mock JWKS endpoint, token minting and a fake PostgREST."""

from __future__ import annotations

import json
import re
import time
import uuid
from collections.abc import Callable
from typing import Any

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import ec

from app.api.deps import CurrentUser, get_token_verifier, get_user_db, get_user_storage
from app.core.config import get_settings
from app.core.security import JWKSCache, TokenVerifier
from app.db.storage import StorageClient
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
    """Minimal PostgREST emulation: tables keyed by a primary column, `eq.`/`is.` filters,
    insert/upsert, PATCH, and RPC calls answered by registered Python handlers."""

    def __init__(self) -> None:
        self.tables: dict[str, dict[str, dict[str, Any]]] = {}
        self.keys: dict[str, str] = {"learning_preferences": "user_id"}
        self.rpcs: dict[str, Callable[[dict[str, Any]], Any]] = {}
        self.requests: list[httpx.Request] = []

    @staticmethod
    def _match(row: dict[str, Any], key: str, cond: str) -> bool:
        if key == "or":  # or=(col.ilike.*term*,col.ilike.*term*) or any other filter, e.g. (col.eq.x,col.is.null)
            for part in cond[1:-1].split(","):
                col, op, pattern = part.split(".", 2)
                if op != "ilike":
                    if FakePostgrest._match(row, col, f"{op}.{pattern}"):
                        return True
                elif pattern.strip("*").lower() in str(row.get(col) or "").lower():
                    return True
            return False
        if key == "and":  # and=(or(col.ilike.*a*,col.ilike.*a*),or(...))
            groups = re.findall(r"or(\([^()]*\))", cond)
            return all(FakePostgrest._match(row, "or", g) for g in groups)
        if cond.startswith("eq."):
            return str(row.get(key)) == cond[3:]
        if cond.startswith("is."):
            target = {"null": None, "true": True, "false": False}[cond[3:]]
            return row.get(key) is target
        if cond.startswith("not.is."):
            target = {"null": None, "true": True, "false": False}[cond[7:]]
            return row.get(key) is not target
        if cond.startswith("neq."):
            return str(row.get(key)) != cond[4:]
        if cond.startswith("in.("):
            return str(row.get(key)) in cond[4:-1].split(",")
        if cond.startswith("lt."):
            return row.get(key) is not None and str(row.get(key)) < cond[3:]
        if cond.startswith("lte."):
            return row.get(key) is not None and str(row.get(key)) <= cond[4:]
        if cond.startswith("gte."):
            value = row.get(key)
            try:
                return value is not None and float(value) >= float(cond[4:])
            except (TypeError, ValueError):
                return value is not None and str(value) >= cond[4:]
        return True

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        parts = request.url.path.split("/rest/v1/", 1)[1].split("/")
        if parts[0] == "rpc":
            fn = self.rpcs.get(parts[1])
            if fn is None:
                return httpx.Response(404, json={"code": "PGRST202", "message": "no function"})
            return httpx.Response(200, json=fn(json.loads(request.content or b"{}")))
        table = parts[0]
        rows = self.tables.setdefault(table, {})
        reserved = {"select", "order", "limit", "offset", "on_conflict"}
        conds = {k: v for k, v in request.url.params.items() if k not in reserved}
        matched = [r for r in rows.values() if all(self._match(r, k, v) for k, v in conds.items())]
        if request.method == "GET":
            for part in reversed((request.url.params.get("order") or "").split(",")):  # "a.desc,b" — stable sorts
                col, _, how = part.partition(".")
                if col and col != "id":
                    present = [r for r in matched if r.get(col) is not None]
                    present.sort(key=lambda r, c=col: str(r[c]), reverse=how.startswith("desc"))
                    missing = [r for r in matched if r.get(col) is None]
                    matched = present + missing  # nulls last
            limit = request.url.params.get("limit")
            offset = int(request.url.params.get("offset") or 0)
            matched = matched[offset:]
            return httpx.Response(200, json=matched[: int(limit)] if limit else matched)
        if request.method == "PATCH":
            body = json.loads(request.content)
            for r in matched:
                r.update(body)
            return httpx.Response(200, json=matched)
        if request.method == "POST":
            key = self.keys.get(table, "id")
            conflict = [c for c in (request.url.params.get("on_conflict") or "").split(",") if c]
            out = []
            for item in json.loads(request.content):
                if conflict and "merge-duplicates" in request.headers.get("prefer", ""):
                    same = next((r for r in rows.values() if all(str(r.get(c)) == str(item.get(c)) for c in conflict)),
                                None)
                    if same is not None:  # upsert on a unique key: update the existing row
                        same.update(item)
                        out.append(same)
                        continue
                item.setdefault(key, str(uuid.uuid4()))
                for ts in ("created_at", "updated_at"):
                    item.setdefault(ts, "2026-11-16T10:00:00+00:00")
                rows.setdefault(str(item[key]), {}).update(item)
                out.append(rows[str(item[key])])
            return httpx.Response(201, json=out)
        if request.method == "DELETE":
            for r in matched:
                rows.pop(str(r.get(self.keys.get(table, "id"))), None)
            return httpx.Response(200, json=matched)
        return httpx.Response(405, json={"message": "unsupported"})


class FakeStorage:
    """Supabase Storage emulation: upload, sign and delete objects in memory."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.requests: list[httpx.Request] = []
        self.fail_uploads = False

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        path = request.url.path.split("/storage/v1/", 1)[1]
        if request.method == "POST" and path.startswith("object/sign/materials/"):
            key = path[len("object/sign/materials/"):]
            if key not in self.objects:
                return httpx.Response(404, json={"message": "not found"})
            return httpx.Response(200, json={"signedURL": f"/object/sign/materials/{key}?token=t"})
        if request.method == "POST" and path == "object/list/materials":  # one folder at a time, as Storage does
            prefix = json.loads(request.content)["prefix"].rstrip("/") + "/"
            names: dict[str, str | None] = {}
            for key in self.objects:
                if key.startswith(prefix):
                    name, _, rest = key[len(prefix):].partition("/")
                    names[name] = None if rest else "object-id"
            return httpx.Response(200, json=[{"name": n, "id": i} for n, i in sorted(names.items())])
        if request.method == "POST" and path.startswith("object/materials/"):
            if self.fail_uploads:
                return httpx.Response(500, json={"message": "boom"})
            self.objects[path[len("object/materials/"):]] = request.content
            return httpx.Response(200, json={"Key": path})
        if request.method == "DELETE" and path == "object/materials":
            for key in json.loads(request.content)["prefixes"]:
                self.objects.pop(key, None)
            return httpx.Response(200, json=[])
        return httpx.Response(400, json={"message": "unsupported"})


def install(app, keys: list[SigningKey], fake: FakePostgrest, storage: FakeStorage | None = None) -> Callable[[], None]:
    verifier = make_verifier(keys)
    client = httpx.AsyncClient(transport=httpx.MockTransport(fake.handler))
    if storage is not None:
        storage_client = httpx.AsyncClient(transport=httpx.MockTransport(storage.handler))

        def user_storage(user: CurrentUser) -> StorageClient:
            return StorageClient("https://test-project.supabase.co", "sb_publishable_test", user.token, client=storage_client)

        app.dependency_overrides[get_user_storage] = user_storage

    def user_db(user: CurrentUser) -> SupabaseRest:
        return SupabaseRest("https://test-project.supabase.co", "sb_publishable_test", user.token, client=client)

    app.dependency_overrides[get_token_verifier] = lambda: verifier
    app.dependency_overrides[get_user_db] = user_db
    return app.dependency_overrides.clear
