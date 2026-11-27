"""Keywords of a question, for the keyword half of search.

The database matches any of the words (pgroonga `&@|`). Words are passed as data, never as query syntax, so a question
can contain brackets, quotes or minus signs safely. English words are matched as whole words; Indian scripts are matched
inside words — Tamil and Telugu join endings to words ("சோழர்களின்" = of the Cholas), so a question word is also tried
without its ending.
"""

from __future__ import annotations

import re
import unicodedata

MAX_TERMS = 16

_WORD = re.compile(r"[\wऀ-෿]+", re.UNICODE)
_INDIC = re.compile(r"[ऀ-෿]")
# Question and filler words that would match almost every passage.
_STOP = set("""
a an the and or but if then else of to in on at by for with from into onto over under about as is are was were be been
being am do does did done have has had having can could will would shall should may might must not no nor so than too
very this that these those there here what which who whom whose when where why how whats it its it's i me my we our you
your he him his she her they them their explain describe define tell give list name write mention state show find
discuss briefly short note notes meaning mean means example examples difference between also any some all each other
such only own same just more most much many few one two three please using use used get got make made like
""".split())
_STOP |= {
    # Tamil: what, which, how, why, who, where, when, how many, is, and, in, the following
    "என்ன", "எது", "எவை", "எப்படி", "ஏன்", "யார்", "எங்கே", "எப்போது", "எத்தனை", "என்பது", "என்று", "மற்றும்",
    "ஒரு", "இந்த", "அந்த", "உள்ள", "பற்றி", "விளக்குக", "கூறுக",
    # Telugu: what, which, how, why, who, where, when, how many, is, and, this, that, about
    "ఏమిటి", "ఏది", "ఏవి", "ఎలా", "ఎందుకు", "ఎవరు", "ఎక్కడ", "ఎప్పుడు", "ఎన్ని", "అంటే", "మరియు", "ఒక", "ఈ",
    "ఆ", "గురించి", "వివరించండి",
}

STOPWORDS = frozenset(_STOP)  # shared with the 13R citation check


def _stem(word: str) -> str | None:
    """A shorter form that also matches inflected words; None when the word is already short."""
    if _INDIC.search(word):
        chars = len(word)
        return word[: max(3, round(chars * 0.7))] if chars >= 6 else None
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 4 and word.endswith("es") and word[-3] in "sxz":
        return word[:-2]
    if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return None


def keyword_terms(question: str) -> list[str]:
    """Distinct content words (lower-case, normalised), most specific first, at most MAX_TERMS."""
    text = unicodedata.normalize("NFKC", question).lower()
    out: list[str] = []
    for word in _WORD.findall(text):
        word = word.strip("_")
        if not word or word in _STOP or (len(word) < 2 and not word.isdigit()):
            continue
        for form in (word, _stem(word)):
            if form and form not in out and form not in _STOP:
                out.append(form)
    return out[:MAX_TERMS]


def matches(term: str, text: str) -> int:
    """How often `term` occurs the way the database matches it (whole English words; inside Indian-script words)."""
    hay = unicodedata.normalize("NFKC", text).lower()
    if _INDIC.search(term):
        return hay.count(term)
    return len(re.findall(rf"(?<![\w]){re.escape(term)}(?![\w])", hay))
