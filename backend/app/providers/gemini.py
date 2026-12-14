"""Google Gemini text & document understanding (`generateContent`, header `x-goog-api-key`).

Used where Gemini is strongest (verified live 2026-11-17 with the configured key):
* long-context generation — whole chapters / many passages in one request (topic knowledge pages, 13R+)
* native PDF / image reading — a document is sent as inline data and summarised or outlined (09R)
* JSON output — `responseMimeType: application/json`

Embeddings stay in providers/embeddings.py (one active embedding space at a time).
"""

from __future__ import annotations

import base64
import contextlib
import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.providers import usage
from app.providers.base import LLMResult, ProviderError, ProviderUnavailable
from app.providers.http import pooled

NAME = "gemini"


def _count(used: usage.Call, data: dict[str, Any]) -> None:
    """Gemini's `usageMetadata`: prompt, answer and thinking tokens (thinking counts against the allowance too)."""
    meta = data.get("usageMetadata")
    if isinstance(meta, dict) and meta.get("promptTokenCount") is not None:
        used.tokens(meta["promptTokenCount"],
                    int(meta.get("candidatesTokenCount") or 0) + int(meta.get("thoughtsTokenCount") or 0))


class GeminiText:
    def __init__(
        self,
        api_key: str | None,
        *,
        model: str = "gemini-3.8-flash",
        # Verified live 2026-11-17 on this key: the flash and flash-lite models work; the pro models are not
        # usable on the free tier (3.1-pro: quota 429, 2.5-pro: 404 "no longer available to new users").
        fallback_models: tuple[str, ...] = (
            "gemini-3.7-flash",
            "gemini-3.6-flash",
            "gemini-3.5-flash",
            "gemini-3.5-flash-lite",
            "gemini-3.1-flash-lite",
        ),
        base_url: str = "https://generativelanguage.googleapis.com/v1beta",
        timeout: float = 120.0,
        transport: httpx.AsyncBaseTransport | None = None,
        low_thinking: bool = True,
    ) -> None:
        self._key = api_key
        self.low_thinking = low_thinking
        self.model = model
        self.fallback_models = tuple(m for m in fallback_models if m != model)
        self._base = base_url.rstrip("/")
        self._timeout = timeout
        self._transport = transport

    @property
    def configured(self) -> bool:
        return bool(self._key)

    async def _generate(
        self,
        parts: list[dict[str, Any]],
        *,
        system: str | None,
        json_mode: bool,
        temperature: float,
        max_tokens: int,
        response_schema: dict[str, Any] | None = None,
        thinking: str | None = None,
        timeout: float | None = None,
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
        if response_schema:
            body["generationConfig"]["responseSchema"] = response_schema
        last: ProviderError | None = None
        timeouts = 0
        # Busy models answer 503/429; try the next model instead of failing the student's request.
        for model in (self.model, *self.fallback_models):
            try:
                return await self._call(model, self._with_thinking(body, model, thinking), timeout)
            except ProviderError as exc:
                # 404 = this model is not offered to this key (e.g. retired for new users): try the next one too.
                if not exc.retryable and "HTTP 404" not in str(exc):
                    raise
                # Latency swings a lot under load, so one sibling model gets a second chance after a timeout — but
                # not all of them, which would multiply a long wait. Then the caller decides (fall back).
                if exc.timed_out:
                    timeouts += 1
                    if timeouts >= 2:
                        raise
                last = exc
        raise last or ProviderError(NAME, "no model available")

    def _with_thinking(self, body: dict[str, Any], model: str, thinking: str | None = None) -> dict[str, Any]:
        """Thinking tokens count against the output limit. 'low' keeps writing tasks within the limit; 'high' is the
        heavy setting used for ADVANCED articles (deeper reasoning, larger output budget)."""
        level = thinking or ("low" if self.low_thinking else None)
        if level is None:
            return body
        config = dict(body["generationConfig"])
        if model.startswith("gemini-3"):
            config["thinkingConfig"] = {"thinkingLevel": level}
        elif model.startswith("gemini-2.5"):
            config["thinkingConfig"] = {"thinkingBudget": 8192 if level == "high" else 1024}
        return {**body, "generationConfig": config}

    async def _call(self, model: str, body: dict[str, Any], timeout: float | None = None) -> str:
        with usage.call(NAME, model) as used:
            return await self._send(model, body, timeout, used)

    async def _send(self, model: str, body: dict[str, Any], timeout: float | None, used: usage.Call) -> str:
        try:
            async with pooled(timeout=timeout or self._timeout, transport=self._transport) as client:
                response = await client.post(
                    f"{self._base}/models/{model}:generateContent", json=body, headers={"x-goog-api-key": self._key}
                )
        except httpx.TimeoutException as exc:
            err = ProviderError(NAME, f"{model}: no answer within {timeout or self._timeout:.0f} s")
            err.timed_out = True
            raise err from exc
        except httpx.HTTPError as exc:
            raise ProviderError(NAME, f"transport error: {exc}") from exc
        if response.status_code >= 300:
            try:
                message = response.json().get("error", {}).get("message", "")
            except ValueError:
                message = response.text[:200]
            retryable = response.status_code in (408, 429) or response.status_code >= 500
            raise ProviderError(NAME, f"{model}: HTTP {response.status_code}: {message[:200]}", retryable=retryable)
        data = response.json()
        _count(used, data)
        candidates = data.get("candidates") or []
        if not candidates:
            raise ProviderError(NAME, "no answer (blocked or empty)", retryable=False)
        text = "".join(
            p.get("text", "") for p in candidates[0].get("content", {}).get("parts", []) if not p.get("thought")
        )
        if candidates[0].get("finishReason") == "MAX_TOKENS":
            # Cut off mid-answer (JSON would be broken). Another model may be terser, so let the caller move on.
            raise ProviderError(
                NAME, f"{model}: answer cut off at the output limit ({len(text)} chars)", retryable=True
            )
        return text

    async def generate(
        self,
        prompt: str,
        *,
        system: str | None = None,
        json_mode: bool = False,
        temperature: float = 0.2,
        max_tokens: int = 4096,
        response_schema: dict[str, Any] | None = None,
        thinking: str | None = None,
        timeout: float | None = None,
    ) -> str:
        """With `response_schema` (OpenAPI subset) Gemini's decoding is constrained, so the JSON is always valid.
        `thinking`: 'low' (default for writing) or 'high' (heavy reasoning)."""
        return await self._generate(
            [{"text": prompt}],
            system=system,
            json_mode=json_mode or response_schema is not None,
            temperature=temperature,
            max_tokens=max_tokens,
            response_schema=response_schema,
            thinking=thinking,
            timeout=timeout,
        )

    async def stream(
        self,
        prompt: str,
        *,
        system: str | None = None,
        temperature: float = 0.2,
        max_tokens: int = 4096,
        timeout: float | None = None,
    ) -> AsyncIterator[str]:
        """Text as it is written (`streamGenerateContent`, server-sent events), so the first words show in about a
        second instead of after the whole answer. A busy model is skipped for the next one only before it has
        written anything — never half an answer from one model continued by another."""
        if not self._key:
            raise ProviderUnavailable(NAME, "GEMINI_API_KEY is not set")
        body: dict[str, Any] = {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens},
        }
        if system:
            body["systemInstruction"] = {"parts": [{"text": system}]}
        last: ProviderError | None = None
        for model in (self.model, *self.fallback_models):
            emitted = False
            try:
                async for piece in self._stream_call(model, self._with_thinking(body, model), timeout):
                    emitted = True
                    yield piece
                return
            except ProviderError as exc:
                if emitted or (not exc.retryable and "HTTP 404" not in str(exc)):
                    raise
                last = exc
        raise last or ProviderError(NAME, "no model available")

    async def _stream_call(self, model: str, body: dict[str, Any], timeout: float | None) -> AsyncIterator[str]:
        with usage.call(NAME, model) as used:
            async with contextlib.aclosing(self._stream_send(model, body, timeout, used)) as pieces:
                async for piece in pieces:
                    yield piece

    async def _stream_send(self, model: str, body: dict[str, Any], timeout: float | None,
                           used: usage.Call) -> AsyncIterator[str]:
        url = f"{self._base}/models/{model}:streamGenerateContent"
        try:
            async with pooled(timeout=timeout or self._timeout, transport=self._transport) as client, client.stream(
                "POST", url, params={"alt": "sse"}, json=body, headers={"x-goog-api-key": self._key}
            ) as response:
                if response.status_code >= 300:
                    await response.aread()
                    try:
                        message = response.json().get("error", {}).get("message", "")
                    except ValueError:
                        message = response.text[:200]
                    retryable = response.status_code in (408, 429) or response.status_code >= 500
                    raise ProviderError(NAME, f"{model}: HTTP {response.status_code}: {message[:200]}",
                                        retryable=retryable)
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    try:
                        chunk = json.loads(line[5:].strip())
                    except json.JSONDecodeError:
                        continue
                    _count(used, chunk)  # every chunk carries the running total; the last one is the final count
                    for candidate in (chunk.get("candidates") or [])[:1]:
                        for part in candidate.get("content", {}).get("parts", []):
                            if part.get("text") and not part.get("thought"):
                                yield part["text"]
        except httpx.TimeoutException as exc:
            err = ProviderError(NAME, f"{model}: no answer within {timeout or self._timeout:.0f} s")
            err.timed_out = True
            raise err from exc
        except httpx.HTTPError as exc:
            raise ProviderError(NAME, f"transport error: {exc}") from exc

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


