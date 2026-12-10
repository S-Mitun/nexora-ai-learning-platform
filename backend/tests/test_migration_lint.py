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
