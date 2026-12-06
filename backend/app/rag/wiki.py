"""Wikipedia as live world knowledge for the assistant (14R review, part B).

The assistant answers any question a student asks, not only questions about their materials. Groq's web search is
the freshest source, but its free daily allowance runs out. Wikipedia's API is free and needs no key, and one request
(≈ 0.7 s) returns the opening sections of the best-matching articles. So every *Materials + world knowledge*
question also gets a few Wikipedia passages:

* **Search.** English questions are searched by their key words and as asked (they find different articles).
  Tamil/Telugu questions are searched by their key words on that language's Wikipedia, and on English Wikipedia
  when an English version of the question is known. Each search is one request (search and article text come
  together); the requests are made one at a time.
* **Passages.** Wikipedia's article order is kept; from each article, the passage that best matches the question's
  words is taken (`web.best_passages`), if it holds at least half of the question's key words. They are
  given to the answer model as numbered *open* sources (CC BY-SA 4.0, linked), never as the student's materials.
* **Rate limits.** Results are remembered for a day per question. Wikimedia's rate limit is respected: after a
  429, Wikipedia is not asked again until the time it gives has passed. When Wikipedia is unreachable, the answer
  goes on without it.
"""

from __future__ import annotations

import logging
import re
import time
from collections import OrderedDict
from typing import Any

import httpx

from app.knowledge import wikipedia
from app.providers.http import pooled
from app.rag.terms import keyword_terms, matches
from app.rag.web import best_passages

logger = logging.getLogger("nexora.rag.wiki")

TTL_SECONDS = 24 * 3600
TIMEOUT = httpx.Timeout(5.0, connect=3.0)
ARTICLES = 4
LICENSE = wikipedia.LICENSE  # shown with every passage, with its link
_CACHE: OrderedDict[str, tuple[float, list[dict[str, Any]]]] = OrderedDict()
_PAUSED_UNTIL = 0.0
_ASKING = {"explain", "describe", "define", "definition", "meaning", "mean", "means", "tell", "give", "write",
           "list", "simply", "simple", "briefly", "brief", "detail", "detailed", "details", "short", "notes",
           "example", "examples", "please", "about", "know", "understand",
           # Tamil and Telugu: means, what, explain, about
           "என்றால்", "என்பது", "என்ன", "விளக்கு", "விளக்குக", "விளக்கவும்", "பற்றி",
           "అంటే", "ఏమిటి", "వివరించండి", "వివరించు", "గురించి"}
_PUNCT = "?!.,;:'\"()[]{}“”‘’"
_SCRIPT_LANG = [(re.compile(r"[஀-௿]"), "ta"), (re.compile(r"[ఀ-౿]"), "te")]


def search_text(question: str) -> str:
    """The question's key words as written, without request words ('explain dijkstra algorithm' → 'dijkstra
    algorithm'; 'ஒளிச்சேர்க்கை என்றால் என்ன?' → 'ஒளிச்சேர்க்கை')."""
    terms = set(keyword_terms(question)) - _ASKING
    tokens = (re.sub(r"['’]s$", "", t.strip(_PUNCT)) for t in question.lower().split())  # Dijkstra's → dijkstra
    words = [w for w in tokens if w in terms]
    return " ".join(dict.fromkeys(words)) or question


def covers(query: str, text: str) -> bool:
    """A passage is used only when it contains at least half of the search's key words (or a form of them): an
    article that shares one common word with the question ('algorithm') only costs answer-model tokens."""
    words = search_text(query).split()
    if not words:
        return False
    found = sum(1 for w in words if any(matches(form, text) for form in keyword_terms(w) or [w]))
    return found * 2 >= len(words)


def searches(question: str, english: str | None = None) -> list[tuple[str, str]]:
    """(language, query) pairs, searched in order. English: the key words and the question as asked (they find
    different articles: 'capital australia' → the territory, the question → Canberra). Tamil/Telugu: key words on
    that Wikipedia, plus the English form on English Wikipedia when known."""
    own = [(lang, search_text(question)) for rx, lang in _SCRIPT_LANG if rx.search(question)]
    if own:
        return own + ([("en", search_text(english))] if english and english.strip() else [])
    return list(dict.fromkeys([("en", search_text(question)), ("en", question)]))


async def _search(client: httpx.AsyncClient, lang: str, query: str) -> list[dict[str, Any]]:
    """One request: the best articles for `query` with their opening sections as plain text."""
    global _PAUSED_UNTIL
    r = await client.get(f"https://{lang}.wikipedia.org/w/api.php", params={
        "action": "query", "generator": "search", "gsrsearch": query[:300], "gsrlimit": ARTICLES,
        "prop": "extracts|info", "exintro": 1, "explaintext": 1, "exlimit": ARTICLES, "inprop": "url",
        "redirects": 1, "format": "json", "formatversion": 2})
    if r.status_code == 429:
        wait = r.headers.get("retry-after", "30")
        _PAUSED_UNTIL = time.monotonic() + (float(wait) if wait.isdigit() else 30.0)
        logger.info("wikipedia asked us to wait %ss", wait)
        return []
    if r.status_code != 200:
        return []
    pages = sorted((r.json().get("query") or {}).get("pages") or [], key=lambda p: p.get("index", 99))
    return [{"title": f"{p['title']} — Wikipedia", "url": p["fullurl"], "text": p["extract"]}
            for p in pages if p.get("fullurl") and len(p.get("extract") or "") >= 120]


async def wiki_sources(question: str, *, english: str | None = None, k: int = 3) -> list[dict[str, Any]]:
    """Wikipedia passages for a question ([] when nothing relevant is found or Wikipedia is unreachable)."""
    key = " ".join(question.lower().split())
    now = time.monotonic()
    if key in _CACHE and now - _CACHE[key][0] < TTL_SECONDS:
        _CACHE.move_to_end(key)
        return [dict(p) for p in _CACHE[key][1]]
    if now < _PAUSED_UNTIL:
        return []
    asks = searches(question, english)
    ranked: list[list[dict[str, Any]]] = []
    try:  # one request at a time: Wikimedia throttles parallel anonymous requests
        async with pooled(headers={"User-Agent": wikipedia.USER_AGENT}, timeout=TIMEOUT) as client:
            for lang, query in asks:
                group = await _search(client, lang, query)
                # Wikipedia's own order is kept (it ranks articles well); from each article the passage that best
                # matches this search's words (an article that shares no word with the question is skipped)
                best = [hit[0] for page in group
                        if (hit := best_passages(query, [page], k=1)) and covers(query, hit[0]["text"])]
                if best:
                    ranked.append(best)
    except Exception as exc:  # noqa: BLE001 — world knowledge is a bonus: the answer goes on without it
        logger.info("wikipedia unavailable: %s", exc)
        return []
    chosen: list[dict[str, Any]] = []
    seen: set[str] = set()
    for row in zip(*ranked, strict=False) if ranked else []:  # best of each search in turn
        for passage in row:
            if passage["text"] not in seen and len(chosen) < k:
                seen.add(passage["text"])
                chosen.append(passage)
    for group in ranked:  # a search with fewer passages leaves room for the others
        for passage in group:
            if passage["text"] not in seen and len(chosen) < k:
                seen.add(passage["text"])
                chosen.append(passage)
    if not chosen:
        return []
    _CACHE[key] = (now, chosen)
    while len(_CACHE) > 300:
        _CACHE.popitem(last=False)
    return [dict(p) for p in chosen]
