"""Supabase Storage client bound to the caller's JWT, so storage RLS (owner-prefix policies) applies."""

from __future__ import annotations

from urllib.parse import quote

import httpx
from fastapi import status

from app.core.errors import AppError
from app.db.supabase import shared_http_client

BUCKET = "materials"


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
        except httpx.HTTPError as exc:
            raise AppError(
                "STORAGE_UNAVAILABLE", "File storage is not reachable.", status.HTTP_503_SERVICE_UNAVAILABLE
            ) from exc
        if response.status_code >= 300:
            code = status.HTTP_403_FORBIDDEN if response.status_code in (401, 403) else status.HTTP_502_BAD_GATEWAY
            raise AppError(
                "STORAGE_ERROR", "The file storage request failed.", code, details={"status": response.status_code}
            )
        return response

    async def upload(self, path: str, data: bytes, content_type: str) -> None:
        await self._call(
            "POST",
            f"{self._base}/object/{BUCKET}/{self._key(path)}",
            content=data,
            headers={
                **self._headers,
                "Content-Type": content_type,
                "x-upsert": "false",
                "cache-control": "private, max-age=0",
            },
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

    async def remove(self, paths: list[str]) -> None:
        if paths:
            await self._call("DELETE", f"{self._base}/object/{BUCKET}", json={"prefixes": paths}, headers=self._headers)
