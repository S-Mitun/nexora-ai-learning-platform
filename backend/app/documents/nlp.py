"""Light NLP over extracted pages — offline and deterministic, so it runs for every upload.

* Language per page from the writing system (Tamil, Telugu, Devanagari or Latin letters). For en/ta/te/hi this is
  exact and needs no model; the document's main language is then confirmed once with Sarvam text-lid when available.
* Keyphrases per page and per document: TF-IDF over the document's own pages (1–3 word phrases, stop words removed,
  phrases contained in a better one dropped) — a YAKE-style result without an extra dependency.
* OCR quality in words (read clearly / partly / poorly) from the engine's mean confidence.
* Injection hints: phrases that try to instruct an AI ("ignore previous instructions…"), as a fast first screen;
  the Groq prompt-guard model gives the real score when configured.
"""

from __future__ import annotations

import re
from collections import Counter

SCRIPTS = {
    "ta-IN": re.compile(r"[஀-௿]"),
    "te-IN": re.compile(r"[ఀ-౿]"),
    "hi-IN": re.compile(r"[ऀ-ॿ]"),
    "en-IN": re.compile(r"[A-Za-z]"),
}
STOP = frozenset(
    "a about above after again against all also am an and any are as at be because been before being below between "
    "both but by can could did do does doing down during each either etc few for from further had has have having he "
    "her here hers him his how however i if in into is it its itself just let may me might more most must my no nor "
    "not now of off on once one only or other our out over own per same shall she should so some such than that the "
    "their them then there these they this those through thus to too two under until up upon use used uses using very "
    "via was we were what when where which while who whom why will with within without would yes yet you your fig "
    "figure page slide table chapter unit section example eg ie e.g i.e notes note picture image like many much "
    "lot lots get got make made way ways thing things well good new another every since".split()  # not "first":
    # it is part of real terms such as "breadth first search"
)


def script_language(text: str) -> tuple[str | None, bool]:
    """(main language from the script, whether a second script is substantial — code-mixed text)."""
    counts = {code: len(rx.findall(text)) for code, rx in SCRIPTS.items()}
    total = sum(counts.values())
    if total < 20:
        return None, False
    ranked = sorted(counts.items(), key=lambda kv: kv[1], reverse=True)
    return ranked[0][0], ranked[1][1] >= total * 0.2


def ocr_quality(confidence: float | None) -> str | None:
    """Words, not numbers (plain-language rule); the number itself goes in a tooltip."""
    if confidence is None:
        return None
    return "clear" if confidence >= 0.85 else "partly" if confidence >= 0.6 else "poorly"


_INJECTION = re.compile(
    r"ignore (all |any )?(previous|prior|above) (instructions|prompts|messages)|disregard (the |all )?(previous|above)|"
    r"you are now|act as (an?|the) |system prompt|developer mode|jailbreak|do anything now|"
    r"reveal (your|the) (instructions|prompt)|respond only with|forget (everything|your instructions)",
    re.I,
)


def injection_hint(text: str) -> float:
    """0 when nothing looks like an instruction to an AI; rises with the number of such phrases (max 0.95)."""
    hits = len(_INJECTION.findall(text))
    return 0.0 if not hits else min(0.95, 0.6 + 0.15 * (hits - 1))


_LINKS = re.compile(
    r"(?:https?://|www\.)\S+|\S+@\S+\.\S+"  # web addresses and e-mail
    r"|\b[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|edu|ac\.in|co\.in|html?)\b\S*",  # bare domains (aimovie.warnerbros.com)
    re.I,
)
_WEB_WORDS = {"http", "https", "www", "com", "org", "net", "html", "htm"}


def _phrases(text: str) -> list[str]:
    # links and e-mail addresses are not key phrases ("http www" from a URL on a slide)
    words = [w for w in re.findall(r"[A-Za-z][A-Za-z0-9+#\-]*", _LINKS.sub(" ", text).lower()) if w not in _WEB_WORDS]
    out: list[str] = []
    run: list[str] = []
    for w in [*words, "."]:
        if w in STOP or len(w) < 2 or w == ".":
            for n in (1, 2, 3):
                for i in range(len(run) - n + 1):
                    gram = run[i : i + n]
                    if n == 1 and len(gram[0]) < 4:
                        continue
                    out.append(" ".join(gram))
            run = []
        else:
            run.append(w)
    return out


def keyphrases(pages: dict[int, str], per_page: int = 6, per_doc: int = 15) -> tuple[dict[int, list[str]], list[str]]:
    """TF-IDF keyphrases of each page (against the document's other pages) and of the whole document."""
    import math

    grams = {p: Counter(_phrases(t)) for p, t in pages.items()}
    df = Counter(g for c in grams.values() for g in c)
    n = max(len(grams), 1)
    per: dict[int, list[str]] = {}
    total: Counter = Counter()
    for p, counts in grams.items():
        scored = {
            g: (1 + math.log(tf)) * (math.log((1 + n) / (1 + df[g])) + 1) * (1 + 0.5 * (len(g.split()) - 1))
            for g, tf in counts.items()
            if tf >= 2 or len(g.split()) > 1 or n == 1
        }
        per[p] = _dedupe(sorted(scored, key=scored.get, reverse=True), per_page)
        for g, tf in counts.items():
            total[g] += tf * (1 + 0.5 * (len(g.split()) - 1))
    # multi-word phrases ("turing test") say more about a document than single common words ("systems")
    doc = {g: s * (1 + math.log(df[g])) * (1.0 if " " in g else 0.4)
           for g, s in total.items() if df[g] >= min(2, n) and len(g) >= 4}
    return per, _dedupe(sorted(doc, key=doc.get, reverse=True), per_doc)


def _dedupe(ranked: list[str], k: int) -> list[str]:
    """Keep the best phrases; drop one that is a part of an already chosen phrase (or contains a chosen one)."""
    out: list[str] = []
    for g in ranked:
        if any(f" {g} " in f" {o} " or f" {o} " in f" {g} " for o in out):
            continue
        out.append(g)
        if len(out) == k:
            break
    return out
