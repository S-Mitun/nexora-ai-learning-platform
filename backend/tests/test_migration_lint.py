"""Migration lint (U1 / S3): every RLS policy calls auth.uid() / auth.jwt() inside a select.

`(select auth.uid())` is evaluated once per statement; a bare `auth.uid()` in a policy runs once per row (Supabase's
RLS performance guidance). Column defaults may call it directly, so only `create policy` / `alter policy` statements
are checked. The live database is checked the same way by supabase/tests/isolation_check.sql.
"""

from __future__ import annotations

import re
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[2] / "supabase" / "migrations"
POLICY = re.compile(r"\b(create|alter)\s+policy\b.*?;", re.IGNORECASE | re.DOTALL)
WRAPPED = re.compile(r"\(\s*select\s+auth\.(uid|jwt|role)\(\)", re.IGNORECASE)
CALL = re.compile(r"auth\.(uid|jwt|role)\(\)", re.IGNORECASE)
COMMENT = re.compile(r"--[^\n]*")


def bare_calls(sql: str) -> list[str]:
    found = []
    for m in POLICY.finditer(COMMENT.sub("", sql)):
        statement = m.group(0)
        if CALL.search(WRAPPED.sub("", statement)):
            found.append(" ".join(statement.split())[:160])
    return found


def test_lint_catches_a_bare_call() -> None:
    assert bare_calls("create policy p on t for select using (auth.uid() = user_id);")
    assert not bare_calls("create policy p on t for select using ((select auth.uid()) = user_id);")
    assert not bare_calls("alter table t alter column user_id set default auth.uid();")


def test_migrations_exist() -> None:
    assert len(list(MIGRATIONS.glob("*.sql"))) >= 39


def test_no_policy_uses_a_bare_auth_call() -> None:
    problems = {f.name: bare_calls(f.read_text(encoding="utf-8")) for f in sorted(MIGRATIONS.glob("*.sql"))}
    assert {k: v for k, v in problems.items() if v} == {}


def test_the_school_catalog_migration_can_run_twice() -> None:
    """Task 7: every statement of 20261215122000_school_catalog.sql is safe to run a second time, and its header says
    what it changes beyond adding."""
    sql = COMMENT.sub("", (MIGRATIONS / "20261215122000_school_catalog.sql").read_text(encoding="utf-8"))
    head = (MIGRATIONS / "20261215122000_school_catalog.sql").read_text(encoding="utf-8").split("\n\n", 1)[0]
    assert "additive only" not in head.lower()
    assert "save_syllabus_version" in head and "title" in head
    for m in re.finditer(r'create policy ("[^"]+") on ([\w.]+)', sql, re.IGNORECASE):
        assert re.search(rf"drop policy if exists {re.escape(m[1])} on {re.escape(m[2])};", sql[: m.start()]), m[0]
    for m in re.finditer(r"add constraint (\w+)", sql, re.IGNORECASE):
        assert re.search(rf"drop constraint if exists {m[1]};", sql[: m.start()]), m[0]
    for kind in ("create table", "create index", "add column"):
        for m in re.finditer(rf"{kind}\s+(?!if not exists)(\w+)", sql, re.IGNORECASE):
            raise AssertionError(f"{m[0]} runs only once")
    body = sql.index("create or replace function public.save_syllabus_version")  # its inserts run when it is called
    for m in re.finditer(r"insert into [\w.]+", sql[:body], re.IGNORECASE):
        statement = sql[m.start(): sql.index(";", m.start())]
        assert "on conflict" in statement or "not exists" in statement, m[0]
    assert "create or replace function public.save_syllabus_version" in sql
