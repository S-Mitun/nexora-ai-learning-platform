"""LLM providers: Groq (OpenAI-compatible API) and Ollama (local), plus a fallback chain."""

from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator, Sequence
from typing import Any

import httpx

from app.providers import limits, usage
from app.providers.base import ChatMessage, LLMResult, ProviderError, ProviderUnavailable
from app.providers.http import pooled

logger = logging.getLogger("nexora.providers.llm")


def _payload_messages(messages: Sequence[ChatMessage]) -> list[dict[str, str]]:
    return [{"role": m.role, "content": m.content} for m in messages]


def _status_error(provider: str, response: httpx.Response, model: str | None = None) -> ProviderError:
    retryable = response.status_code in (408, 409, 429) or response.status_code >= 500
    try:
        detail = response.json().get("error", {})
        message = detail.get("message") if isinstance(detail, dict) else str(detail)
    except (ValueError, AttributeError):
        message = response.text[:200]
    error = ProviderError(provider, f"HTTP {response.status_code}: {message}", retryable=retryable)
    if response.status_code == 429:  # a used-up daily allowance is skipped at once until it is free again
        error.retry_after = limits.note(model, message)
    return error


class GroqLLM:
    """Groq chat completions (`/openai/v1/chat/completions`)."""

    name = "groq"

    def __init__(
        self,
        api_key: str | None,
        *,
        model: str,
        fast_model: str,
        base_url: str = "https://api.groq.com/openai/v1",
        timeout: float = 60.0,
        reasoning_effort: str | None = "low",
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self.model = model
        self.fast_model = fast_model
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout
        self._reasoning_effort = reasoning_effort
        self._transport = transport

    @property
    def configured(self) -> bool:
        return bool(self._api_key)

    def _client(self) -> Any:
        if not self._api_key:
            raise ProviderUnavailable(self.name, "GROQ_API_KEY is not set")
        return pooled(base_url=self._base_url, headers={"Authorization": f"Bearer {self._api_key}"},
                      timeout=self._timeout, transport=self._transport)

    def _body(
        self, messages: Sequence[ChatMessage], *, temperature: float, max_tokens: int,
        fast: bool, stream: bool, json_mode: bool = False,
    ) -> dict[str, Any]:
        model = self.fast_model if fast else self.model
        body: dict[str, Any] = {
            "model": model,
            "messages": _payload_messages(messages),
            "temperature": temperature,
            "max_completion_tokens": max_tokens,
            "stream": stream,
        }
        if json_mode:
            body["response_format"] = {"type": "json_object"}
        if self._reasoning_effort and "gpt-oss" in model:
            body["reasoning_effort"] = self._reasoning_effort
        elif "qwen3" in model:  # answer at once: no hidden thinking before the first word
            body["reasoning_effort"] = "none"
        return body

    async def list_models(self) -> list[str]:
        async with self._client() as client:
            response = await client.get("/models")
            if response.status_code != 200:
                raise _status_error(self.name, response)
            return [m["id"] for m in response.json().get("data", [])]

    async def complete(
        self, messages: Sequence[ChatMessage], *, temperature: float = 0.2,
        max_tokens: int = 1024, json_mode: bool = False, fast: bool = False,
    ) -> LLMResult:
        body = self._body(messages, temperature=temperature, max_tokens=max_tokens,
                          fast=fast, stream=False, json_mode=json_mode)
        limits.check(self.name, body["model"])
        with usage.call(self.name, body["model"]) as used:
            try:
                async with self._client() as client:
                    response = await client.post("/chat/completions", json=body)
            except httpx.HTTPError as exc:
                raise ProviderError(self.name, f"transport error: {exc}") from exc
            if response.status_code != 200:
                raise _status_error(self.name, response, body["model"])
            data = response.json()
            spent = data.get("usage") or {}
            used.tokens(spent.get("prompt_tokens"), spent.get("completion_tokens"))
        return LLMResult(
            text=data["choices"][0]["message"].get("content") or "",
            model=data.get("model", body["model"]),
            provider=self.name,
            usage={
                "prompt_tokens": int(spent.get("prompt_tokens", 0)),
                "completion_tokens": int(spent.get("completion_tokens", 0)),
            },
        )

    async def stream(
        self, messages: Sequence[ChatMessage], *, temperature: float = 0.2,
        max_tokens: int = 1024, fast: bool = False,
    ) -> AsyncIterator[str]:
        body = self._body(messages, temperature=temperature, max_tokens=max_tokens,
                          fast=fast, stream=True)
        limits.check(self.name, body["model"])
        with usage.call(self.name, body["model"]) as used:
            try:
                async with self._client() as client, client.stream(
                    "POST", "/chat/completions", json=body
                ) as response:
                    if response.status_code != 200:
                        await response.aread()
                        raise _status_error(self.name, response, body["model"])
                    async for line in response.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        data = line[5:].strip()
                        if data == "[DONE]":
                            break
                        try:
                            chunk = json.loads(data)
                        except json.JSONDecodeError:
                            continue
                        # Groq reports the tokens of a streamed answer in its last chunk
                        spent = chunk.get("usage") or (chunk.get("x_groq") or {}).get("usage")
                        if spent:
                            used.tokens(spent.get("prompt_tokens"), spent.get("completion_tokens"))
                        choices = chunk.get("choices") or []
                        if choices:
                            delta = choices[0].get("delta", {}).get("content")
                            if delta:
                                yield delta
            except httpx.HTTPError as exc:
                raise ProviderError(self.name, f"transport error: {exc}") from exc


class OllamaLLM:
    """Local Ollama server (`/api/chat`)."""

    name = "ollama"

    def __init__(
        self, *, base_url: str, model: str, timeout: float = 120.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self.model = model
        self._timeout = timeout
        self._transport = transport

    def _client(self, timeout: float | None = None) -> Any:
        return pooled(base_url=self._base_url, timeout=timeout or self._timeout, transport=self._transport)

    async def available(self) -> bool:
        try:
            async with self._client(timeout=1.5) as client:
                response = await client.get("/api/tags")
            if response.status_code != 200:
                return False
            names = {m.get("name") for m in response.json().get("models", [])}
            return self.model in names
        except httpx.HTTPError:
            return False

    async def complete(
        self, messages: Sequence[ChatMessage], *, temperature: float = 0.2,
        max_tokens: int = 1024, json_mode: bool = False, fast: bool = False,
    ) -> LLMResult:
        body: dict[str, Any] = {
            "model": self.model,
            "messages": _payload_messages(messages),
            "stream": False,
            "options": {"temperature": temperature, "num_predict": max_tokens},
        }
        if json_mode:
            body["format"] = "json"
        with usage.call(self.name, self.model) as used:
            try:
                async with self._client() as client:
                    response = await client.post("/api/chat", json=body)
            except httpx.HTTPError as exc:
                raise ProviderUnavailable(self.name, f"not reachable: {exc}") from exc
            if response.status_code != 200:
                raise _status_error(self.name, response)
            data = response.json()
            used.tokens(data.get("prompt_eval_count"), data.get("eval_count"))
        return LLMResult(
            text=data.get("message", {}).get("content", ""),
            model=self.model,
            provider=self.name,
            usage={
                "prompt_tokens": int(data.get("prompt_eval_count", 0)),
                "completion_tokens": int(data.get("eval_count", 0)),
            },
        )

    async def stream(
        self, messages: Sequence[ChatMessage], *, temperature: float = 0.2,
        max_tokens: int = 1024, fast: bool = False,
    ) -> AsyncIterator[str]:
        body = {
            "model": self.model,
            "messages": _payload_messages(messages),
            "stream": True,
            "options": {"temperature": temperature, "num_predict": max_tokens},
        }
        with usage.call(self.name, self.model) as used:
            try:
                async with self._client() as client, client.stream(
                    "POST", "/api/chat", json=body
                ) as response:
                    if response.status_code != 200:
                        await response.aread()
                        raise _status_error(self.name, response)
                    async for line in response.aiter_lines():
                        if not line.strip():
                            continue
                        chunk = json.loads(line)
                        piece = chunk.get("message", {}).get("content")
                        if piece:
                            yield piece
                        if chunk.get("done"):
                            used.tokens(chunk.get("prompt_eval_count"), chunk.get("eval_count"))
                            break
            except httpx.HTTPError as exc:
                raise ProviderUnavailable(self.name, f"not reachable: {exc}") from exc


class FallbackLLM:
    """Tries providers in order; moves on only for retryable/unavailable failures.

    Streaming falls back only if the primary fails *before* emitting any token, so the user
    never receives a half answer from one model continued by another.
    """

    def __init__(self, providers: Sequence[GroqLLM | OllamaLLM]) -> None:
        if not providers:
            raise ValueError("at least one provider required")
        self.providers = list(providers)
        self.name = self.providers[0].name
        self.model = self.providers[0].model

    async def complete(self, messages: Sequence[ChatMessage], **kwargs: Any) -> LLMResult:
        last: ProviderError | None = None
        for provider in self.providers:
            try:
                return await provider.complete(messages, **kwargs)
            except ProviderError as exc:
                logger.warning("LLM provider %s failed: %s", provider.name, exc)
                last = exc
                if not exc.retryable:
                    raise
        assert last is not None
        raise last

    async def stream(self, messages: Sequence[ChatMessage], **kwargs: Any) -> AsyncIterator[str]:
        last: ProviderError | None = None
        for provider in self.providers:
            emitted = False
            try:
                async for piece in provider.stream(messages, **kwargs):
                    emitted = True
                    yield piece
                return
            except ProviderError as exc:
                logger.warning("LLM provider %s stream failed: %s", provider.name, exc)
                last = exc
                if emitted or not exc.retryable:
                    raise
        assert last is not None
        raise last
