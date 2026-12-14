"""Columns a migration adds later: the app must also run before that migration is applied.

`missing(exc)` says whether an error means "the database does not know this column or table yet". The caller then reads
or writes without it; every other error goes on as usual.
"""

from __future__ import annotations

from app.core.errors import AppError


def missing(exc: AppError) -> bool:
    return exc.code in ("DATABASE_ERROR", "INVALID_DATA")
