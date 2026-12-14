"""What every API response and request must obey (23R): safe headers, a size limit for requests, no bare errors.

* **Headers**: an API answer is data. It may not be framed, sniffed as another type, run anything or be kept by a shared
  cache. Over HTTPS (staging, production) browsers are told to stay on HTTPS.
* **Size**: a request body larger than its route needs is refused with 413 before it is read into memory, also when
  the sender leaves the length out (then the bytes are counted while they arrive).
* **Errors**: an unexpected error still answers with the usual envelope *and* these headers. Without this, the answer
  skips the CORS layer and the browser only reports "cannot reach the server".
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from starlette.exceptions import HTTPException

logger = logging.getLogger("nexora.errors")

MB = 1024 * 1024
DEFAULT_LIMIT = 2 * MB  # JSON bodies: the largest real one is a long note (about 0.3 MB in Tamil or Telugu)
FORM_EXTRA = MB  # the form around an uploaded file

HEADERS = {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "cross-origin-resource-policy": "same-origin",
    "cross-origin-opener-policy": "same-origin",
    "permissions-policy": "camera=(), geolocation=(), microphone=()",
}
HSTS = "max-age=31536000; includeSubDomains"
DOCS = ("/docs", "/redoc")  # development only: these pages load their own scripts


class TooLarge(HTTPException):
    def __init__(self, limit: int) -> None:
        super().__init__(413, f"This is too large. The limit is {limit // MB} MB.")


def body_limits(max_upload_mb: int) -> list[tuple[re.Pattern[str], int]]:
    """Routes that take files, with the file limit of each."""
    return [
        (re.compile(r"^/api/v1/materials(/[^/]+/versions)?/?$"), max_upload_mb * MB + FORM_EXTRA),
        (re.compile(r"^/api/v1/curriculum/parse/?$"), 10 * MB + FORM_EXTRA),
        (re.compile(r"^/api/v1/ai/transcribe/?$"), 10 * MB + FORM_EXTRA),
    ]


class HttpGuardMiddleware:
    """Pure ASGI, so streamed answers pass through untouched."""

    def __init__(self, app: Any, *, https: bool, max_upload_mb: int) -> None:
        self.app, self.https = app, https
        self.limits = body_limits(max_upload_mb)

    def limit_for(self, path: str) -> int:
        return next((limit for pattern, limit in self.limits if pattern.match(path)), DEFAULT_LIMIT)

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = scope.get("path", "")
        limit = self.limit_for(path)
        started = False
        read = 0

        async def guarded_send(message: dict[str, Any]) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                headers = list(message.get("headers") or [])
                have = {k.lower() for k, _ in headers}
                wanted = dict(HEADERS)
                if path.startswith(DOCS):
                    wanted.pop("content-security-policy")
                if path.startswith("/api/"):
                    wanted["cache-control"] = "no-store"  # a student's data; a route that may be kept says so itself
                if self.https:
                    wanted["strict-transport-security"] = HSTS
                headers += [(k.encode(), v.encode()) for k, v in wanted.items() if k.encode() not in have]
                message = {**message, "headers": headers}
            await send(message)

        async def counted_receive() -> dict[str, Any]:
            nonlocal read
            message = await receive()
            if message["type"] == "http.request":
                read += len(message.get("body") or b"")
                if read > limit:
                    raise TooLarge(limit)
            return message

        declared = dict(scope.get("headers") or []).get(b"content-length", b"")
        try:
            if declared.isdigit() and int(declared) > limit:
                raise TooLarge(limit)
            await self.app(scope, counted_receive, guarded_send)
        except TooLarge as exc:
            if started:
                raise
            await _answer(guarded_send, 413, "TOO_LARGE", str(exc.detail))
        except Exception as exc:  # noqa: BLE001 (the last stop before the server: logged, never shown)
            if started:  # half an answer cannot be taken back
                raise
            logger.exception("Unhandled server error: %s", type(exc).__name__)
            await _answer(guarded_send, 500, "INTERNAL_SERVER_ERROR", "An unexpected error occurred.")


async def _answer(send: Any, status: int, code: str, message: str) -> None:
    body = json.dumps({"error": {"code": code, "message": message}}).encode()
    await send({"type": "http.response.start", "status": status, "headers": [
        (b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()),
        (b"connection", b"close")]})
    await send({"type": "http.response.body", "body": body})
