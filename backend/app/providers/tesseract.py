"""Tesseract OCR (local, offline) through its command-line program — no LLM, no network.

Configured with TESSERACT_CMD (path to tesseract.exe) and TESSERACT_LANGS (e.g. eng+tam+tel). The image is passed
on stdin and the result read from stdout (TSV, so each word's confidence is available).
"""

from __future__ import annotations

import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

from app.providers.base import ProviderError, ProviderUnavailable

NAME = "tesseract"


@dataclass
class TesseractResult:
    text: str
    confidence: float | None  # mean word confidence 0–1


class Tesseract:
    def __init__(self, cmd: str | None, *, languages: str = "eng+tam+tel", timeout: float = 120.0) -> None:
        self._cmd = cmd or shutil.which("tesseract")
        self.languages = languages
        self._timeout = timeout

    @property
    def configured(self) -> bool:
        return bool(self._cmd) and Path(self._cmd).exists()

    def installed_languages(self) -> list[str]:
        if not self.configured:
            return []
        out = subprocess.run([self._cmd, "--list-langs"], capture_output=True, text=True, timeout=30, check=False)
        return [ln.strip() for ln in out.stdout.splitlines()[1:] if ln.strip()]

    def read(self, image: bytes, *, languages: str | None = None, psm: int = 3) -> TesseractResult:
        if not self.configured:
            raise ProviderUnavailable(NAME, "TESSERACT_CMD is not set or the program is missing")
        args = [self._cmd, "stdin", "stdout", "-l", languages or self.languages, "--psm", str(psm), "tsv"]
        try:
            proc = subprocess.run(args, input=image, capture_output=True, timeout=self._timeout, check=False)
        except subprocess.TimeoutExpired as exc:
            raise ProviderError(NAME, "OCR timed out") from exc
        if proc.returncode != 0:
            raise ProviderError(NAME, proc.stderr.decode("utf-8", "replace")[:200] or "OCR failed", retryable=False)
        lines: dict[tuple[int, int, int], list[str]] = {}
        confidences: list[float] = []
        for row in proc.stdout.decode("utf-8", "replace").splitlines()[1:]:
            cols = row.split("\t")
            if len(cols) < 12 or not cols[11].strip():
                continue
            key = (int(cols[2]), int(cols[3]), int(cols[4]))  # block, paragraph, line
            lines.setdefault(key, []).append(cols[11])
            if float(cols[10]) >= 0:
                confidences.append(float(cols[10]) / 100)
        text = "\n".join(" ".join(words) for _, words in sorted(lines.items()))
        return TesseractResult(text=text, confidence=sum(confidences) / len(confidences) if confidences else None)
