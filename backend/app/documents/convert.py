"""Office files → PDF, so slides and Word pages are shown exactly as their author made them (and legacy .ppt/.doc can
be read at all).

Engines, best first:
* **Microsoft Office** (Windows, PowerPoint/Word installed) — the same renderer that made the file, so the output is
  exact. Driven through a separate PowerShell process (COM), macros forced off, the file opened read-only.
* **LibreOffice** (`soffice --headless --convert-to pdf`) — any OS; very close for most decks.
* none → the viewer falls back to the in-browser preview and says it is approximate.

Each conversion runs in its own temporary folder with fixed file names (nothing from the student reaches a command
line), one at a time, and is stopped after `TIMEOUT` seconds.
"""

from __future__ import annotations

import asyncio
import logging
import os
import shutil
import subprocess
import sys
import tempfile
from functools import lru_cache
from pathlib import Path

logger = logging.getLogger("nexora.convert")
TIMEOUT = 240.0
KINDS = ("pptx", "ppt", "docx", "doc")
_lock = asyncio.Lock()

# Opens one file read-only without a window, macros disabled, saves it as PDF and leaves any PowerPoint/Word the
# student has open untouched (PowerPoint is shared between programs: quit it only when nothing else is open).
_PS = r"""
param([string]$Kind, [string]$In, [string]$Out)
$ErrorActionPreference = 'Stop'
if ($Kind -in @('pptx','ppt')) {
  $app = New-Object -ComObject PowerPoint.Application
  try {
    $app.AutomationSecurity = 3
    $p = $app.Presentations.Open($In, -1, 0, 0)
    try { $p.SaveAs($Out, 32) } finally { $p.Close() }
  } finally {
    if ($app.Presentations.Count -eq 0) { $app.Quit() }
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($app)
  }
} else {
  $app = New-Object -ComObject Word.Application
  try {
    $app.Visible = $false
    $app.DisplayAlerts = 0
    $app.AutomationSecurity = 3
    $d = $app.Documents.Open($In, $false, $true, $false)
    try { $d.ExportAsFixedFormat($Out, 17) } finally { $d.Close(0) }
  } finally {
    $app.Quit()
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($app)
  }
}
"""


def _office_registered(prog_id: str) -> bool:
    if sys.platform != "win32":
        return False
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, prog_id):
            return True
    except OSError:
        return False


def _soffice() -> str | None:
    found = shutil.which("soffice") or shutil.which("libreoffice")
    if found:
        return found
    for candidate in (r"C:\Program Files\LibreOffice\program\soffice.exe",
                      r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
                      "/Applications/LibreOffice.app/Contents/MacOS/soffice"):
        if os.path.exists(candidate):
            return candidate
    return None


@lru_cache(maxsize=8)
def engine_for(kind: str) -> str | None:
    """Which converter will make the PDF for this kind of file ('powerpoint' / 'word' / 'libreoffice' / None)."""
    from app.core.config import get_settings

    choice = get_settings().OFFICE_CONVERTER
    if kind not in KINDS or choice == "off":
        return None
    office = "powerpoint" if kind in ("pptx", "ppt") else "word"
    prog_id = {"powerpoint": "PowerPoint.Application", "word": "Word.Application"}[office]
    if choice in ("auto", "office") and _office_registered(prog_id):
        return office
    if choice in ("auto", "libreoffice") and _soffice():
        return "libreoffice"
    return None


def _run(engine: str, kind: str, data: bytes) -> bytes:
    with tempfile.TemporaryDirectory(prefix="nexora-convert-") as folder:
        src = Path(folder) / f"in.{kind}"
        out = Path(folder) / "in.pdf"
        src.write_bytes(data)
        if engine == "libreoffice":
            cmd = [_soffice() or "soffice", "--headless", "--norestore", f"-env:UserInstallation=file:///{folder}/lo",
                   "--convert-to", "pdf", "--outdir", folder, str(src)]
        else:
            script = Path(folder) / "convert.ps1"
            script.write_text(_PS, encoding="utf-8")
            cmd = ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(script),
                   "-Kind", kind, "-In", str(src), "-Out", str(out)]
        try:
            done = subprocess.run(cmd, capture_output=True, timeout=TIMEOUT, check=False,  # noqa: S603 — fixed argv
                                  creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError(f"{engine} took longer than {int(TIMEOUT)} s") from exc
        if not out.exists() or out.stat().st_size == 0:
            detail = (done.stderr or done.stdout or b"").decode("utf-8", "replace").strip().splitlines()
            raise RuntimeError(f"{engine} could not convert the file: {(detail[-1] if detail else 'no output')[:300]}")
        return out.read_bytes()


async def to_pdf(kind: str, data: bytes) -> tuple[bytes, str]:
    """(PDF bytes, engine). Raises LookupError when no converter is installed, RuntimeError when conversion fails."""
    engine = engine_for(kind)
    if engine is None:
        raise LookupError("no Office converter installed (PowerPoint/Word or LibreOffice)")
    async with _lock:  # Office automation handles one file at a time
        pdf = await asyncio.to_thread(_run, engine, kind, data)
    logger.info("converted %s with %s (%d bytes → %d bytes)", kind, engine, len(data), len(pdf))
    return pdf, engine


SLIDE_WIDTH = 1600  # pixels: sharp on large screens, ~50-150 KB per slide as WebP


def _slide_images(pdf: bytes, width: int, quality: int) -> list[bytes]:
    import io

    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(io.BytesIO(pdf))
    try:
        out = []
        for page in doc:
            scale = width / page.get_size()[0]
            image = page.render(scale=scale).to_pil().convert("RGB")
            buf = io.BytesIO()
            image.save(buf, format="WEBP", quality=quality, method=4)
            out.append(buf.getvalue())
        return out
    finally:
        doc.close()


async def slide_images(pdf: bytes, *, width: int = SLIDE_WIDTH, quality: int = 82) -> list[bytes]:
    """One picture per page of the exact-view PDF (slides are shown one at a time, exactly as PowerPoint draws them)."""
    return await asyncio.to_thread(_slide_images, pdf, width, quality)


def slide_path(rendition_path: str, number: int) -> str:
    return rendition_path.rsplit("/", 1)[0] + f"/slides/{number:03d}.webp"
