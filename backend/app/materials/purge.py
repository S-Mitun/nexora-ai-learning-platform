"""Deleting a material for good: every stored file first, then the rows (mappings, pages and passages go with them)."""

from __future__ import annotations

import uuid
from typing import Any

from app.documents import convert
from app.repositories import materials as repo


async def delete_for_good(db: Any, storage: Any, material_id: uuid.UUID) -> None:
    versions = await repo.versions(db, material_id)
    paths = [v["storage_path"] for v in versions] + [v["rendition_path"] for v in versions if v.get("rendition_path")]
    paths += [convert.slide_path(v["rendition_path"], n) for v in versions if v.get("rendition_path")
              for n in range(1, (v.get("rendition_images") or 0) + 1)]
    await storage.remove(paths)
    await repo.delete_material_row(db, material_id)
