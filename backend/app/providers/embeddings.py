"""Embedding providers: Gemini (cloud, multilingual) and local sentence-transformers (e5).

Every provider exposes a `space_key` (provider:model:dim). Vectors are stored with their space,
so vectors from different models are never compared with each other.
"""

from __future__ import annotations

import asyncio
import math
import threading
from collections.abc import Callable, Sequence
from typing import Any

import httpx

from app.providers import usage
from app.providers.base import ProviderError, ProviderUnavailable
from app.providers.http import pooled

GEMINI_BATCH = 100


def _retry_delay(response: httpx.Response) -> float | None:
    """Seconds Google asks us to wait (error.details[].retryDelay, e.g. "59s"), if it said."""
    try:
        for detail in response.json().get("error", {}).get("details", []) or []:
            delay = str(detail.get("retryDelay") or "")
            if delay.endswith("s"):
                return float(delay[:-1]) + 1.0
    except (ValueError, AttributeError):
        return None
    return None


def l2_normalise(vector: Sequence[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vector))
    return [v / norm for v in vector] if norm else list(vector)


class GeminiEmbeddings:
    """`models/{model}:batchEmbedContents` with task types and reduced output dimensionality."""

    name = "gemini"

    def __init__(
        self, api_key: str | None, *, model: str, dim: int,
        base_url: str = "https://generativelanguage.googleapis.com/v1beta",
        timeout: float = 60.0, transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self.model = model
        self.dim = dim
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout
        self._transport = transport

    @property
    def configured(self) -> bool:
        return bool(self._api_key)

    @property
    def space_key(self) -> str:
        return f"{self.name}:{self.model}:{self.dim}"

    async def _batch(self, texts: Sequence[str], task_type: str) -> list[list[float]]:
        if not self._api_key:
            raise ProviderUnavailable(self.name, "GEMINI_API_KEY is not set")
        requests = [
            {
                "model": f"models/{self.model}",
                "content": {"parts": [{"text": t}]},
                "taskType": task_type,
                "outputDimensionality": self.dim,
            }
            for t in texts
        ]
        with usage.call(self.name, self.model):  # no token count: this endpoint does not report one
            try:
                async with pooled(base_url=self._base_url, timeout=self._timeout, transport=self._transport,
                                  headers={"x-goog-api-key": self._api_key}) as client:
                    response = await client.post(
                        f"/models/{self.model}:batchEmbedContents", json={"requests": requests}
                    )
            except httpx.HTTPError as exc:
                raise ProviderError(self.name, f"transport error: {exc}") from exc
            if response.status_code != 200:
                retryable = response.status_code == 429 or response.status_code >= 500
                error = ProviderError(self.name, f"HTTP {response.status_code}", retryable=retryable)
                error.retry_after = _retry_delay(response)  # free tier: 100 texts/minute/model; Google says how long
                raise error
        embeddings = response.json().get("embeddings", [])
        if len(embeddings) != len(texts):
            raise ProviderError(self.name, "embedding count mismatch", retryable=False)
        # Truncated (Matryoshka) Gemini vectors are not unit length; normalise for cosine.
        return [l2_normalise(e["values"]) for e in embeddings]

    async def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        out: list[list[float]] = []
        for start in range(0, len(texts), GEMINI_BATCH):
            out.extend(await self._batch(texts[start : start + GEMINI_BATCH], "RETRIEVAL_DOCUMENT"))
        return out

    async def embed_query(self, text: str) -> list[float]:
        return (await self._batch([text], "RETRIEVAL_QUERY"))[0]


class LocalEmbeddings:
    """sentence-transformers model run in a worker thread (default: multilingual-e5-small).

    e5 models expect `query: ` / `passage: ` prefixes; using them is required for good recall.
    """

    name = "local"

    def __init__(
        self, *, model: str, dim: int, encoder_factory: Callable[[str], Any] | None = None
    ) -> None:
        self.model = model
        self.dim = dim
        self._encoder_factory = encoder_factory
        self._encoder: Any = None
        self._lock = threading.Lock()

    @property
    def space_key(self) -> str:
        return f"{self.name}:{self.model}:{self.dim}"

    def _load(self) -> Any:
        if self._encoder is not None:
            return self._encoder
        with self._lock:  # the worker's warm-up and a first search may ask at the same moment: load once
            return self._load_locked()

    def _load_locked(self) -> Any:
        if self._encoder is None:
            if self._encoder_factory is not None:
                self._encoder = self._encoder_factory(self.model)
            else:
                try:
                    from sentence_transformers import SentenceTransformer
                except ImportError as exc:  # pragma: no cover - depends on install
                    raise ProviderUnavailable(self.name, "sentence-transformers missing") from exc
                self._encoder = SentenceTransformer(self.model, device="cpu")
        return self._encoder

    def _prefix(self, texts: Sequence[str], kind: str) -> list[str]:
        if "e5" in self.model.lower():
            return [f"{kind}: {t}" for t in texts]
        return list(texts)

    def _encode(self, texts: list[str]) -> list[list[float]]:
        vectors = self._load().encode(texts, normalize_embeddings=True, batch_size=32)
        result = [list(map(float, v)) for v in vectors]
        if result and len(result[0]) != self.dim:
            raise ProviderError(
                self.name, f"model dim {len(result[0])} != configured {self.dim}", retryable=False
            )
        return result

    async def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        return await asyncio.to_thread(self._encode, self._prefix(texts, "passage"))

    async def embed_query(self, text: str) -> list[float]:
        return (await asyncio.to_thread(self._encode, self._prefix([text], "query")))[0]
