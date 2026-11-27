"""08R Materials hub: validation, private storage, duplicates, versions, trash, manual topic mapping, compare."""

import io
import uuid

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.materials.files import MaterialRejected, default_title, inspect_upload, safe_filename
from app.services.curriculum import compare_versions
from tests.authkit import FakePostgrest, FakeStorage, SigningKey, install, mint
from tests.test_curriculum_parsing import _pdf_with_text

client = TestClient(app, base_url="http://127.0.0.1")
NOW = "2026-11-16T10:00:00+00:00"


def _pptx(slides: int) -> bytes:
    from pptx import Presentation

    prs = Presentation()
    for _ in range(slides):
        prs.slides.add_slide(prs.slide_layouts[6])
    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()


def _docx() -> bytes:
    from docx import Document

    doc = Document()
    doc.add_paragraph("Normalization notes")
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


# --------------------------------------------------------------------------- file inspection
def test_kinds_are_identified_by_content_with_page_counts() -> None:
    pdf = inspect_upload(_pdf_with_text(["UNIT I"]), "anything.bin")
    assert (pdf.kind, pdf.page_count, pdf.mime) == ("pdf", 1, "application/pdf")
    assert inspect_upload(_pptx(3), "slides.pptx").page_count == 3
    assert inspect_upload(_docx(), "notes.docx").kind == "docx"
    png = inspect_upload(b"\x89PNG\r\n\x1a\n" + b"\x00" * 20, "x.png")
    assert (png.kind, png.extension) == ("image", "png")
    assert inspect_upload(b"\xff\xd8\xff\xe0" + b"\x00" * 20, "photo.jpeg").extension == "jpg"
    legacy = inspect_upload(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 50, "old.ppt")
    assert legacy.kind == "ppt" and legacy.needs_conversion
    assert inspect_upload("UNIT I தமிழ்".encode(), "notes.txt").kind == "txt"


