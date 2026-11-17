"""Wikipedia as the default open source for topic articles (CC BY-SA 4.0 — attribution and link shown with every use).

MediaWiki API (no key). Requests carry a descriptive User-Agent, as Wikimedia's policy asks, without any user data.
Only the articles relevant to a topic are fetched (never dumps), and only their relevant sections are used.
"""

from __future__ import annotations

import asyncio
import re
from dataclasses import dataclass, field

import httpx

USER_AGENT = "NexoraLearning/0.1 (educational study app; open-source project)"
LICENSE = "CC BY-SA 4.0"
MAX_ARTICLE_CHARS = 20000


@dataclass
class WikiArticle:
    title: str
    url: str
    lang: str
    sections: list[tuple[str, str]] = field(default_factory=list)  # (heading, text)


def _api(lang: str) -> str:
    return f"https://{lang}.wikipedia.org/w/api.php"


def split_sections(title: str, text: str) -> list[tuple[str, str]]:
    """'== Heading ==' markers (exsectionformat=wiki) → [(heading, text)], lead section first."""
    out: list[tuple[str, str]] = []
    heading, buf = title, []
    for line in text.split("\n"):
        m = re.match(r"^(=+)\s*(.+?)\s*\1\s*$", line.strip())
        if m:
            if "".join(buf).strip():
                out.append((heading, "\n".join(buf).strip()))
            heading, buf = m.group(2), []
        else:
            buf.append(line)
    if "".join(buf).strip():
        out.append((heading, "\n".join(buf).strip()))
    skip = {
        "see also",
        "references",
        "notes",
        "further reading",
        "external links",
        "bibliography",
        "citations",
        "sources",
    }
    return [(h, t) for h, t in out if h.lower() not in skip and len(t) > 80]


async def search_titles(
    query: str, *, lang: str = "en", limit: int = 5, client: httpx.AsyncClient | None = None
) -> list[str]:
    params = {"action": "query", "list": "search", "srsearch": query, "srlimit": limit, "format": "json"}
    async with _client(client) as c:
        r = await c.get(_api(lang), params=params)
    return [x["title"] for x in r.json().get("query", {}).get("search", [])] if r.status_code == 200 else []


async def fetch_articles(
    titles: list[str], *, lang: str = "en", client: httpx.AsyncClient | None = None
) -> list[WikiArticle]:
    """Resolve redirects, drop missing/disambiguation pages, return article sections (in the order asked).

    TextExtracts returns a *whole-article* extract for only one page per request, so each title is its own request
    (run concurrently).
    """
    wanted = list(dict.fromkeys(t for t in titles if t))[:10]
    if not wanted:
        return []
    async with _client(client) as c:
        results = await asyncio.gather(*(_fetch_one(c, t, lang) for t in wanted), return_exceptions=True)
    out: list[WikiArticle] = []
    seen: set[str] = set()
    for result in results:
        if isinstance(result, WikiArticle) and result.title not in seen:
            seen.add(result.title)
            out.append(result)
    return out


async def _fetch_one(c: httpx.AsyncClient, title: str, lang: str) -> WikiArticle | None:
    params = {
        "action": "query",
        "prop": "extracts|info|pageprops",
        "explaintext": 1,
        "exsectionformat": "wiki",
        "inprop": "url",
        "titles": title,
        "redirects": 1,
        "format": "json",
        "formatversion": 2,
    }
    r = await c.get(_api(lang), params=params)
    if r.status_code != 200:
        return None
    pages = r.json().get("query", {}).get("pages", [])
    if not pages:
        return None
    page = pages[0]
    if page.get("missing") or "disambiguation" in (page.get("pageprops") or {}):
        return None
    text = (page.get("extract") or "")[:MAX_ARTICLE_CHARS]
    if len(text) < 200:
        return None
    return WikiArticle(page["title"], page.get("fullurl", ""), lang, split_sections(page["title"], text))


def _client(client: httpx.AsyncClient | None):
    if client is not None:
        return _Borrowed(client)
    return httpx.AsyncClient(timeout=20, headers={"User-Agent": USER_AGENT}, follow_redirects=True)


class _Borrowed:
    """Use a caller-owned client in `async with` without closing it."""

    def __init__(self, client: httpx.AsyncClient) -> None:
        self._client = client

    async def __aenter__(self) -> httpx.AsyncClient:
        return self._client

    async def __aexit__(self, *exc: object) -> None:
        return None
