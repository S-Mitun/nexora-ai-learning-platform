"""23R: export, retention, sign-in facts and deleting the account. Everything here runs against fakes only."""

from __future__ import annotations

import asyncio
import io
import json
import re
import time
import uuid
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.core.config import get_settings
from app.core.errors import AppError
from app.db.service_client import ScopedServiceStorage
from app.main import app
from app.privacy import erase, retention
from tests.authkit import FakePostgrest, FakeStorage, SigningKey, install, mint

api = TestClient(app)
NOW = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)
MIGRATIONS = Path(__file__).resolve().parents[2] / "supabase" / "migrations"


def run(coro):
    return asyncio.run(coro)


def days_ago(n: float) -> str:
    return (NOW - timedelta(days=n)).isoformat()


@pytest.fixture
def site(monkeypatch, tmp_path):
    from app.worker import handlers

    key, fake, storage, user = SigningKey(), FakePostgrest(), FakeStorage(), str(uuid.uuid4())
    fake.keys["data_settings"] = "user_id"
    monkeypatch.setattr(handlers, "LABELS_DIR", tmp_path)
    reset = install(app, [key], fake, storage)

    def headers(age: int = 60, **claims):
        token = mint(key, sub=user, amr=[{"method": "password", "timestamp": int(time.time()) - age}], **claims)
        return {"Authorization": f"Bearer {token}"}

    yield {"fake": fake, "storage": storage, "user": user, "h": headers(), "headers": headers, "labels": tmp_path}
    reset()


# ----------------------------------------------------------------- export
TABLES = [{"table_name": "notes", "owner_column": "user_id", "columns": ["id", "title"], "key_columns": ["id"]},
          {"table_name": "lab_runs_from_a_later_stage", "owner_column": "user_id", "columns": ["id"], "key_columns": ["id"]},
          {"table_name": "user_profiles", "owner_column": "id", "columns": ["id", "email"], "key_columns": ["id"]}]


def test_the_export_is_a_real_zip_with_every_table_the_database_names(site) -> None:
    fake = site["fake"]
    fake.rpcs["user_tables"] = lambda _: TABLES
    fake.tables["notes"] = {f"{i:05}": {"id": f"{i:05}", "title": f"குறிப்பு {i}"} for i in range(2300)}  # three pages
    fake.tables["user_profiles"] = {site["user"]: {"id": site["user"], "email": "student@example.com"}}
    r = api.get("/api/v1/users/me/export", headers=site["h"])
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
    assert re.fullmatch(r'attachment; filename="nexora-data-\d{4}-\d\d-\d\d\.zip"', r.headers["content-disposition"])
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        assert z.testzip() is None
        assert {n for n in z.namelist() if n.startswith("data/")} == {f"data/{t['table_name']}.json" for t in TABLES}
        notes = json.loads(z.read("data/notes.json"))
        assert len(notes) == 2300 and notes[7]["title"] == "குறிப்பு 7" and len({n["id"] for n in notes}) == 2300
        assert json.loads(z.read("data/lab_runs_from_a_later_stage.json")) == []
        assert json.loads(z.read("account.json"))["email"] == "student@example.com"
        assert "3 tables, 2301 rows" in z.read("README.txt").decode()


def test_an_export_that_would_be_incomplete_fails_instead(site, monkeypatch) -> None:
    assert api.get("/api/v1/users/me/export", headers=site["h"]).json()["error"]["code"] == "EXPORT_NOT_READY"
    site["fake"].rpcs["user_tables"] = lambda _: TABLES[:1]  # the profile is missing: the list cannot be right
    assert api.get("/api/v1/users/me/export", headers=site["h"]).status_code == 503


def test_the_export_is_limited(site) -> None:
    site["fake"].rpcs.update(user_tables=lambda _: TABLES, take_rate_slot=lambda a: {"allowed": False, "retry_after": 50})
    assert api.get("/api/v1/users/me/export", headers=site["h"]).status_code == 429


