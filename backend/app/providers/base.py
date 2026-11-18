"""Provider contracts.

Nexora's business logic depends only on these interfaces. Concrete providers (Groq, Ollama,
Gemini, local sentence-transformers, Sarvam, Tesseract, cross-encoders) are swappable through
configuration, which keeps model choices out of the domain code.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass, field
from typing import Literal, Protocol, runtime_checkable

Role = Literal["system", "user", "assistant"]


class ProviderError(RuntimeError):
    """A provider failed. `retryable` tells callers whether a fallback/retry makes sense."""

    def __init__(self, provider: str, message: str, *, retryable: bool = True) -> None:
        super().__init__(f"{provider}: {message}")
        self.provider = provider
        self.retryable = retryable
        self.timed_out = False  # set when the provider did not answer in time (a sibling model will be as slow)
        self.retry_after: float | None = None  # seconds the provider asked us to wait (rate limit), when known


class ProviderUnavailable(ProviderError):
    """Provider is not configured (e.g. missing API key) or not reachable."""

    def __init__(self, provider: str, message: str) -> None:
        super().__init__(provider, message, retryable=True)


@dataclass(frozen=True)
class ChatMessage:
    role: Role
    content: str


@dataclass
class LLMResult:
    text: str
    model: str
    provider: str
    usage: dict[str, int] = field(default_factory=dict)


@runtime_checkable
class LLMProvider(Protocol):
    name: str
    model: str

    async def complete(
        self,
        messages: Sequence[ChatMessage],
        *,
        temperature: float = 0.2,
        max_tokens: int = 1024,
        json_mode: bool = False,
        fast: bool = False,
    ) -> LLMResult: ...

    def stream(
        self,
        messages: Sequence[ChatMessage],
        *,
        temperature: float = 0.2,
        max_tokens: int = 1024,
        fast: bool = False,
    ) -> AsyncIterator[str]: ...


@runtime_checkable
class EmbeddingProvider(Protocol):
    name: str
    model: str
    dim: int

    @property
    def space_key(self) -> str: ...

    async def embed_documents(self, texts: Sequence[str]) -> list[list[float]]: ...

    async def embed_query(self, text: str) -> list[float]: ...


@dataclass
class OCRPage:
    page: int
    text: str
    language: str | None = None
    confidence: float | None = None


@runtime_checkable
class OCRProvider(Protocol):
    name: str

    async def ocr_image(self, image: bytes, *, languages: Sequence[str]) -> OCRPage: ...


@runtime_checkable
class TranslationProvider(Protocol):
    name: str

    async def translate(self, text: str, *, source: str, target: str) -> str: ...


@runtime_checkable
class RerankProvider(Protocol):
    name: str

    async def rerank(self, query: str, passages: Sequence[str]) -> list[float]: ...
