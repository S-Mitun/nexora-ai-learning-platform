"""Live web sources for the assistant's *Materials + web* mode (14R review).

Groq's free web search (gpt-oss `browser_search`) finds and opens pages; the text the tool really read is cut into
passages and the passages that best match the question are given to the answer model as numbered sources, exactly
like the student's own passages. So a web answer is cited and checked the same way, and every citation opens the page.

* The search instructions ask for official, educational and reference sites first.
* Passages are chosen by the question's words (instant; no model call), at most two per page.
* Results are remembered for a day per question (same question → no new search).
* Web text is untrusted: the assistant screens it for hidden instructions before the model sees it.
"""

from __future__ import annotations

import logging
import math
import re
import time
from collections import OrderedDict
from typing import Any
from urllib.parse import urlparse

from app.providers.base import ProviderError
from app.rag.terms import keyword_terms, matches

logger = logging.getLogger("nexora.rag.web")

INSTRUCTIONS = (
    "You help a student find reliable pages on the web. Search the web once for the student's question, preferring "
    "official, educational and reference sites (government and exam boards, universities, textbooks, documentation, "
    "encyclopedias). Then open the two most relevant results. Reply only with: done"
)
WINDOW_WORDS = 110  # a passage ≈ one paragraph
STEP_WORDS = 80
MAX_PER_PAGE = 2
TTL_SECONDS = 24 * 3600
_CACHE: OrderedDict[str, tuple[float, list[dict[str, Any]]]] = OrderedDict()
_NOISE = re.compile(r"(cookie|subscribe|sign in|log in|advertis|newsletter|all rights reserved|privacy policy)", re.I)
_CODEISH = re.compile(r'[{}\[\]"\\]')


def domain(url: str) -> str:
    host = urlparse(url).netloc.lower()
    return host[4:] if host.startswith("www.") else host


def passages(text: str) -> list[str]:
    """Overlapping windows of the page text (navigation and boiler-plate lines dropped)."""
    lines = [ln.strip() for ln in text.splitlines()]
    kept = [ln for ln in lines  # prose only: no menus, banners or page data (JSON, scripts)
            if len(ln) > 30 and not _NOISE.search(ln) and len(_CODEISH.findall(ln)) < len(ln) / 25]
    words = " ".join(kept).split()
    if not words:
        return []
    out = []
    for start in range(0, max(1, len(words) - STEP_WORDS // 2), STEP_WORDS):
        chunk = words[start:start + WINDOW_WORDS]
        if len(chunk) >= 25:
            out.append(" ".join(chunk))
    return out


def best_passages(question: str, pages: list[dict[str, Any]], k: int = 4) -> list[dict[str, Any]]:
    """The passages that best match the question's words (BM25: rare words count more, long passages are not
    favoured), at most MAX_PER_PAGE per page; passages that share no word with the question are never used."""
    terms = keyword_terms(question)
    if not terms:
        return []
    windows = [(order, page, text) for order, page in enumerate(pages) for text in passages(page.get("text") or "")]
    if not windows:
        return []
    counts = [{t: matches(t, text) for t in terms} for _, _, text in windows]
    n = len(windows)
    idf = {t: math.log(1 + (n - df + 0.5) / (df + 0.5))
           for t in terms for df in [sum(1 for c in counts if c[t])]}
    avg = sum(len(text.split()) for _, _, text in windows) / n
    scored: list[tuple[float, int, dict[str, Any]]] = []
    for (order, page, text), c in zip(windows, counts, strict=True):
        length = len(text.split())
        score = sum(idf[t] * (v * 2.2) / (v + 1.2 * (0.25 + 0.75 * length / avg)) for t, v in c.items() if v)
        if score <= 0:
            continue
        title = " ".join(str(page.get("title") or "").split())[:200] or domain(page["url"])
        scored.append((score, -order, {"title": title, "url": page["url"],
                                       "text": text}))
    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    out: list[dict[str, Any]] = []
    per_page: dict[str, int] = {}
    for _, _, p in scored:
        if per_page.get(p["url"], 0) >= MAX_PER_PAGE:
            continue
        per_page[p["url"]] = per_page.get(p["url"], 0) + 1
        out.append(p)
        if len(out) == k:
            break
    return out


async def web_sources(groq: Any, question: str, *, k: int = 4) -> list[dict[str, Any]]:
    """Web passages for a question ([] when web search is unavailable — the answer goes on without them)."""
    if groq is None or not getattr(groq, "configured", False) or not hasattr(groq, "browse"):
        return []
    key = " ".join(question.lower().split())
    now = time.monotonic()
    if key in _CACHE and now - _CACHE[key][0] < TTL_SECONDS:
        _CACHE.move_to_end(key)
        return [dict(p) for p in _CACHE[key][1]]
    found: dict[str, Any] = {}
    # only the tools model: the pages it reads cost thousands of tokens, and on the free tier the answer model's
    # per-minute allowance must stay free for writing the answer (Wikipedia covers the question meanwhile)
    try:
        found = await groq.browse(question, instructions=INSTRUCTIONS, model=getattr(groq, "tools_model", None))
    except ProviderError as exc:
        logger.info("web search unavailable: %s", exc)
    if not found:
        return []
    chosen = best_passages(question, found.get("pages") or [], k=k)
    if not chosen:  # nothing usable is not remembered: the next ask searches again
        return []
    _CACHE[key] = (now, chosen)
    while len(_CACHE) > 300:
        _CACHE.popitem(last=False)
    return [dict(p) for p in chosen]
