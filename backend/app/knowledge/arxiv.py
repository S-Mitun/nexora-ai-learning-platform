"""arXiv research abstracts for the ADVANCED level of topic articles (metadata is CC0; every paper is linked).

Public API (export.arxiv.org, Atom XML, no key). arXiv asks clients to be gentle: one query per article build,
a few results, a descriptive User-Agent, no user data.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass

import httpx

from app.knowledge.wikipedia import USER_AGENT

API = "https://export.arxiv.org/api/query"
LICENSE = "arXiv metadata (CC0)"
ATOM = {"a": "http://www.w3.org/2005/Atom"}
TIMEOUT = 8.0  # usually answers in 1-2 s; an ADVANCED article never waits long for it
# Words that only frame a syllabus topic: "The OSI Reference Model" must search OSI/Reference/Model, or arXiv
# (every word is required) finds nothing.
STOPWORDS = {"the", "and", "for", "with", "its", "into", "from", "introduction", "basics", "basic", "overview",
             "fundamentals", "concepts", "concept", "using", "between"}


@dataclass
class Paper:
    title: str
    summary: str
    url: str
    published: str
    authors: list[str]


def parse(xml: str) -> list[Paper]:
    root = ET.fromstring(xml)
    out = []
    for entry in root.findall("a:entry", ATOM):
        title = re.sub(r"\s+", " ", entry.findtext("a:title", "", ATOM)).strip()
        summary = re.sub(r"\s+", " ", entry.findtext("a:summary", "", ATOM)).strip()
        url = entry.findtext("a:id", "", ATOM).strip()
        if not title or not summary or "arxiv.org" not in url:
            continue
        authors = [a.findtext("a:name", "", ATOM) for a in entry.findall("a:author", ATOM)][:4]
        out.append(
            Paper(
                title,
                summary,
                url.replace("http://", "https://"),
                entry.findtext("a:published", "", ATOM)[:10],
                authors,
            )
        )
    return out


async def search(topic: str, context: str, *, limit: int = 6, client: httpx.AsyncClient | None = None) -> list[Paper]:
    """Most relevant papers for '<topic>' within '<context>' (e.g. the subject). Empty on any failure."""
    words = [w for w in re.findall(r"[A-Za-z0-9+-]{3,}", topic) if w.lower() not in STOPWORDS][:6]
    if not words:
        return []
    query = " AND ".join(f"all:{w}" for w in words)
    ctx_words = [w for w in re.findall(r"[A-Za-z]{4,}", context)][:2]
    if ctx_words:
        query = f"({query}) AND ({' OR '.join(f'all:{w}' for w in ctx_words)})"
    params = {"search_query": query, "start": 0, "max_results": limit, "sortBy": "relevance"}
    try:
        if client is not None:
            r = await client.get(API, params=params)
        else:
            async with httpx.AsyncClient(timeout=TIMEOUT,headers={"User-Agent": USER_AGENT}) as c:
                r = await c.get(API, params=params)
        return parse(r.text) if r.status_code == 200 else []
    except (httpx.HTTPError, ET.ParseError):
        return []