# ----------------------------------------------------------------- what is deleted by itself
def test_nothing_is_deleted_by_itself_until_the_student_says_so(site) -> None:
    body = api.get("/api/v1/users/me/data-settings", headers=site["h"]).json()
    assert body == {"trash_notice_seen": False, "trash_purge": False, "trash_days": 30, "trash_starts_at": None,
                    "chat_keep_months": None, "chat_starts_at": None}


def test_the_trash_rule_needs_its_warning_and_can_be_switched_off(site) -> None:
    url, h = "/api/v1/users/me/data-settings", site["h"]
    early = api.put(url, json={"trash_purge": True}, headers=h)
    assert early.status_code == 422 and early.json()["error"]["code"] == "READ_WARNING_FIRST"
    on = api.put(url, json={"trash_purge": True, "trash_notice_seen": True}, headers=h).json()
    assert on["trash_purge"] and on["trash_notice_seen"]
    assert datetime.fromisoformat(on["trash_starts_at"]) > datetime.now(UTC) + timedelta(days=29)
    chats = api.put(url, json={"chat_keep_months": 12}, headers=h).json()
    assert chats["trash_purge"] and chats["chat_keep_months"] == 12  # the other rule stays as it was
    off = api.put(url, json={"trash_purge": False, "chat_keep_months": None}, headers=h).json()
    assert not off["trash_purge"] and off["chat_keep_months"] is None and off["trash_notice_seen"]
    assert api.put(url, json={"chat_keep_months": 1}, headers=h).status_code == 422


class Progress:
    async def stage(self, *a, **k):
        pass


def retention_env(site, rule: dict):
    from app.db.supabase import SupabaseRest

    fake, storage, user = site["fake"], site["storage"], site["user"]
    fake.tables["data_settings"] = {user: {"user_id": user, **rule}}
    for name, age in (("old", 40), ("recent", 5)):
        mid = str(uuid.uuid5(uuid.NAMESPACE_URL, name))
        fake.tables.setdefault("materials", {})[mid] = {"id": mid, "title": name, "deleted_at": days_ago(age)}
        path = f"{user}/ctx/{mid}/v1.pdf"
        fake.tables.setdefault("material_versions", {})[mid] = {"id": mid, "material_id": mid, "version_no": 1, "storage_path": path,
                                                                "rendition_path": None, "rendition_images": None}
        storage.objects[path] = b"x"
    live = str(uuid.uuid4())
    fake.tables["materials"][live] = {"id": live, "title": "in use", "deleted_at": None}
    fake.tables["chat_sessions"] = {"a": {"id": "a", "updated_at": days_ago(400)}, "b": {"id": "b", "updated_at": days_ago(10)}}
    db = SupabaseRest("https://test-project.supabase.co", "k", "jwt",
                      client=httpx.AsyncClient(transport=httpx.MockTransport(fake.handler)))
    files = ScopedServiceStorage("https://test-project.supabase.co", "sb_secret_x", user,
                                 client=httpx.AsyncClient(transport=httpx.MockTransport(storage.handler)))
    return db, files


ON = {"trash_notice_seen_at": days_ago(60), "trash_purge_on_at": days_ago(60), "chat_keep_months": None, "chat_keep_on_at": None}


def test_only_files_that_were_30_days_in_trash_are_deleted_with_their_stored_file(site) -> None:
    db, files = retention_env(site, ON)
    assert run(retention.apply(db, files, Progress(), NOW)) == {"files": 1, "chats": 0}
    assert sorted(m["title"] for m in site["fake"].tables["materials"].values()) == ["in use", "recent"]
    assert len(site["storage"].objects) == 1 and len(site["fake"].tables["chat_sessions"]) == 2
    note = next(iter(site["fake"].tables["notifications"].values()))
    assert note["kind"] == "data_deleted" and note["data"] == {"files": 1, "chats": 0}  # the student is told


