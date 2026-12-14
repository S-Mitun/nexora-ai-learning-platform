"""23R: safe headers on every answer, request size limits, errors that keep their headers, and clean logs."""

from __future__ import annotations

import io
import logging

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core import http_guard
from app.core.config import Settings
from app.core.logging import RedactingFilter, configure_logging, redact
from app.main import app, create_application

api = TestClient(app)
ORIGIN = {"Origin": "http://localhost:5173"}
MB = 1024 * 1024


def make_app(**settings):
    return create_application(Settings(_env_file=None, ENVIRONMENT="test", RUN_WORKER=False,
                                       SUPABASE_URL="https://x.supabase.co", SUPABASE_PUBLISHABLE_KEY="sb_publishable_x",
                                       **settings))


@pytest.mark.parametrize("path", ["/api/v1/health", "/api/v1/users/me", "/api/v1/nothing-here", "/"])
def test_every_answer_has_the_safe_headers_also_errors(path) -> None:
    r = api.get(path, headers=ORIGIN)
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["x-frame-options"] == "DENY"
    assert r.headers["content-security-policy"].startswith("default-src 'none'; frame-ancestors 'none'")
    assert r.headers["referrer-policy"] == "no-referrer" and "geolocation=()" in r.headers["permissions-policy"]
    if path.startswith("/api/"):
        assert r.headers["cache-control"] == "no-store"  # a student's data never stays in a shared cache
    assert "strict-transport-security" not in r.headers  # plain HTTP on this laptop
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_https_is_kept_in_production_and_docs_are_off() -> None:
    live = TestClient(create_application(Settings(
        _env_file=None, ENVIRONMENT="production", RUN_WORKER=False, CORS_ORIGINS=["https://nexora.example"],
        SUPABASE_URL="https://x.supabase.co", SUPABASE_PUBLISHABLE_KEY="sb_publishable_x")))
    r = live.get("/api/v1/health")
    assert r.headers["strict-transport-security"].startswith("max-age=31536000")
    assert live.get("/docs").status_code == 404 and live.get("/openapi.json").status_code == 404
    other = live.get("/api/v1/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in other.headers


def test_an_unexpected_error_says_nothing_about_the_inside_and_still_reaches_the_browser() -> None:
    broken = make_app()

    @broken.get("/api/v1/broken")
    async def fail() -> None:
        raise RuntimeError("select * from secret_table where key = 'sb_secret_ABCDEF'")

    r = TestClient(broken).get("/api/v1/broken", headers=ORIGIN)
    assert r.status_code == 500
    assert r.json() == {"error": {"code": "INTERNAL_SERVER_ERROR", "message": "An unexpected error occurred."}}
    assert r.headers["access-control-allow-origin"] and r.headers["x-content-type-options"] == "nosniff"


def test_a_body_that_is_too_large_is_refused_before_it_is_read() -> None:
    r = api.post("/api/v1/notes", content=b"x" * (2 * MB + 1), headers={"Content-Type": "application/json", **ORIGIN})
    assert r.status_code == 413 and r.json()["error"]["code"] == "TOO_LARGE"
    assert "2 MB" in r.json()["error"]["message"] and r.headers["access-control-allow-origin"]


def test_a_body_without_a_length_is_counted_while_it_arrives() -> None:
    echo, taken = make_app(), []

    @echo.post("/api/v1/echo")
    async def read(body: dict) -> dict:
        return body

    def pieces():
        yield b'{"a": "'
        for _ in range(64):
            taken.append(1)
            yield b"x" * (MB // 16)
        yield b'"}'

    r = TestClient(echo).post("/api/v1/echo", content=pieces(), headers={"Content-Type": "application/json"})
    assert "content-length" not in r.request.headers
    assert r.status_code == 413 and r.json()["error"]["code"] == "TOO_LARGE"


@pytest.mark.parametrize(("path", "limit"), [
    ("/api/v1/materials", 51), ("/api/v1/materials/3f1c/versions", 51), ("/api/v1/curriculum/parse", 11),
    ("/api/v1/ai/transcribe", 11), ("/api/v1/notes", 2), ("/api/v1/materials/3f1c/mappings", 2),
    ("/api/v1/assistant/chats/1/ask", 2)])
def test_only_file_routes_take_large_bodies(path, limit) -> None:
    guard = http_guard.HttpGuardMiddleware(None, https=False, max_upload_mb=50)
    assert guard.limit_for(path) == limit * MB


# ----------------------------------------------------------------- logs
SECRETS = {
    "Authorization: Bearer abcdefghijklmnop.qrstuv": "abcdefghijklmnop",
    "apikey=sb_secret_ABCDEF123456": "ABCDEF123456",
    "https://x.supabase.co/storage/v1/object/sign/materials/u/f.pdf?token=eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.c2lnbmF0dXJl": "c2lnbmF0dXJl",
    '{"email": "mitun@example.com", "password": "Tr0ub4dor&3"}': "Tr0ub4dor",
    "grant_type=refresh_token&refresh_token=v1.MjQ0abcdef": "MjQ0abcdef",
    "nonce: 482913": "482913",
    "profile of student.one+test@college.ac.in not found": "student.one",
    "gsk_ABCDEFGHIJKLMNOP1234": "ABCDEFGHIJKLMNOP",
    "x-goog-api-key: AIzaSyA1234567890abcdefghijk": "SyA1234567890",
}


@pytest.mark.parametrize(("line", "secret"), SECRETS.items())
def test_secrets_and_addresses_never_reach_a_log_line(line, secret) -> None:
    assert secret in line and secret not in redact(f"request failed: {line}")


@pytest.mark.parametrize("line", ["password is too short", "job index_material 3f1c done: {'passages': 12}",
                                  "GET /api/v1/subjects 200 412 ms", "rate limit notes.minute counted in this process"])
def test_ordinary_lines_stay_readable(line) -> None:
    assert redact(line) == line


def captured(name: str, formatter: logging.Formatter | None = None):
    """The logger of uvicorn with its own handler, as uvicorn sets it up before the app starts."""
    out = io.StringIO()
    handler = logging.StreamHandler(out)
    handler.setFormatter(formatter or logging.Formatter("%(message)s"))
    logger = logging.getLogger(name)
    old, logger.handlers = logger.handlers, [handler]
    configure_logging()
    return logger, out, old


def test_a_traceback_in_uvicorns_own_log_is_cleaned() -> None:
    logger, out, old = captured("uvicorn.error")
    try:
        try:
            raise ValueError("call with Bearer abcdefghijklmnop.qrs failed")
        except ValueError:
            logger.exception("Exception in ASGI application")
    finally:
        logger.handlers = old
    assert "Traceback" in out.getvalue() and "abcdefghijklmnop" not in out.getvalue()


def test_request_lines_keep_uvicorns_format_without_the_secret() -> None:
    from uvicorn.logging import AccessFormatter

    logger, out, old = captured("uvicorn.access", AccessFormatter('%(client_addr)s "%(request_line)s" %(status_code)s', use_colors=False))
    level, logger.level = logger.level, logging.INFO
    try:
        logger.info('%s - "%s %s HTTP/%s" %d', "127.0.0.1:5", "GET", "/x?access_token=abc123def", "1.1", 200)
    finally:
        logger.handlers, logger.level = old, level
    assert out.getvalue().strip() == '127.0.0.1:5 "GET /x?access_token=[REDACTED] HTTP/1.1" 200 OK'


def test_the_filter_is_added_once() -> None:
    logger, _, old = captured("uvicorn")
    try:
        configure_logging()
        assert sum(isinstance(f, RedactingFilter) for f in logger.handlers[0].filters) == 1
    finally:
        logger.handlers = old


# ----------------------------------------------------------------- timeouts
def test_no_outside_call_can_wait_for_ever() -> None:
    """Every HTTP client in the app is created with a timeout."""
    import re
    from pathlib import Path

    root = Path(http_guard.__file__).resolve().parents[1]
    without = []
    for file in root.rglob("*.py"):
        for call in re.finditer(r"httpx\.AsyncClient\((?:[^()]|\([^()]*\))*\)", file.read_text(encoding="utf-8")):
            if "timeout" not in call.group(0):
                without.append(f"{file.name}: {call.group(0)[:80]}")
    assert without == []


def test_an_unreachable_ai_service_is_given_up_quickly() -> None:
    from app.providers.http import pooled

    async def timeouts(seconds):
        async with pooled(base_url="https://x.example", timeout=seconds, transport=httpx.MockTransport(lambda _: None)) as client:
            return client.timeout.connect, client.timeout.read

    import asyncio

    assert asyncio.run(timeouts(240.0)) == (8.0, 240.0)  # an article may take minutes, connecting may not
    assert asyncio.run(timeouts(1.5)) == (1.5, 1.5)
