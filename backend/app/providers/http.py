"""Pooled HTTP clients for the AI providers.

Opening a fresh `httpx.AsyncClient` per call means a new TCP + TLS handshake to Groq, Sarvam or Gemini every time
(measured: ~0.3–3 s extra on a cold connection from India). Providers call `pooled(...)` exactly where they used to
create a client (`async with self._client() as client:`); the same keep-alive client is lent out again and again and
is never closed by the borrower.

* One client per event loop (an httpx pool belongs to the loop that opened its connections), base URL, headers and
  timeout.
* A custom `transport` (tests) always gets a fresh, private client — tests stay isolated.
"""

from __future__ import annotations

import asyncio
from collections.abc import Mapping
from typing import Any

import httpx

_POOL: dict[tuple[Any, ...], httpx.AsyncClient] = {}
CONNECT_SECONDS = 8.0  # an unreachable service is given up quickly, so the next one in the chain can answer
LIMITS = httpx.Limits(max_connections=40, max_keepalive_connections=20, keepalive_expiry=120)


class _Borrowed:
    """`async with` support for a shared client: entering lends it, leaving does not close it."""

    def __init__(self, client: httpx.AsyncClient) -> None:
        self._client = client

    async def __aenter__(self) -> httpx.AsyncClient:
        return self._client

    async def __aexit__(self, *exc: object) -> bool:
        return False


def _loop_key() -> int:
    try:
        return id(asyncio.get_running_loop())
    except RuntimeError:  # called outside a loop (never in practice: providers are async)
        return 0


def pooled(*, base_url: str = "", headers: Mapping[str, str] | None = None, timeout: Any = 60.0,
           transport: httpx.AsyncBaseTransport | None = None) -> Any:
    """A client to use as `async with pooled(...) as client:` — shared and kept alive unless a transport is given.
    A plain number of seconds is the wait for an answer; connecting has its own, shorter limit (23R)."""
    if isinstance(timeout, int | float):
        timeout = httpx.Timeout(timeout, connect=min(float(timeout), CONNECT_SECONDS))
    if transport is not None:
        return httpx.AsyncClient(base_url=base_url, headers=dict(headers or {}), timeout=timeout,
                                 transport=transport)
    key = (_loop_key(), base_url, tuple(sorted((headers or {}).items())), repr(timeout))
    client = _POOL.get(key)
    if client is None or client.is_closed:
        client = _POOL[key] = httpx.AsyncClient(base_url=base_url, headers=dict(headers or {}), timeout=timeout,
                                                limits=LIMITS)
    return _Borrowed(client)


async def close_all() -> None:
    """Close every pooled client of the current loop (app shutdown)."""
    loop = _loop_key()
    for key in [k for k in _POOL if k[0] == loop]:
        client = _POOL.pop(key)
        await client.aclose()
