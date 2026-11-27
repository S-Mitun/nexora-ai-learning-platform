"""Parent/child passages (11R).

A material version is cut into **parent** passages (~1200 tokens: the context an answer reads) and each parent into
**child** passages (~300 tokens: what search matches). Cuts follow the document: a new section (heading path) starts a
new passage when the current one is already reasonably full, and pages are never split mid-sentence. Every passage
keeps its first and last page, so answers can cite "slides 11–14".

Token counts are estimates (no tokenizer download needed): English ≈ 1.3 tokens per word; Indian scripts ≈ one token per
three characters. They only steer passage sizes.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field

CHILD_TOKENS = 300
PARENT_TOKENS = 1200
MAX_PIECE_TOKENS = 380  # longer blocks are split into sentences first
MAX_CHUNK_CHARS = 11000

_INDIC = re.compile(r"[ऀ-෿]")
_DENSE = re.compile(r"[฀-๿぀-ヿ㐀-鿿가-힯]")  # Thai, kana, CJK, Hangul
_SENTENCE = re.compile(r"(?<=[.!?।॥])\s+|\n+")


def estimate_tokens(text: str) -> int:
    """English ≈ 1.3 tokens a word; Indian scripts ≈ one token per three characters; Chinese/Japanese/Korean/Thai ≈ one
    per character; and never less than one token per four characters, so text without spaces (OCR runs, URLs,
    formulas) is still measured — otherwise it would never be split and passages would be cut off."""
    indic = len(_INDIC.findall(text))
    dense = len(_DENSE.findall(text))
    latin_words = sum(1 for w in text.split() if not _INDIC.search(w) and not _DENSE.search(w))
    return max(1, round(latin_words * 1.3 + indic / 3 + dense), len(text) // 4)


def sha(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()  # noqa: S324 — a fingerprint for reuse, not security


@dataclass
class Piece:
    page: int
    section: tuple[str, ...]
    text: str
    tokens: int


@dataclass
class Chunk:
    kind: str  # parent | child
    seq: int
    page_from: int
    page_to: int
    section_path: list[str]
    text: str
    tokens: int
    children: list[Chunk] = field(default_factory=list)

    @property
    def text_sha(self) -> str:
        """Fingerprint of what is embedded (section titles + text): a vector is reused only for exactly that."""
        return sha(self.embed_text())

    def embed_text(self) -> str:
        """What is embedded: the passage with the last two section titles in front (helps short slides match)."""
        head = " › ".join(self.section_path[-2:])
        return f"{head}\n{self.text}" if head and not self.text.startswith(head) else self.text


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in _SENTENCE.split(text) if s.strip()]


def pieces(units: list[tuple[int, list[str], str]]) -> list[Piece]:
    """(page, section path, text) blocks in reading order → pieces no longer than MAX_PIECE_TOKENS."""
    out: list[Piece] = []
    for page, section, text in units:
        text = text.strip()
        if not text:
            continue
        sec = tuple(section[:6])
        if estimate_tokens(text) <= MAX_PIECE_TOKENS and len(text) <= MAX_CHUNK_CHARS:
            out.append(Piece(page, sec, text, estimate_tokens(text)))
            continue
        buf: list[str] = []
        size = 0
        for sentence in _sentences(text):
            t = estimate_tokens(sentence)
            if buf and size + t > CHILD_TOKENS:
                out.append(Piece(page, sec, " ".join(buf), size))
                buf, size = [], 0
            if t > MAX_PIECE_TOKENS or len(sentence) > MAX_CHUNK_CHARS:  # enormous "sentence": cut by characters
                step = max(200, len(sentence) * CHILD_TOKENS // t)
                for i in range(0, len(sentence), step):
                    part = sentence[i : i + step]
                    out.append(Piece(page, sec, part, estimate_tokens(part)))
                continue
            buf.append(sentence)
            size += t
        if buf:
            out.append(Piece(page, sec, " ".join(buf), size))
    return out


def _group(items: list[Piece], target: int) -> list[list[Piece]]:
    groups: list[list[Piece]] = []
    cur: list[Piece] = []
    size = 0
    chars = 0
    for p in items:
        new_section = bool(cur) and p.section[:2] != cur[-1].section[:2]
        too_long = chars + len(p.text) + 1 > MAX_CHUNK_CHARS  # never cut a passage's text short
        if cur and (size + p.tokens > target or too_long or (new_section and size >= target // 2)):
            groups.append(cur)
            cur, size, chars = [], 0, 0
        cur.append(p)
        size += p.tokens
        chars += len(p.text) + 1
    if cur:
        groups.append(cur)
    return groups


def _join(group: list[Piece]) -> str:
    return "\n".join(p.text for p in group)[:MAX_CHUNK_CHARS]


def build(units: list[tuple[int, list[str], str]], *, child_tokens: int = CHILD_TOKENS,
          parent_tokens: int = PARENT_TOKENS) -> list[Chunk]:
    """Parents (with their children) for one material version, in reading order."""
    parents: list[Chunk] = []
    child_seq = 0
    for p_seq, group in enumerate(_group(pieces(units), parent_tokens), start=1):
        parent = Chunk("parent", p_seq, min(p.page for p in group), max(p.page for p in group),
                       list(group[0].section), _join(group), sum(p.tokens for p in group))
        for sub in _group(group, child_tokens):
            child_seq += 1
            parent.children.append(Chunk("child", child_seq, min(p.page for p in sub), max(p.page for p in sub),
                                         list(sub[0].section), _join(sub), sum(p.tokens for p in sub)))
        parents.append(parent)
    return parents


def split_plain(text: str, child_tokens: int = CHILD_TOKENS) -> list[tuple[int, int, str]]:
    """Child-sized passages of one plain text, with their character spans (used by the embedding evaluation)."""
    spans: list[tuple[int, int, str]] = []
    start, size, end = 0, 0, 0
    for m in re.finditer(r"[^.!?।\n]+[.!?।]?\s*|\n+", text):
        t = estimate_tokens(m.group())
        if size and size + t > child_tokens:
            spans.append((start, end, text[start:end].strip()))
            start, size = m.start(), 0
        size += t
        end = m.end()
    if text[start:].strip():
        spans.append((start, len(text), text[start:].strip()))
    return [s for s in spans if s[2]]
