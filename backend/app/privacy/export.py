"""Export my data (23R): one ZIP file with every row Nexora holds about the student.

The list of tables comes from the database itself (`user_tables`), so a table added by a later stage is in the export
without anyone having to remember it. Rows are read with the student's own token (RLS). If one table cannot be read,
the whole export fails: an incomplete file that looks complete would be worse.
"""

from __future__ import annotations

import asyncio
import json
import tempfile
import zipfile
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import IO, Any

from app.core.errors import AppError

PAGE = 1000
AT_ONCE = 5
IN_MEMORY = 8 * 1024 * 1024  # a larger export is written to a temporary file

README = """Nexora: your data
Made on {made} for {email}

account.json    who you are for Nexora: account id, e-mail, sign-in methods
data/           one JSON file for each table that holds rows of yours ({tables} tables, {rows} rows)

Not inside:
- The files you uploaded. They are yours already; open a file in Subjects, Files to download it. Their names, sizes and
  places are in data/material_versions.json.
- The number lists used for searching by meaning. They are calculated from the text in data/material_chunks.json.
- Your password. Nexora never sees it; Supabase Auth keeps only a hash.
"""


async def tables(db: Any) -> list[dict[str, Any]]:
    try:
        found = await db.rpc("user_tables") or []
    except AppError as exc:
        raise AppError("EXPORT_NOT_READY", "The export is not ready on this server yet.", 503) from exc
    if not any(t["table_name"] == "user_profiles" for t in found):
        raise AppError("EXPORT_NOT_READY", "The export is not ready on this server yet.", 503)
    return found


async def _page(db: Any, table: dict[str, Any], offset: int) -> list[dict[str, Any]]:
    return await db.select(table["table_name"], {
        "select": ",".join(table["columns"]), "order": ",".join(table.get("key_columns") or table["columns"][:1]),
        "limit": str(PAGE), "offset": str(offset)})


async def build(db: Any, account: dict[str, Any], now: datetime | None = None) -> IO[bytes]:
    """→ an open temporary file, positioned at its start (the caller closes it)."""
    every = await tables(db)
    gate = asyncio.Semaphore(AT_ONCE)

    async def first(table: dict[str, Any]) -> list[dict[str, Any]]:
        async with gate:
            return await _page(db, table, 0)

    firsts = await asyncio.gather(*(first(t) for t in every))
    out: IO[bytes] = tempfile.SpooledTemporaryFile(max_size=IN_MEMORY)  # noqa: SIM115 (closed by the caller)
    try:
        total = 0
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
            for table, rows in zip(every, firsts, strict=True):
                with archive.open(f"data/{table['table_name']}.json", "w") as file:
                    file.write(b"[")
                    count = 0
                    while True:
                        for row in rows:
                            file.write((",\n" if count else "\n").encode())
                            file.write(json.dumps(row, ensure_ascii=False).encode())
                            count += 1
                        if len(rows) < PAGE:
                            break
                        rows = await _page(db, table, count)
                    file.write(b"\n]\n")
                total += count
            archive.writestr("account.json", json.dumps(account, ensure_ascii=False, indent=2))
            archive.writestr("README.txt", README.format(
                made=(now or datetime.now(UTC)).strftime("%Y-%m-%d %H:%M UTC"), email=account.get("email") or "you",
                tables=len(every), rows=total))
        out.seek(0)
        return out
    except BaseException:
        out.close()
        raise


def chunks(file: IO[bytes], size: int = 64 * 1024) -> Iterator[bytes]:
    try:
        while data := file.read(size):
            yield data
    finally:
        file.close()
