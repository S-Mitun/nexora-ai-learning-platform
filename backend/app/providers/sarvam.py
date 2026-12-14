"""Sarvam AI — Indian-language services (https://api.sarvam.ai, header `api-subscription-key`).

Capabilities (request shapes verified live on 2026-11-17 unless marked "documented"):
* text & language  — language identification (`/text-lid`), translation (`/translate`), transliteration (documented)
* speech           — speech-to-text Saaras (`/speech-to-text`), text-to-speech Bulbul (`/text-to-speech`, base64 WAV)
* document AI      — Sarvam Vision OCR for PDFs/images in 22 Indian languages + English:
                     submit `/doc-ai/v1/job/parse` → poll `/status` → read `/results` (pages → blocks → text)
* document translation — async jobs `/translate/document/jobs` (documented; create → upload → start → status)
* pronunciation dictionaries — `/text-to-speech/pronunciation-dictionary` (documented; used by Bulbul via dict_id)
* chat             — `/v1/chat/completions` with sarvam-105b (documented)

Errors become ProviderError; HTTP 402 (out of credits) is reported as not retryable.
"""

from __future__ import annotations

import asyncio
import base64
import html
import json
import re
from dataclasses import dataclass, field
from typing import Any

import httpx

from app.providers import usage
from app.providers.base import ProviderError, ProviderUnavailable
from app.providers.http import pooled

NAME = "sarvam"
TERMINAL = {"completed", "partially_completed", "failed", "rejected"}
# Running headers/footers and page numbers are not content; "image" blocks are the model's *description* of a
# picture (e.g. a signature) — never text printed on the page — so they must not enter a syllabus or a document.
SKIP_TAGS = {"header", "footer", "page-number", "image"}


def html_tables_to_text(text: str) -> str:
    """Sarvam returns tables as HTML; keep one line per row with the cell texts in order."""
    if "<table" not in text:
        return text

    def table(match: re.Match[str]) -> str:
        lines = []
        for row in re.findall(r"<tr[^>]*>(.*?)</tr>", match.group(0), flags=re.S | re.I):
            cells = re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, flags=re.S | re.I)
            texts = [html.unescape(" ".join(re.sub(r"<[^>]+>", " ", c).split())) for c in cells]
            lines.append(" ".join(t for t in texts if t))
        return "\n".join(line for line in lines if line)

    return re.sub(r"<table.*?</table>", table, text, flags=re.S | re.I)


@dataclass
class DocPage:
    page: int
    text: str
    language: str | None = None


@dataclass
class DocResult:
    job_id: str
    status: str
    pages: list[DocPage] = field(default_factory=list)


def _error(response: httpx.Response) -> ProviderError:
    try:
        body = response.json()
        err = body.get("error") if isinstance(body.get("error"), dict) else body
        message = err.get("message") or err.get("detail") or str(body)[:200]
    except ValueError:
        message = response.text[:200]
    if response.status_code == 402:
        return ProviderError(
            NAME, "out of Sarvam credits (HTTP 402) — add credits in the Sarvam dashboard", retryable=False
        )
    if response.status_code in (401, 403):
        return ProviderError(NAME, "the Sarvam API key was rejected", retryable=False)
    retryable = response.status_code in (408, 429) or response.status_code >= 500
    return ProviderError(NAME, f"HTTP {response.status_code}: {message}", retryable=retryable)


