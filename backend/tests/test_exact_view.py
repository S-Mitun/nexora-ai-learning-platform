"""Exact view of Office files (PDF made by PowerPoint/Word or LibreOffice) and the text inside slide/Word pictures."""

from __future__ import annotations

import asyncio
import io
import uuid

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.db.service_client import ServiceRest
from app.documents import convert, layout
from app.main import app
from app.worker import handlers, queue
from app.worker.queue import Progress
from tests.authkit import FakePostgrest, FakeStorage, SigningKey, install, mint
from tests.test_jobs import BASE, fake_client, scoped

api = TestClient(app)


def run(coro):
    return asyncio.run(coro)


def png(width: int = 600, height: int = 300, colour: str = "white") -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (width, height), colour).save(out, format="PNG")
    return out.getvalue()


# --------------------------------------------------------------------------------------------- text inside pictures
class FakeTesseract:
    configured = True

    def __init__(self, text: str = "Respondent A\nInterrogator\nRespondent B", confidence: float = 0.9) -> None:
        self.text, self.confidence, self.calls = text, confidence, 0

    def read(self, image: bytes, **_):
        self.calls += 1
        return type("R", (), {"text": self.text, "confidence": self.confidence})()


def deck_with_pictures() -> bytes:
    from pptx import Presentation
    from pptx.util import Inches

    deck = Presentation()
    logo = png(300, 120, "navy")
    for n in range(4):
        s = deck.slides.add_slide(deck.slide_layouts[5])
        s.shapes.title.text = f"Slide {n + 1}"
        s.shapes.add_picture(io.BytesIO(logo), Inches(0.2), Inches(0.2), Inches(2), Inches(0.8))  # on every slide
    diagram = deck.slides[1].shapes.add_picture(io.BytesIO(png()), Inches(1), Inches(2), Inches(6), Inches(3))
    diagram._element.xpath("./p:nvPicPr/p:cNvPr")[0].set("descr", r"D:\Old PC\AI\PPT\images\turing.jpg")
    out = io.BytesIO()
    deck.save(out)
    return out.getvalue()


def test_slide_pictures_are_read_and_repeated_logos_are_skipped(monkeypatch) -> None:
    import app.providers.registry as registry

    ocr = FakeTesseract()
    monkeypatch.setattr(registry, "get_tesseract", lambda: ocr)
    lay = layout.extract(deck_with_pictures(), "pptx")
    figures = [(e.page_no, e.text) for e in lay.elements if e.kind == "figure"]
    # the logo is on all four slides (furniture): never read; the diagram's stored file path is not a description
    assert figures == [(2, "Picture text: Respondent A\nInterrogator\nRespondent B")]
    assert ocr.calls == 1
    assert next(p for p in lay.pages if p.page_no == 2).engine == "tesseract"


def test_unsure_or_symbol_only_picture_text_is_dropped(monkeypatch) -> None:
    import app.providers.registry as registry

    monkeypatch.setattr(registry, "get_tesseract", lambda: FakeTesseract("Respondent A", confidence=0.3))
    lay = layout.extract(deck_with_pictures(), "pptx")
    assert not [e for e in lay.elements if e.kind == "figure"]


def test_ocr_cleanup_keeps_words_in_the_main_script() -> None:
    assert layout._clean_ocr("SRI KRISHNA\n- + షు, => |\nNAAC A++ Accredited 641008") == (
        "SRI KRISHNA\nNAAC A++ Accredited 641008")
    assert layout._clean_ocr("தேடல் வழிமுறை\nBFS") == "தேடல் வழிமுறை"


def test_word_pictures_are_read_where_they_sit(monkeypatch) -> None:
    from docx import Document
    from docx.shared import Inches

    import app.providers.registry as registry

    monkeypatch.setattr(registry, "get_tesseract", lambda: FakeTesseract("Queue grows level by level"))
    doc = Document()
    doc.add_heading("Breadth-first search", 1)
    doc.add_picture(io.BytesIO(png()), width=Inches(4))
    doc.add_paragraph("BFS uses a FIFO queue.")
    out = io.BytesIO()
    doc.save(out)
    lay = layout.extract(out.getvalue(), "docx")
    assert [(e.kind, e.text) for e in lay.elements] == [
        ("heading", "Breadth-first search"), ("figure", "Picture text: Queue grows level by level"),
        ("paragraph", "BFS uses a FIFO queue.")]


