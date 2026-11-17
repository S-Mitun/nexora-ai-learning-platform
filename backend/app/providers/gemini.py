"""Google Gemini text & document understanding (`generateContent`, header `x-goog-api-key`).

Used where Gemini is strongest (verified live 2026-11-17 with the configured key):
* long-context generation — whole chapters / many passages in one request (topic knowledge pages, 13R+)
* native PDF / image reading — a document is sent as inline data and summarised or outlined (09R)
* JSON output — `responseMimeType: application/json`

Embeddings stay in providers/embeddings.py (one active embedding space at a time).
"""

from __future__ import annotations

import base64
from typing import Any

import httpx

from app.providers.base import ProviderError, ProviderUnavailable

NAME = "gemini"


class GeminiText:
    def __init__(
        self,
        api_key: str | None,
        *,
        model: str = "gemini-3.8-flash",
        fallback_models: tuple[str, ...] = (
            "gemini-3.7-flash",
            "gemini-3.6-flash",
            "gemini-3.5-flash",
            "gemini-3.1-pro-preview",
            "gemini-2.5-pro",
        ),
        base_url: str = "https://generativelanguage.googleapis.com/v1beta",
        timeout: float = 120.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._key = api_key
        self.model = model
        self.fallback_models = tuple(m for m in fallback_models if m != model)
        self._base = base_url.rstrip("/")
        self._timeout = timeout
        self._transport = transport

    @property
    def configured(self) -> bool:
        return bool(self._key)

    async def _generate(
        self, parts: list[dict[str, Any]], *, system: str | None, json_mode: bool, temperature: float, max_tokens: int
    ) -> str:
        if not self._key:
            raise ProviderUnavailable(NAME, "GEMINI_API_KEY is not set")
        body: dict[str, Any] = {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens},
        }
        if system:
            body["systemInstruction"] = {"parts": [{"text": system}]}
        if json_mode:
            body["generationConfig"]["responseMimeType"] = "application/json"
        last: ProviderError | None = None
        # Busy models answer 503/429; try the next model instead of failing the student's request.
        for model in (self.model, *self.fallback_models):
            try:
                return await self._call(model, body)
            except ProviderError as exc:
                # 404 = this model is not offered to this key (e.g. retired for new users): try the next one too.
                if not exc.retryable and "HTTP 404" not in str(exc):
                    raise
                last = exc
        raise last or ProviderError(NAME, "no model available")

    async def _call(self, model: str, body: dict[str, Any]) -> str:
        try:
            async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client:
                response = await client.post(
                    f"{self._base}/models/{model}:generateContent", json=body, headers={"x-goog-api-key": self._key}
                )
        except httpx.HTTPError as exc:
            raise ProviderError(NAME, f"transport error: {exc}") from exc
        if response.status_code >= 300:
            try:
                message = response.json().get("error", {}).get("message", "")
            except ValueError:
                message = response.text[:200]
            retryable = response.status_code in (408, 429) or response.status_code >= 500
            raise ProviderError(NAME, f"{model}: HTTP {response.status_code}: {message[:200]}", retryable=retryable)
        candidates = response.json().get("candidates") or []
        if not candidates:
            raise ProviderError(NAME, "no answer (blocked or empty)", retryable=False)
        return "".join(p.get("text", "") for p in candidates[0].get("content", {}).get("parts", []))

    async def generate(
        self,
        prompt: str,
        *,
        system: str | None = None,
        json_mode: bool = False,
        temperature: float = 0.2,
        max_tokens: int = 4096,
    ) -> str:
        return await self._generate(
            [{"text": prompt}], system=system, json_mode=json_mode, temperature=temperature, max_tokens=max_tokens
        )

    async def read_document(
        self,
        data: bytes,
        mime: str,
        prompt: str,
        *,
        system: str | None = None,
        json_mode: bool = False,
        max_tokens: int = 8192,
    ) -> str:
        """Ask about a PDF or image directly (inline data, ≤ ~20 MB per request)."""
        parts = [{"inline_data": {"mime_type": mime, "data": base64.b64encode(data).decode()}}, {"text": prompt}]
        return await self._generate(parts, system=system, json_mode=json_mode, temperature=0.1, max_tokens=max_tokens)