@pytest.mark.parametrize("rule", [
    {**ON, "trash_purge_on_at": None},  # switched off after the job was queued
    {**ON, "trash_purge_on_at": days_ago(3)},  # switched on three days ago: old files get their 30 days first
])
def test_a_rule_that_is_off_or_new_deletes_nothing(site, rule) -> None:
    db, files = retention_env(site, rule)
    assert run(retention.apply(db, files, Progress(), NOW)) == {"files": 0, "chats": 0}
    assert len(site["fake"].tables["materials"]) == 3 and "notifications" not in site["fake"].tables


def test_a_file_restored_at_the_last_moment_stays(site, monkeypatch) -> None:
    db, files = retention_env(site, ON)

    async def restored(*_):
        return {"id": "x", "deleted_at": None}

    monkeypatch.setattr(retention.materials_repo, "get_material", restored)
    assert run(retention.apply(db, files, Progress(), NOW))["files"] == 0


def test_unused_chats_go_after_the_chosen_months(site) -> None:
    db, files = retention_env(site, {**ON, "trash_purge_on_at": None, "chat_keep_months": 12, "chat_keep_on_at": days_ago(31)})
    assert run(retention.apply(db, files, Progress(), NOW)) == {"files": 0, "chats": 1}
    assert list(site["fake"].tables["chat_sessions"]) == ["b"]


def test_the_worker_never_lists_or_removes_files_of_another_student(site) -> None:
    files = ScopedServiceStorage("https://x.supabase.co", "sb_secret_x", site["user"])
    with pytest.raises(PermissionError):
        run(files.remove([f"{uuid.uuid4()}/ctx/a.pdf"]))
    with pytest.raises(PermissionError):
        run(files.list_all(str(uuid.uuid4())))


# ----------------------------------------------------------------- sign-in facts
def test_open_sessions_mark_this_one_and_missing_facts_are_said(site) -> None:
    assert api.get("/api/v1/users/me/security", headers=site["h"]).json()["available"] is False
    site["fake"].rpcs["my_sign_in"] = lambda _: {"has_password": True, "sessions": [
        {"id": "s-1", "device": "Firefox"}, {"id": "s-2", "device": "Phone"}]}
    body = api.get("/api/v1/users/me/security", headers=site["h"]).json()
    assert body["has_password"] and [s["current"] for s in body["sessions"]] == [True, False]