# --------------------------------------------------------------------------------------------------- converter
def test_converter_choice(monkeypatch) -> None:
    from app.core.config import get_settings

    convert.engine_for.cache_clear()
    monkeypatch.setattr(get_settings(), "OFFICE_CONVERTER", "auto")
    monkeypatch.setattr(convert, "_office_registered", lambda prog: prog == "PowerPoint.Application")
    monkeypatch.setattr(convert, "_soffice", lambda: "/usr/bin/soffice")
    try:
        assert convert.engine_for("pptx") == "powerpoint" and convert.engine_for("ppt") == "powerpoint"
        assert convert.engine_for("docx") == "libreoffice"  # no Word here: LibreOffice instead
        assert convert.engine_for("pdf") is None
        convert.engine_for.cache_clear()
        monkeypatch.setattr(get_settings(), "OFFICE_CONVERTER", "off")
        assert convert.engine_for("pptx") is None
        with pytest.raises(LookupError):
            run(convert.to_pdf("pptx", b"x"))
    finally:
        convert.engine_for.cache_clear()


# -------------------------------------------------------------------------------------------- the render job
@pytest.fixture
def render_env(monkeypatch):
    fake, user = FakePostgrest(), str(uuid.uuid4())
    m, v = str(uuid.uuid4()), str(uuid.uuid4())
    path = f"{user}/ctx/{m}/v1/deck.pptx"
    fake.tables["materials"] = {m: {"id": m, "user_id": user, "title": "Deck", "kind": "pptx", "current_version_id": v,
                                    "deleted_at": None}}
    fake.tables["material_versions"] = {v: {"id": v, "user_id": user, "material_id": m, "version_no": 1,
                                            "storage_path": path, "size_bytes": 10}}
    fake.tables["processing_jobs"] = {"j": {"id": "j", "stages": []}}

    class Store:
        def __init__(self):
            self.saved: dict[str, tuple[bytes, str, bool]] = {}

        async def download(self, p, size=0):
            assert p == path
            return b"PK-deck"

        async def upload(self, p, data, ctype, *, upsert=False):
            self.saved[p] = (data, ctype, upsert)

    progress = Progress(ServiceRest(BASE, "k", client=fake_client(fake)), {"id": "j", "stages": []})
    return {"fake": fake, "db": scoped(fake, user), "store": Store(), "m": m, "v": v, "path": path,
            "progress": progress}


def test_render_job_saves_the_exact_view_next_to_the_file(render_env, monkeypatch) -> None:
    async def to_pdf(kind, data):
        assert (kind, data) == ("pptx", b"PK-deck")
        return b"%PDF-1.7 slides", "powerpoint"

    async def pictures(pdf):
        return [b"webp-1", b"webp-2"]

    monkeypatch.setattr(convert, "to_pdf", to_pdf)
    monkeypatch.setattr(convert, "slide_images", pictures)
    e = render_env
    out = run(handlers.render_original(e["db"], e["store"], {"target": {"material_id": e["m"], "version_id": e["v"]}},
                                       e["progress"]))
    folder = e["path"].rsplit("/", 1)[0]
    rendition = folder + "/rendition.pdf"
    assert out["status"] == "ready" and out["engine"] == "powerpoint" and out["slides"] == 2
    assert e["store"].saved == {rendition: (b"%PDF-1.7 slides", "application/pdf", True),
                                folder + "/slides/001.webp": (b"webp-1", "image/webp", True),
                                folder + "/slides/002.webp": (b"webp-2", "image/webp", True)}
    row = e["fake"].tables["material_versions"][e["v"]]
    assert (row["rendition_status"], row["rendition_path"], row["rendition_engine"], row["rendition_images"]) == (
        "ready", rendition, "powerpoint", 2)


def test_slide_pictures_are_drawn_from_the_pdf_one_per_page() -> None:
    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument.new()
    for _ in range(3):
        doc.new_page(720, 540)
    buf = io.BytesIO()
    doc.save(buf)
    images = run(convert.slide_images(buf.getvalue(), width=400))
    assert len(images) == 3
    first = Image.open(io.BytesIO(images[0]))
    assert first.format == "WEBP" and first.size == (400, 300)  # the deck's own 4:3 shape


def test_render_job_without_a_converter_says_so_and_failures_are_recorded(render_env, monkeypatch) -> None:
    e = render_env

    async def missing(kind, data):
        raise LookupError("no Office converter installed")

    monkeypatch.setattr(convert, "to_pdf", missing)
    job = {"target": {"material_id": e["m"], "version_id": e["v"]}}
    assert run(handlers.render_original(e["db"], e["store"], job, e["progress"])) == {"status": "unavailable"}
    assert e["fake"].tables["material_versions"][e["v"]]["rendition_status"] == "unavailable"

    async def broken(kind, data):
        raise RuntimeError("powerpoint could not convert the file")

    monkeypatch.setattr(convert, "to_pdf", broken)
    with pytest.raises(RuntimeError):  # the worker retries it with backoff
        run(handlers.render_original(e["db"], e["store"], job, e["progress"]))
    row = e["fake"].tables["material_versions"][e["v"]]
    assert row["rendition_status"] == "failed" and "could not convert" in row["rendition_error"]


