"""Supabase Storage client bound to the caller's JWT, so storage RLS (owner-prefix policies) applies."""

from __future__ import annotations

import logging
from urllib.parse import quote

import httpx
from fastapi import status

from app.core.errors import AppError
from app.db.supabase import shared_http_client

BUCKET = "materials"
logger = logging.getLogger("nexora.storage")

# Uploads go from this server to Supabase over the user's internet connection. A fixed short timeout failed real
# files (2.5 MB took ~33 s on a ~0.6 Mbit/s uplink), so the write timeout grows with the file size, assuming a
# slow-but-working 16 KB/s, between 60 s and 30 min.
MIN_UPLOAD_SECONDS = 60.0
MAX_UPLOAD_SECONDS = 1800.0
WORST_CASE_BYTES_PER_SECOND = 16_000


def upload_timeout(size: int) -> httpx.Timeout:
    seconds = min(MAX_UPLOAD_SECONDS, max(MIN_UPLOAD_SECONDS, size / WORST_CASE_BYTES_PER_SECOND))
    return httpx.Timeout(seconds, connect=10.0)


class StorageClient:
    def __init__(self, base_url: str, api_key: str, bearer: str, *, client: httpx.AsyncClient | None = None) -> None:
        self._base = f"{base_url.rstrip('/')}/storage/v1"
        self._headers = {"apikey": api_key, "Authorization": f"Bearer {bearer}"}
        self._client = client or shared_http_client()

    @staticmethod
    def _key(path: str) -> str:
        return "/".join(quote(part, safe="") for part in path.split("/"))

    async def _call(self, method: str, url: str, **kwargs) -> httpx.Response:
        try:
            response = await self._client.request(method, url, **kwargs)
        except httpx.TimeoutException as exc:
            logger.warning("storage %s timed out: %s", method, type(exc).__name__)
            raise AppError(
                "STORAGE_TIMEOUT",
                "Saving took too long on a slow connection. Try again, or upload a smaller file.",
                status.HTTP_504_GATEWAY_TIMEOUT,
            ) from exc
        except httpx.HTTPError as exc:
            logger.warning("storage %s failed: %s: %s", method, type(exc).__name__, exc)
            raise AppError(
                "STORAGE_UNAVAILABLE", "File storage is not reachable.", status.HTTP_503_SERVICE_UNAVAILABLE
            ) from exc
        if response.status_code >= 300:
            logger.warning("storage %s answered HTTP %s: %s", method, response.status_code, response.text[:200])
            code = status.HTTP_403_FORBIDDEN if response.status_code in (401, 403) else status.HTTP_502_BAD_GATEWAY
            raise AppError(
                "STORAGE_ERROR", "The file storage request failed.", code, details={"status": response.status_code}
            )
        return response

    async def upload(self, path: str, data: bytes, content_type: str, *, upsert: bool = False) -> None:
        await self._call(
            "POST",
            f"{self._base}/object/{BUCKET}/{self._key(path)}",
            content=data,
            headers={
                **self._headers,
                "Content-Type": content_type,
                "x-upsert": "true" if upsert else "false",
                "cache-control": "private, max-age=0",
            },
            timeout=upload_timeout(len(data)),
        )

    async def signed_url(self, path: str, expires_in: int = 300) -> str:
        response = await self._call(
            "POST",
            f"{self._base}/object/sign/{BUCKET}/{self._key(path)}",
            json={"expiresIn": expires_in},
            headers=self._headers,
        )
        signed = response.json().get("signedURL") or response.json().get("signedUrl")
        if not signed:
            raise AppError("STORAGE_ERROR", "Could not create a preview link.", status.HTTP_502_BAD_GATEWAY)
        return f"{self._base}{signed}" if signed.startswith("/") else signed

    async def signed_urls(self, paths: list[str], expires_in: int = 600) -> list[str | None]:
        """Short-lived links for many objects in one request (e.g. every slide of a deck)."""
        if not paths:
            return []
        for path in paths:
            self._key(path)  # same path checks as single objects (the worker's client limits them to one student)
        response = await self._call(
            "POST", f"{self._base}/object/sign/{BUCKET}", json={"expiresIn": expires_in, "paths": paths},
            headers=self._headers,
        )
        by_path = {}
        for item in response.json() or []:
            signed = item.get("signedURL") or item.get("signedUrl")
            if signed and not item.get("error"):
                by_path[item.get("path")] = f"{self._base}{signed}" if signed.startswith("/") else signed
        return [by_path.get(p) for p in paths]

    async def download(self, path: str, size_hint: int = 0) -> bytes:
        """Read a private object with the caller's JWT (storage RLS decides)."""
        response = await self._call(
            "GET", f"{self._base}/object/authenticated/{BUCKET}/{self._key(path)}", headers=self._headers,
            timeout=upload_timeout(size_hint),
        )
        return response.content

    async def list_all(self, folder: str, *, cap: int = 100_000) -> list[str]:
        """Every object under a folder, with its full path (Storage lists one folder at a time)."""
        self._key(f"{folder}/")  # the same ownership check as for single objects
        found: list[str] = []
        waiting = [folder.strip("/")]
        while waiting and len(found) < cap:
            here = waiting.pop()
            offset = 0
            while True:
                response = await self._call(
                    "POST", f"{self._base}/object/list/{BUCKET}", headers=self._headers,
                    json={"prefix": here, "limit": 1000, "offset": offset,
                          "sortBy": {"column": "name", "order": "asc"}})
                items = response.json() or []
                for item in items:  # a folder has no id
                    (found if item.get("id") else waiting).append(f"{here}/{item['name']}")
                offset += len(items)
                if len(items) < 1000:
                    break
        return found

    async def remove(self, paths: list[str]) -> None:
        for path in paths:
            self._key(path)  # the worker's client refuses files of another student here too
        if paths:
            await self._call("DELETE", f"{self._base}/object/{BUCKET}", json={"prefixes": paths}, headers=self._headers)