class SarvamClient:
    def __init__(
        self,
        api_key: str | None,
        *,
        base_url: str = "https://api.sarvam.ai",
        translate_model: str = "sarvam-translate:v1",
        stt_model: str = "saaras:v4",
        tts_model: str = "bulbul:v3",
        chat_model: str = "sarvam-105b",
        timeout: float = 60.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._key = api_key
        self._base = base_url.rstrip("/")
        self.translate_model = translate_model
        self.stt_model = stt_model
        self.tts_model = tts_model
        self.chat_model = chat_model
        self._timeout = timeout
        self._transport = transport

    @property
    def configured(self) -> bool:
        return bool(self._key)

    def _client(self) -> Any:
        if not self._key:
            raise ProviderUnavailable(NAME, "SARVAM_API_KEY is not set")
        return pooled(base_url=self._base, headers={"api-subscription-key": self._key},
                      timeout=self._timeout, transport=self._transport)

    async def _call(self, method: str, path: str, **kwargs: Any) -> Any:
        if method == "GET":  # asking how a job is doing uses no allowance
            return await self._send(method, path, **kwargs)
        sent = kwargs.get("json") or kwargs.get("data") or {}
        with usage.call(NAME, sent.get("model") or path.strip("/").split("/")[0]) as used:
            data = await self._send(method, path, **kwargs)
            spent = data.get("usage") if isinstance(data, dict) else None
            if isinstance(spent, dict):
                used.tokens(spent.get("prompt_tokens"), spent.get("completion_tokens"))
            return data

    async def _send(self, method: str, path: str, **kwargs: Any) -> Any:
        try:
            async with self._client() as client:
                response = await client.request(method, path, **kwargs)
        except httpx.HTTPError as exc:
            raise ProviderError(NAME, f"transport error: {exc}") from exc
        if response.status_code >= 300:
            raise _error(response)
        return response.json()

    # ----------------------------------------------------------------------------- text & language
    async def identify_language(self, text: str) -> dict[str, str | None]:
        """{'language_code': 'ta-IN', 'script_code': 'Taml'} (11 languages; input ≤ 1000 chars)."""
        data = await self._call("POST", "/text-lid", json={"input": text[:1000]})
        return {"language_code": data.get("language_code"), "script_code": data.get("script_code")}

    async def translate(self, text: str, *, source: str, target: str, mode: str = "formal") -> str:
        """Translate ≤ 2000 characters (sarvam-translate:v1). Use translate_long for longer text."""
        body = {
            "input": text[:2000],
            "source_language_code": source,
            "target_language_code": target,
            "model": self.translate_model,
            "mode": mode,
        }
        return (await self._call("POST", "/translate", json=body)).get("translated_text", "")

    async def translate_long(self, text: str, *, source: str, target: str) -> str:
        """Split on paragraph/sentence boundaries so each request stays under the 2000-character limit."""
        chunks: list[str] = []
        current = ""
        for part in text.replace("\r", "").split("\n"):
            if len(current) + len(part) + 1 > 1800 and current:
                chunks.append(current)
                current = ""
            current = f"{current}\n{part}" if current else part
        if current:
            chunks.append(current)
        out = [await self.translate(c, source=source, target=target) if c.strip() else c for c in chunks]
        return "\n".join(out)

    async def transliterate(self, text: str, *, source: str, target: str) -> str:
        body = {"input": text[:1000], "source_language_code": source, "target_language_code": target}
        return (await self._call("POST", "/transliterate", json=body)).get("transliterated_text", "")

    # ----------------------------------------------------------------------------- speech
    async def speech_to_text(
        self, audio: bytes, *, filename: str = "audio.wav", language: str = "unknown", mode: str | None = None
    ) -> dict[str, Any]:
        """Short clips (< 30 s). mode='translate' (saaras:v3) returns English."""
        data: dict[str, str] = {"model": self.stt_model if not mode else "saaras:v3", "language_code": language}
        if mode:
            data["mode"] = mode
        result = await self._call("POST", "/speech-to-text", files={"file": (filename, audio)}, data=data)
        return {"transcript": result.get("transcript", ""), "language_code": result.get("language_code")}

    async def text_to_speech(
        self, text: str, *, language: str, speaker: str | None = None, pace: float = 1.0, dict_id: str | None = None
    ) -> bytes:
        """WAV audio for ≤ 2500 characters (bulbul:v3) in en/hi/bn/gu/kn/ml/mr/od/pa/ta/te-IN."""
        # The API reference names the field `language_code`; the established name is `target_language_code`.
        # Both are accepted (verified live), so both are sent.
        body: dict[str, Any] = {
            "text": text[:2500],
            "language_code": language,
            "target_language_code": language,
            "model": self.tts_model,
            "pace": pace,
        }
        if speaker:
            body["speaker"] = speaker
        if dict_id:
            body["dict_id"] = dict_id
        audios = (await self._call("POST", "/text-to-speech", json=body)).get("audios") or []
        if not audios:
            raise ProviderError(NAME, "no audio returned", retryable=True)
        return base64.b64decode(audios[0])

    async def create_pronunciation_dictionary(self, pronunciations: dict[str, dict[str, str]]) -> str:
        """{'ta-IN': {'BFS': 'பி எஃப் எஸ்'}} → dictionary id for text_to_speech(dict_id=…) (max 100 words)."""
        payload = json.dumps({"pronunciations": pronunciations}).encode()
        data = await self._call(
            "POST",
            "/text-to-speech/pronunciation-dictionary",
            files={"file": ("dictionary.json", payload, "application/json")},
        )
        return data.get("dictionary_id", "")

    # ----------------------------------------------------------------------------- chat
    async def chat(
        self, messages: list[dict[str, str]], *, max_tokens: int = 1024, reasoning_effort: str = "low"
    ) -> str:
        body = {
            "model": self.chat_model,
            "messages": messages,
            "max_tokens": max_tokens,
            "reasoning_effort": reasoning_effort,
        }
        data = await self._call("POST", "/v1/chat/completions", json=body)
        return data["choices"][0]["message"].get("content") or ""

    # ----------------------------------------------------------------------------- document AI (OCR)
    async def parse_document(
        self, data: bytes, *, filename: str, language: str = "en-IN", poll_seconds: float = 2.0, timeout: float = 180.0
    ) -> DocResult:
        """Sarvam Vision OCR (≤ 20 pages per job): submit, wait for completion, return text per page."""
        job = await self._call(
            "POST", "/doc-ai/v1/job/parse", files={"file": (filename, data)}, data={"language": language}
        )
        job_id = job["job_id"]
        status = job.get("status", "pending")
        waited = 0.0
        while status not in TERMINAL:
            if waited >= timeout:
                raise ProviderError(NAME, f"document job still {status} after {timeout:.0f}s")
            await asyncio.sleep(poll_seconds)
            waited += poll_seconds
            status = (await self._call("GET", f"/doc-ai/v1/job/{job_id}/status")).get("status", "pending")
        if status in ("failed", "rejected"):
            raise ProviderError(NAME, f"document job {status}", retryable=False)
        results = await self._call("GET", f"/doc-ai/v1/job/{job_id}/results")
        pages: list[DocPage] = []
        for doc in results.get("documents", []):
            for page in doc.get("pages", []):
                blocks = sorted(page.get("blocks", []), key=lambda b: b.get("reading_order", 0))
                text = "\n".join(
                    html_tables_to_text(b["text"])
                    for b in blocks
                    if b.get("text") and b.get("layout_tag") not in SKIP_TAGS
                )
                pages.append(
                    DocPage(page=int(page.get("page_num", len(pages) + 1)), text=text, language=doc.get("language"))
                )
        return DocResult(job_id=job_id, status=status, pages=pages)

    # ----------------------------------------------------------------------------- document translation
    async def start_document_translation(
        self, data: bytes, *, filename: str, mime: str, source: str, targets: list[str], genre: str = "ACADEMIC"
    ) -> str:
        """Create a job, upload the file to its signed URL (without our key) and start it. Returns the job id."""
        job = await self._call(
            "POST",
            "/translate/document/jobs",
            json={
                "source_language_code": source,
                "target_language_codes": targets,
                "original_filename": filename,
                "genre": genre,
            },
        )
        async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as raw:
            put = await raw.put(
                job["upload_url"], content=data, headers={"Content-Type": mime, "x-ms-blob-type": "BlockBlob"}
            )
        if put.status_code >= 300:
            raise ProviderError(NAME, f"document upload failed (HTTP {put.status_code})")
        await self._call("POST", f"/translate/document/jobs/{job['job_id']}/start")
        return job["job_id"]

    async def document_translation_status(self, job_id: str) -> dict[str, Any]:
        return await self._call("GET", f"/translate/document/jobs/{job_id}/live-status")