@pytest.mark.parametrize(
    ("data", "name", "msg"),
    [
        (b"", "x.pdf", "empty"),
        (b"MZ\x90\x00 executable", "virus.pdf", "Unsupported"),
        (b"PK\x03\x04not-a-real-zip", "x.docx", "damaged"),
        (b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1rest", "macro.xls", "legacy"),
        (b"\xff\xfe\x00binary", "a.txt", "UTF-8"),
    ],
)
def test_bad_uploads_are_rejected(data: bytes, name: str, msg: str) -> None:
    with pytest.raises(MaterialRejected, match=msg):
        inspect_upload(data, name)


def test_safe_storage_names_and_titles() -> None:
    assert safe_filename("../../etc/pass wd.PDF", "pdf") == "pass_wd.pdf"
    assert safe_filename("தமிழ் நூல்.pdf", "pdf") == "material.pdf"
    assert default_title("CN_unit-3_notes.pdf") == "CN unit 3 notes"


def test_compare_versions_reports_added_removed_renamed() -> None:
    base = {"units": [{"number": 1, "title": "Intro", "topics": [{"title": "Networks"}, {"title": "OSI model"}]},
                      {"number": 2, "title": "Old unit", "topics": [{"title": "Token ring"}]}]}
    target = {"units": [{"number": 1, "title": "Introduction", "topics": [{"title": "networks"}, {"title": "TCP/IP"}]},
                        {"number": 3, "title": "Security", "topics": [{"title": "TLS"}]}]}
    diff = compare_versions(base, target)
    assert diff["units_renamed"] == [{"number": 1, "from": "Intro", "to": "Introduction"}]
    assert diff["units_added"] == [{"number": 3, "title": "Security"}] and diff["units_removed"] == [{"number": 2, "title": "Old unit"}]
    assert {"unit": 1, "title": "TCP/IP"} in diff["topics_added"] and {"unit": 3, "title": "TLS"} in diff["topics_added"]
    assert {"unit": 1, "title": "OSI model"} in diff["topics_removed"] and {"unit": 2, "title": "Token ring"} in diff["topics_removed"]
    assert diff["topics_unchanged"] == 1


# --------------------------------------------------------------------------- API
@pytest.fixture
def env():
    key = SigningKey()
    fake, storage = FakePostgrest(), FakeStorage()
    me, ctx, other_ctx = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    base = {"user_id": me, "level_code": "ug", "curriculum_id": None, "custom_curriculum": None, "programme_id": None,
            "department_id": None, "stream": None, "term": 4, "institution": None, "regulation": "R2021",
            "created_at": NOW, "updated_at": NOW, "archived_at": None}
    fake.tables["academic_contexts"] = {ctx: base | {"id": ctx, "title": "IT Sem 4", "is_active": True},
                                        other_ctx: base | {"id": other_ctx, "title": "Old", "is_active": False}}
    cn, other = str(uuid.uuid4()), str(uuid.uuid4())
    subj = {"code": None, "description": None, "credits": None, "color": None, "position": 0, "catalog_subject_id": None,
            "archived_at": None, "created_at": NOW, "updated_at": NOW}
    fake.tables["subjects"] = {cn: subj | {"id": cn, "context_id": ctx, "name": "Computer Networks"},
                               other: subj | {"id": other, "context_id": other_ctx, "name": "Old subject"}}
    v_active, v_old, v_other = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    t_routing, t_old, t_foreign = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["syllabus_topics"] = {
        t_routing: {"id": t_routing, "title": "Routing algorithms", "version_id": v_active, "unit_id": "u3", "parent_id": None,
                    "syllabus_versions": {"subject_id": cn, "is_active": True}},
        t_old: {"id": t_old, "title": "Token ring", "version_id": v_old, "unit_id": "u9", "parent_id": None,
                "syllabus_versions": {"subject_id": cn, "is_active": False}},
        t_foreign: {"id": t_foreign, "title": "Foreign", "version_id": v_other, "unit_id": "ux", "parent_id": None,
                    "syllabus_versions": {"subject_id": other, "is_active": True}},
    }
    fake.rpcs["materials_overview"] = lambda args: {"total": 0, "unmapped": 0, "no_subject": 0, "needs_review": 0, "subjects": []}
    reset = install(app, [key], fake, storage)
    yield {"fake": fake, "storage": storage, "h": {"Authorization": f"Bearer {mint(key, sub=me)}"}, "me": me, "ctx": ctx,
           "cn": cn, "t_routing": t_routing, "t_old": t_old, "t_foreign": t_foreign}
    reset()


def upload(env, data: bytes, name: str = "CN_unit3.pdf", **form) -> dict:
    r = client.post("/api/v1/materials", headers=env["h"], files={"file": (name, data, "application/octet-stream")}, data=form)
    return r


def _material_row(env, material_id: str) -> dict:
    return env["fake"].tables["materials"][material_id]


def _hydrate(env, material_id: str) -> None:
    """The fake has no FK embedding: attach the current version like PostgREST would."""
    row = _material_row(env, material_id)
    row["current"] = env["fake"].tables["material_versions"].get(row.get("current_version_id"), None) if row.get("current_version_id") else None
    for v in env["fake"].tables["material_versions"].values():
        if v["id"] == row.get("current_version_id"):
            row["current"] = v


def test_upload_stores_privately_under_user_prefix_and_logs_event(env) -> None:
    r = upload(env, _pdf_with_text(["Routing"]), subject_id=env["cn"])
    assert r.status_code == 201, r.text
    material = r.json()["material"]
    assert material["title"] == "CN unit3" and material["kind"] == "pdf" and material["status"] == "uploaded"
    [key] = env["storage"].objects
    assert key.startswith(f"{env['me']}/{env['ctx']}/{material['id']}/v1/") and key.endswith("CN_unit3.pdf")
    version = next(iter(env["fake"].tables["material_versions"].values()))
    assert version["page_count"] == 1 and len(version["sha256"]) == 64
    assert any(e["event_type"] == "material.uploaded" for e in env["fake"].tables["learning_events"].values())


def test_duplicate_file_is_refused_with_pointer_to_existing(env) -> None:
    data = _pdf_with_text(["Same"])
    first = upload(env, data).json()["material"]
    env["fake"].tables["material_versions"][next(iter(env["fake"].tables["material_versions"]))]["materials"] = {
        "id": first["id"], "title": first["title"], "deleted_at": None, "context_id": env["ctx"]}
    dup = upload(env, data, name="copy.pdf")
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "DUPLICATE_FILE"
    assert dup.json()["error"]["details"]["material_id"] == first["id"]


def test_rejected_file_and_foreign_subject(env) -> None:
    assert upload(env, b"MZ\x90 exe", name="setup.pdf").status_code == 422
    other_subject = [s for s in env["fake"].tables["subjects"].values() if s["name"] == "Old subject"][0]["id"]
    assert upload(env, _pdf_with_text(["x"]), subject_id=other_subject).json()["error"]["code"] == "INVALID_SUBJECT"
    assert env["storage"].objects == {}


def test_storage_failure_leaves_no_orphan_row(env) -> None:
    env["storage"].fail_uploads = True
    r = upload(env, _pdf_with_text(["x"]))
    assert r.status_code == 502
    assert env["fake"].tables.get("materials", {}) == {}


def test_manual_mapping_rules_and_audit(env) -> None:
    mid = upload(env, _pdf_with_text(["Routing"]), subject_id=env["cn"]).json()["material"]["id"]
    _hydrate(env, mid)
    url = f"/api/v1/materials/{mid}/mappings"
    old = client.post(url, headers=env["h"], json={"topic_id": env["t_old"]})
    assert old.status_code == 409 and old.json()["error"]["code"] == "VERSION_INACTIVE"
    foreign = client.post(url, headers=env["h"], json={"topic_id": env["t_foreign"]})
    assert foreign.status_code == 422 and foreign.json()["error"]["code"] == "WRONG_CONTEXT"
    beyond = client.post(url, headers=env["h"], json={"topic_id": env["t_routing"], "location_from": 1, "location_to": 5})
    assert beyond.status_code == 422 and beyond.json()["error"]["code"] == "OUT_OF_RANGE"
    backwards = client.post(url, headers=env["h"], json={"topic_id": env["t_routing"], "location_from": 3, "location_to": 2})
    assert backwards.status_code == 422

    ok = client.post(url, headers=env["h"], json={"topic_id": env["t_routing"], "location_from": 1, "location_to": 1})
    assert ok.status_code == 201, ok.text
    mapping = next(iter(env["fake"].tables["material_topic_mappings"].values()))
    assert (mapping["method"], mapping["status"], mapping["location_from"]) == ("manual", "verified", 1)
    history = list(env["fake"].tables["material_mapping_history"].values())
    assert history[0]["action"] == "created"
    assert client.post(url, headers=env["h"], json={"topic_id": env["t_routing"]}).json()["error"]["code"] == "ALREADY_MAPPED"


def test_correcting_an_automatic_mapping_and_rejecting(env) -> None:
    mid = upload(env, _pdf_with_text(["Routing"]), subject_id=env["cn"]).json()["material"]["id"]
    _hydrate(env, mid)
    mapping_id = str(uuid.uuid4())
    env["fake"].tables["material_topic_mappings"] = {mapping_id: {
        "id": mapping_id, "material_id": mid, "topic_id": env["t_routing"], "syllabus_version_id": "v", "method": "automatic",
        "status": "suggested", "location_kind": "page", "location_from": None, "location_to": None, "confidence": 0.61,
        "created_at": NOW, "updated_at": NOW}}
    r = client.patch(f"/api/v1/materials/mappings/{mapping_id}", headers=env["h"], json={"location_from": 1, "location_to": 1})
    assert r.status_code == 200
    row = env["fake"].tables["material_topic_mappings"][mapping_id]
    assert (row["method"], row["status"]) == ("corrected", "verified")
    client.patch(f"/api/v1/materials/mappings/{mapping_id}", headers=env["h"], json={"status": "rejected"})
    actions = [h["action"] for h in env["fake"].tables["material_mapping_history"].values()]
    assert actions == ["verified", "rejected"]



def test_switching_a_link_to_the_whole_file_clears_its_page_range(env) -> None:
    """A whole-file link covers every page; a range left behind would tag only part of the file's passages."""
    mid = upload(env, _pdf_with_text(["Routing", "More"]), subject_id=env["cn"]).json()["material"]["id"]
    _hydrate(env, mid)
    mapping_id = str(uuid.uuid4())
    env["fake"].tables["material_topic_mappings"] = {mapping_id: {
        "id": mapping_id, "material_id": mid, "topic_id": env["t_routing"], "syllabus_version_id": "v", "method": "manual",
        "status": "verified", "location_kind": "page", "location_from": 1, "location_to": 1, "confidence": None,
        "created_at": NOW, "updated_at": NOW}}
    r = client.patch(f"/api/v1/materials/mappings/{mapping_id}", headers=env["h"], json={"location_kind": "whole"})
    assert r.status_code == 200, r.text
    row = env["fake"].tables["material_topic_mappings"][mapping_id]
    assert (row["location_kind"], row["location_from"], row["location_to"]) == ("whole", None, None)

def test_new_version_sends_verified_mappings_back_for_review(env) -> None:
    mid = upload(env, _pdf_with_text(["v1"]), subject_id=env["cn"]).json()["material"]["id"]
    _hydrate(env, mid)
    client.post(f"/api/v1/materials/{mid}/mappings", headers=env["h"], json={"topic_id": env["t_routing"]})
    r = client.post(f"/api/v1/materials/{mid}/versions", headers=env["h"],
                    files={"file": ("CN_v2.pdf", _pdf_with_text(["v2 changed"]), "application/pdf")})
    assert r.status_code == 201, r.text
    mapping = next(iter(env["fake"].tables["material_topic_mappings"].values()))
    assert mapping["status"] == "needs_review" and "Version 2" in mapping["note"]
    assert any(k.split("/")[3] == "v2" for k in env["storage"].objects)
    same = client.post(f"/api/v1/materials/{mid}/versions", headers=env["h"],
                       files={"file": ("again.pdf", _pdf_with_text(["v2 changed"]), "application/pdf")})
    assert same.status_code == 409
    wrong_kind = client.post(f"/api/v1/materials/{mid}/versions", headers=env["h"],
                             files={"file": ("x.pptx", _pptx(1), "application/octet-stream")})
    assert wrong_kind.json()["error"]["code"] == "KIND_MISMATCH"


def test_open_file_gives_short_lived_link_and_records_page(env) -> None:
    mid = upload(env, _pdf_with_text(["x"])).json()["material"]["id"]
    r = client.get(f"/api/v1/materials/{mid}/file", headers=env["h"], params={"page": 1})
    assert r.status_code == 200 and "token=" in r.json()["url"] and r.json()["expires_in"] == 300
    opened = [e for e in env["fake"].tables["learning_events"].values() if e["event_type"] == "material.opened"]
    assert opened and opened[0]["payload"]["page"] == 1


def test_trash_restore_and_permanent_delete(env) -> None:
    mid = upload(env, _pdf_with_text(["x"])).json()["material"]["id"]
    assert client.delete(f"/api/v1/materials/{mid}/permanent", headers=env["h"], params={"confirm": "DELETE"}).status_code == 409
    client.delete(f"/api/v1/materials/{mid}", headers=env["h"])
    assert _material_row(env, mid)["deleted_at"]
    client.post(f"/api/v1/materials/{mid}/restore", headers=env["h"])
    assert _material_row(env, mid)["deleted_at"] is None
    client.delete(f"/api/v1/materials/{mid}", headers=env["h"])
    assert client.delete(f"/api/v1/materials/{mid}/permanent", headers=env["h"], params={"confirm": "yes"}).status_code == 422
    gone = client.delete(f"/api/v1/materials/{mid}/permanent", headers=env["h"], params={"confirm": "DELETE"})
    assert gone.status_code == 204
    assert env["storage"].objects == {} and mid not in env["fake"].tables["materials"]


def test_materials_require_auth() -> None:
    assert client.get("/api/v1/materials").status_code == 401
    assert client.post("/api/v1/materials", files={"file": ("a.pdf", b"%PDF-1.4", "application/pdf")}).status_code == 401


def test_storage_upload_timeout_grows_with_file_size_and_slow_links_get_a_clear_message() -> None:
    import asyncio

    import httpx

    from app.core.errors import AppError
    from app.db.storage import StorageClient, upload_timeout

    assert upload_timeout(100_000).write == 60.0  # small files: at least a minute
    assert upload_timeout(2_527_457).write == 2_527_457 / 16_000  # the 2.5 MB slide deck: ~158 s, not 15 s
    assert upload_timeout(50 * 1024 * 1024).write == 1800.0  # capped at 30 minutes

    def slow(request: httpx.Request) -> httpx.Response:
        raise httpx.WriteTimeout("timed out", request=request)

    storage = StorageClient("https://x.supabase.co", "pk", "jwt", client=httpx.AsyncClient(transport=httpx.MockTransport(slow)))
    with pytest.raises(AppError) as err:
        asyncio.run(storage.upload("u/c/m/v1/a.pptx", b"x" * 10, "application/octet-stream"))
    assert err.value.code == "STORAGE_TIMEOUT" and "slow" in err.value.message