def test_legacy_ppt_is_read_from_its_pdf_then_checked(render_env, monkeypatch) -> None:
    from app.documents import service as documents

    e = render_env
    e["fake"].tables["materials"][e["m"]]["kind"] = "ppt"
    read = {}

    async def to_pdf(kind, data):
        return b"%PDF slides", "libreoffice"

    async def process(db, material_id, version_id, kind, mime, data, **kw):
        read.update(kind=kind, data=data, follow_up=kw.get("follow_up"))
        return 12

    async def no_pictures(pdf):
        return []

    monkeypatch.setattr(convert, "to_pdf", to_pdf)
    monkeypatch.setattr(convert, "slide_images", no_pictures)
    monkeypatch.setattr(documents, "process", process)
    out = run(handlers.render_original(e["db"], e["store"], {"target": {"material_id": e["m"], "version_id": e["v"]}},
                                       e["progress"]))
    assert out["pages"] == 12 and read == {"kind": "pdf", "data": b"%PDF slides", "follow_up": False}
    assert [j["kind"] for j in e["fake"].tables["processing_jobs"].values() if j.get("kind")] == [
        "check_relevance", "index_material"]  # then made searchable


# ------------------------------------------------------------------------------------------------------- the API
@pytest.fixture
def api_env(monkeypatch):
    key, fake, storage = SigningKey(), FakePostgrest(), FakeStorage()
    m, v = str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["materials"] = {m: {"id": m, "title": "Deck", "kind": "pptx", "status": "ready", "context_id": "c",
                                    "subject_id": None, "current_version_id": v, "deleted_at": None,
                                    "created_at": "x", "updated_at": "x"}}
    fake.tables["material_versions"] = {v: {"id": v, "material_id": m, "version_no": 1, "storage_path": "u/c/m/v1/d.pptx",
                                            "mime": "application/vnd.ms-powerpoint", "rendition_status": "ready",
                                            "rendition_path": "u/c/m/v1/rendition.pdf", "rendition_engine": "powerpoint"}}
    storage.objects.update({"u/c/m/v1/d.pptx": b"x", "u/c/m/v1/rendition.pdf": b"%PDF"})
    reset = install(app, [key], fake, storage)
    yield {"h": {"Authorization": f"Bearer {mint(key)}"}, "fake": fake, "m": m, "v": v}
    reset()


def test_file_link_carries_the_exact_view_and_checking_is_not_counted_as_opening(api_env, monkeypatch) -> None:
    monkeypatch.setattr(convert, "engine_for", lambda kind: "powerpoint")
    body = api.get(f"/api/v1/materials/{api_env['m']}/file?record=false", headers=api_env["h"]).json()
    assert body["rendition"]["status"] == "ready" and "rendition.pdf" in body["rendition"]["url"]
    assert body["rendition"]["available"] is True
    assert not api_env["fake"].tables.get("learning_events")  # a check is not an "opened" activity


def test_render_endpoint_queues_one_job(api_env, monkeypatch) -> None:
    url = f"/api/v1/materials/{api_env['m']}/render"
    monkeypatch.setattr(convert, "engine_for", lambda kind: None)
    assert api.post(url, headers=api_env["h"]).json() == {"status": "unavailable"}
    monkeypatch.setattr(convert, "engine_for", lambda kind: "powerpoint")
    assert api.post(url, headers=api_env["h"]).json() == {"status": "queued"}
    [job] = api_env["fake"].tables["processing_jobs"].values()
    assert job["kind"] == "render_original" and job["target"] == {"material_id": api_env["m"], "version_id": api_env["v"]}
    assert queue.STAGES["render_original"] == ["make exact view", "save", "slide pictures"]


def test_slide_links_for_the_viewer(api_env, monkeypatch) -> None:
    url = f"/api/v1/materials/{api_env['m']}/slides"
    assert api.get(url, headers=api_env["h"]).json() == {"count": 0, "urls": []}  # no pictures yet
    api_env["fake"].tables["material_versions"][api_env["v"]]["rendition_images"] = 2

    async def sign_many(self, paths, expires_in=600):
        return [f"https://signed/{p}" for p in paths]

    from app.db.storage import StorageClient

    monkeypatch.setattr(StorageClient, "signed_urls", sign_many)
    body = api.get(url, headers=api_env["h"]).json()
    assert body["count"] == 2 and body["urls"] == ["https://signed/u/c/m/v1/slides/001.webp",
                                                   "https://signed/u/c/m/v1/slides/002.webp"]