# ----------------------------------------------------------------- deleting the account
@pytest.fixture
def auth_server(monkeypatch):
    """A stand-in for Supabase Auth: nothing real can be deleted from a test."""
    seen, answer = [], {"status": 200}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(answer["status"], json={})

    monkeypatch.setattr(get_settings(), "SUPABASE_SECRET_KEY", SecretStr("sb_secret_TESTONLY"))
    monkeypatch.setattr(erase, "shared_http_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    return {"seen": seen, "answer": answer}


def delete(site, email="student@example.com", **kw):
    return api.request("DELETE", "/api/v1/users/me", json={"confirm_email": email}, headers=site["headers"](**kw))


def test_the_account_goes_with_every_stored_file_and_the_training_labels(site, auth_server) -> None:
    me, other = site["user"], str(uuid.uuid4())
    site["storage"].objects = {f"{me}/ctx/m{i}/v1/slide-{i}.webp": b"x" for i in range(230)} | {f"{other}/ctx/a.pdf": b"y"}
    (site["labels"] / f"{me}.jsonl").write_text("{}")
    (site["labels"] / f"{other}.jsonl").write_text("{}")
    assert delete(site, " Student@Example.com ").status_code == 204
    assert list(site["storage"].objects) == [f"{other}/ctx/a.pdf"]  # only this student's files
    request = auth_server["seen"][0]
    assert request.method == "DELETE" and str(request.url).endswith(f"/auth/v1/admin/users/{me}")
    assert request.headers["apikey"] == "sb_secret_TESTONLY" and "authorization" not in request.headers
    assert [p.name for p in site["labels"].iterdir()] == [f"{other}.jsonl"]


@pytest.mark.parametrize(("email", "age", "code"), [
    ("someone@else.com", 60, "CONFIRMATION_REQUIRED"), ("DELETE", 60, "CONFIRMATION_REQUIRED"),
    ("student@example.com", 7200, "SIGN_IN_AGAIN")])
def test_without_the_typed_address_and_a_recent_sign_in_nothing_is_touched(site, auth_server, email, age, code) -> None:
    site["storage"].objects = {f"{site['user']}/ctx/a.pdf": b"x"}
    r = delete(site, email, age=age)
    assert r.json()["error"]["code"] == code
    assert auth_server["seen"] == [] and len(site["storage"].objects) == 1


def test_a_file_saved_by_a_running_job_during_the_deletion_goes_too(site, monkeypatch) -> None:
    async def slow_auth(*_):
        site["storage"].objects[f"{site['user']}/ctx/m/v/rendition.pdf"] = b"late"

    monkeypatch.setattr(get_settings(), "SUPABASE_SECRET_KEY", SecretStr("sb_secret_TESTONLY"))
    monkeypatch.setattr(erase, "delete_auth_user", slow_auth)
    assert delete(site).status_code == 204 and site["storage"].objects == {}


def test_a_failed_deletion_is_said_and_can_be_repeated(site, auth_server) -> None:
    auth_server["answer"]["status"] = 500
    failed = delete(site)
    assert failed.status_code == 502 and "Try again" in failed.json()["error"]["message"]
    auth_server["answer"]["status"] = 404  # the account is gone already: the second try still ends well
    assert delete(site).status_code == 204


def test_a_token_without_the_sign_in_time_is_not_enough() -> None:
    with pytest.raises(AppError) as refused:
        erase.check("a@b.co", "a@b.co", {})
    assert refused.value.code == "SIGN_IN_AGAIN"


def user_tables() -> list[tuple[str, str, str]]:
    """(migration, table, its SQL) for every table with rows of a student, and the SQL of all migrations."""
    found = []
    for file in sorted(MIGRATIONS.glob("*.sql")):
        sql = re.sub(r"--[^\n]*", "", file.read_text(encoding="utf-8"))
        found += [(file.name, table, body) for table, body in
                  re.findall(r"create table (?:if not exists )?public\.(\w+)\s*\((.*?)\n\);", sql, re.S | re.I)
                  if re.search(r"^\s*user_id\s+uuid", body, re.M)]
    return found


def test_every_table_of_a_student_is_closed_to_everyone_else() -> None:
    """Row Level Security on, a policy that compares with the signed-in student, nothing for visitors."""
    sql = re.sub(r"--[^\n]*", "", "\n".join(f.read_text(encoding="utf-8") for f in sorted(MIGRATIONS.glob("*.sql"))))
    revoked = " ".join(re.findall(r"revoke all on (.*?) from[^;]*\banon\b", sql, re.S | re.I))
    open_tables = []
    for _, table, _ in user_tables():
        rls = re.search(rf"alter table public\.{table}\s+enable row level security", sql, re.I)
        policies = re.findall(rf"create policy [^;]*? on public\.{table}\s[^;]*;", sql, re.S | re.I)
        own = policies and all(re.search(r"\(select auth\.uid\(\)\) = user_id", p) for p in policies)
        if not rls or not own or not re.search(rf"public\.{table}\b", revoked):
            open_tables.append(table)
    assert len(user_tables()) >= 35 and open_tables == []


def test_deleting_the_account_removes_every_row_of_the_student() -> None:
    """Every `user_id` column is tied to the account with ON DELETE CASCADE, so no table can be forgotten."""
    loose = [f"{file}: {table}" for file, table, body in user_tables() if not re.search(
        r"^\s*user_id\s+uuid[^\n]*references auth\.users\s*\(id\)\s+on delete cascade", body, re.M)]
    assert loose == []