class GeminiChat:
    """GeminiText used as a chat model (`complete` and streamed `stream`): a free fallback for the assistant, notes and
    JSON tasks such as practice questions when the Groq models' free allowance is used up. Gemini's flash models have
    their own, larger free allowance; thinking tokens count against the output limit, so some headroom is added."""

    name = NAME

    def __init__(self, text: GeminiText) -> None:
        self.text = text
        self.model = text.model

    @property
    def configured(self) -> bool:
        return self.text.configured

    async def complete(self, messages: Any, *, temperature: float = 0.2, max_tokens: int = 1024,
                       json_mode: bool = False, fast: bool = False) -> LLMResult:
        system, prompt = self._prompt(messages)
        text = await self.text.generate(prompt, system=system, json_mode=json_mode, temperature=temperature,
                                        max_tokens=max_tokens + 1024, timeout=90.0)
        return LLMResult(text=text, model=self.text.model, provider=NAME)

    async def stream(self, messages: Any, *, temperature: float = 0.2, max_tokens: int = 1024,
                     fast: bool = False, **_: Any) -> AsyncIterator[str]:
        """For callers that stream (the assistant, notes): the answer as Gemini writes it, so a student whose Groq
        allowance is used up still sees the first words in about a second."""
        system, prompt = self._prompt(messages)
        async for piece in self.text.stream(prompt, system=system, temperature=temperature,
                                            max_tokens=max_tokens + 1024, timeout=90.0):
            yield piece

    @staticmethod
    def _prompt(messages: Any) -> tuple[str | None, str]:
        system = "\n\n".join(m.content for m in messages if m.role == "system") or None
        prompt = "\n\n".join(m.content if m.role == "user" else f"{m.role.upper()}: {m.content}"
                             for m in messages if m.role != "system")
        return system, prompt
