"""One question → one answer (13R, rebuilt for speed in the 14R review). Each step reports progress as an event.

Everything that does not depend on an earlier step runs at the same time:

* **Safety check** (study policy, gpt-oss-safeguard) runs *alongside* the search — the search only reads the
  student's own passages. Nothing reaches the answer model before the verdict; unsafe → polite refusal.
* **Follow-ups** ("and its disadvantages?") are rewritten into a stand-alone question only when the message looks
  like a follow-up (short, or refers back) — a full question is searched as it is, saving an AI call.
* **Search** — 12R retrieval within the chat's focus (files → topic → subject → library, active workspace only).
  *Syllabus* mode (Section 1) never searches the files: it searches the official books and open references, Wikipedia
  (free, ≈ 1 s) and the web (Groq browser search) at the same time; the answer waits for each only up to its time
  budget, then goes on. It answers every normal question: from those sources first, else from general knowledge.
* **Evidence** — in *From my materials* mode, no evidence means no AI call at all: an honest "not found".
* **Sources** — passages numbered S1, S2 …, screened for hidden instructions (prompt-guard, cached), given as data.
* **Answer** — streamed from Groq (gpt-oss-120b → faster model when rate-limited). Tamil/Telugu: each finished
  paragraph is translated (Sarvam) and shown while the next one is written; citations stay with their paragraph.
* **Citations checked** — invented ids removed; a materials-only answer without a real citation is not shown as one.
* **Related questions** — three likely next questions, written while the answer is checked.
* **Stop** keeps what was already written (saved as a stopped answer). **Regenerate / edit** replaces the last turn.
* **Timings** of every step are logged and returned with the answer (speed is measured, not guessed).
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import re
import time
from collections import OrderedDict
from collections.abc import AsyncIterator
from typing import Any

from app.assistant import citations, modes, prompts, reuse
from app.assistant import repo as chat_repo
from app.core.untrusted import instruction_score, window
from app.documents.chunking import sha
from app.providers.base import ChatMessage, ProviderError
from app.rag import pack, retrieve, web, wiki
from app.repositories import events
from app.repositories import knowledge as knowledge_repo
from app.services.ai_budget import DAILY

logger = logging.getLogger("nexora.assistant")

DAILY_QUESTIONS = DAILY["assistant"]
HISTORY_MESSAGES = 8  # the last four exchanges travel with a follow-up
ENGLISH_WAIT = 2.5  # seconds the search waits for a Tamil/Telugu question in English
TRANSLATE_PARALLEL = 3  # Tamil/Telugu paragraphs translated at once while the answer is still being written
RELATED_TIMEOUT = 6.0
WORLD_BUDGET = 4.0  # seconds (from the start of the search) the answer waits for Wikipedia
WEB_BUDGET = 5.0  # … and for the live web search; a slower search finishes in the background and is cached
REWRITE_BUDGET = 1.5
_FOLLOW_UP = re.compile(
    r"^(and|but|so|also|then|why|how about|what about|what if|more|explain (it|this|that|more)|give (an )?example)\b|"
    r"\b(it|its|this|that|these|those|they|them|their|he|she|above|previous|same|again|the first|the second|"
    r"the last|one more|another)\b", re.IGNORECASE)
GUARD_FLAG = 0.9  # same threshold as 09R page screening
LANG_CODE = {"en": "en-IN", "ta": "ta-IN", "te": "te-IN"}
_GUARD_CACHE: OrderedDict[str, float] = OrderedDict()
_SCRIPTS = [  # Unicode block → Sarvam language code (Sarvam needs the source language; it has no "auto")
    (re.compile(r"[஀-௿]"), "ta-IN"), (re.compile(r"[ఀ-౿]"), "te-IN"),
    (re.compile(r"[ಀ-೿]"), "kn-IN"), (re.compile(r"[ഀ-ൿ]"), "ml-IN"),
    (re.compile(r"[ऀ-ॿ]"), "hi-IN"), (re.compile(r"[ঀ-৿]"), "bn-IN"),
    (re.compile(r"[઀-૿]"), "gu-IN"), (re.compile(r"[਀-੿]"), "pa-IN"),
    (re.compile(r"[଀-୿]"), "od-IN"),
]


def script_language(text: str) -> str | None:
    """The Indian language a question is written in, from its script (most characters wins); None for English."""
    counts = [(len(rx.findall(text)), code) for rx, code in _SCRIPTS]
    n, code = max(counts)
    return code if n else None

TEXT = {
    "none": {
        "en": "I couldn't find this in your materials. Try other words or another file, or tap "
              "**Answer from world knowledge**.",
        "ta": "இது உங்கள் பொருட்களில் கிடைக்கவில்லை. வேறு சொற்கள் அல்லது வேறு கோப்பை முயலுங்கள், அல்லது "
              "**உலக அறிவிலிருந்து பதில்** என்பதைத் தட்டுங்கள்.",
        "te": "ఇది మీ సామగ్రిలో దొరకలేదు. వేరే పదాలు లేదా వేరే ఫైల్ ప్రయత్నించండి, లేదా "
              "**ప్రపంచ జ్ఞానంతో సమాధానం** నొక్కండి.",
    },
    "no_materials": {
        "en": "**{subject}** has no materials yet. Upload notes, slides or a textbook in **Materials**, or tap "
              "**Answer from world knowledge**.",
        "ta": "**{subject}** க்கு இன்னும் பொருட்கள் இல்லை. **பொருட்கள்** இல் குறிப்புகள், ஸ்லைடுகள் அல்லது பாடநூலைப் "
              "பதிவேற்றுங்கள், அல்லது **உலக அறிவிலிருந்து பதில்** என்பதைத் தட்டுங்கள்.",
        "te": "**{subject}** కోసం ఇంకా సామగ్రి లేదు. **సామగ్రి** లో నోట్స్, స్లైడ్‌లు లేదా పాఠ్యపుస్తకం అప్‌లోడ్ "
              "చేయండి, లేదా **ప్రపంచ జ్ఞానంతో సమాధానం** నొక్కండి.",
    },
    "no_answer": {  # Section 1: the model gave no answer to a normal question (it is told never to do this)
        "en": "I could not answer this one. Please ask it again in other words.",
        "ta": "இதற்கு என்னால் பதில் தர முடியவில்லை. வேறு சொற்களில் மீண்டும் கேளுங்கள்.",
        "te": "దీనికి నేను జవాబు ఇవ్వలేకపోయాను. వేరే పదాలతో మళ్లీ అడగండి.",
    },
    "blocked": {
        "en": "I can't help with that one. Ask me anything about your subjects or the world.",
        "ta": "இதற்கு என்னால் உதவ முடியாது. உங்கள் பாடங்கள் அல்லது உலகம் பற்றி எதையும் என்னிடம் கேளுங்கள்.",
        "te": "దీనికి నేను సహాయం చేయలేను. మీ సబ్జెక్టులు లేదా ప్రపంచం గురించి ఏదైనా నన్ను అడగండి.",
    },
    "error": {
        "en": "The assistant is busy right now. Please ask again in a minute.",
        "ta": "உதவியாளர் இப்போது பரபரப்பாக உள்ளது. ஒரு நிமிடம் கழித்து மீண்டும் கேளுங்கள்.",
        "te": "సహాయకుడు ఇప్పుడు బిజీగా ఉన్నాడు. ఒక నిమిషం తర్వాత మళ్లీ అడగండి.",
    },
}


def _say(key: str, lang: str) -> str:
    return TEXT[key].get(lang) or TEXT[key]["en"]


async def _empty_subject(db: Any, session: dict[str, Any], question: str) -> str | None:
    """The subject this question is about when the student has no materials for it (None otherwise): the chat's
    focus subject, else a subject named in the question. Then "not found" can say why — found 2026-12-06: a starter
    question about Probability and Statistics, a subject with nothing uploaded, only got "couldn't find this"."""
    if session.get("material_ids") or session.get("topic_id"):
        return None  # chosen files or a topic: the plain "not found" is right
    subjects = await db.select("subjects", {"select": "id,name", "context_id": f"eq.{session.get('context_id')}",
                                            "archived_at": "is.null"}) if session.get("context_id") else []
    asked = " ".join(question.lower().split())
    target = next((s for s in subjects if s["id"] == session.get("subject_id")), None) or max(
        (s for s in subjects if s.get("name") and s["name"].lower() in asked), key=lambda s: len(s["name"]),
        default=None)
    if target is None or await knowledge_repo.subject_materials(db, target["id"]):
        return None
    return target["name"]


async def _not_found(db: Any, session: dict[str, Any], question: str, lang: str) -> str:
    """Only the notes mode says "not found": the syllabus mode always answers."""
    subject = await _empty_subject(db, session, question)
    return _say("no_materials", lang).format(subject=subject) if subject else _say("none", lang)


def asked_with(session: dict[str, Any], found: dict[str, Any] | None) -> dict[str, Any]:
    """What this answer was asked with — shown next to it, so the student always sees what was searched, in which
    mode and language (the chat's settings may change later)."""
    return {
        "mode": modes.canonical(session.get("mode")), "level": session.get("level") or "detailed",
        "language": session.get("language") or "en", "subject_id": session.get("subject_id"),
        "topic_id": session.get("topic_id"), "material_ids": list(session.get("material_ids") or []),
        "scope": (found or {}).get("scope"), "tried": (found or {}).get("tried") or [],
        "widened": bool((found or {}).get("widened")),
    }


def title_from(question: str) -> str:
    q = " ".join(question.split())
    return q if len(q) <= 60 else q[:57].rstrip() + "…"


def _plain(text: str) -> str:
    """An earlier answer as conversation context: its old citation ids mean nothing to the new sources."""
    return re.sub(r"\[\s*S\d{1,2}\s*\]", "", text)[:1500]


def conversation(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Earlier turns that travel with a follow-up: refused questions (and their refusal) and failed turns are left
    out, so an unsafe question never reaches the answer model through the history."""
    out: list[dict[str, Any]] = []
    for i, m in enumerate(rows):
        nxt = rows[i + 1] if i + 1 < len(rows) else None
        if m["role"] == "assistant" and m.get("grounding") in ("blocked", "error"):
            continue
        if m["role"] == "user" and nxt and nxt["role"] == "assistant" and nxt.get("grounding") in ("blocked", "error"):
            continue
        out.append(m)
    return out


def with_previous(history: list[dict[str, Any]], question: str) -> str:
    """A follow-up searched together with the student's previous question (no AI call): "what abilities does it
    need?" after "What is the Turing test?" finds the Turing test pages. The answer model still sees the whole
    conversation, so it understands what "it" means."""
    previous = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
    return f"{previous[:300]} — {question}" if previous else question


async def condense(llm: Any, history: list[dict[str, Any]], question: str) -> str:
    """The follow-up as one stand-alone question (fast model). It must not hold the answer up: past REWRITE_BUDGET
    seconds (free-tier queues vary from 0.5 to 5 s) the previous question + the follow-up are searched instead."""
    if not history:
        return question
    convo = "\n".join(f"{m['role'].upper()}: {_plain(m['content'])[:600]}" for m in history[-HISTORY_MESSAGES:])
    try:
        result = await asyncio.wait_for(
            llm.complete([ChatMessage("system", prompts.CONDENSE),
                          ChatMessage("user", f"CONVERSATION:\n{convo}\n\nLAST MESSAGE: {question}")],
                         json_mode=True, fast=True, max_tokens=400, temperature=0.0), REWRITE_BUDGET)
        rewritten = str(json.loads(result.text).get("question") or "").strip()
    except (ProviderError, ValueError, AttributeError, TimeoutError) as exc:
        logger.info("follow-up rewrite skipped (%s): searching with the previous question", type(exc).__name__)
        return with_previous(history, question)
    return rewritten[:500] if 2 <= len(rewritten) else with_previous(history, question)


async def check_question(groq: Any, question: str) -> Any:
    """The study-policy check. Groq's free tier allows the dedicated safety model only 3 requests a minute, so when it
    is busy the same written policy is checked by gpt-oss-20b (its own, higher limit). Both busy → not checked
    (logged); the answer model still only explains course material."""
    for model in (None, getattr(groq, "tools_model", None)):
        try:
            return await (groq.moderate(question) if model is None else groq.moderate(question, model=model))
        except ProviderError as exc:
            logger.info("question check with %s unavailable: %s", model or "safety model", exc)
            if not exc.retryable:
                break
    return None


async def answer_stream(llm: Any, messages: list[ChatMessage]) -> AsyncIterator[str]:
    """The main model; if it is rate-limited before writing anything, the faster model (its own Groq limit)."""
    emitted = False
    try:
        async for piece in llm.stream(messages, temperature=0.2, max_tokens=3000):
            emitted = True
            yield piece
        return
    except ProviderError as exc:
        if emitted or not exc.retryable:
            raise
        logger.info("main model busy (%s); using the faster model", exc)
    async for piece in llm.stream(messages, temperature=0.2, max_tokens=3000, fast=True):
        yield piece


async def screen(groq: Any, sources: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Drop sources that look like instructions to an AI (defence in depth: 09R already screens pages)."""
    guarded = groq is not None and getattr(groq, "configured", False)

    async def score(s: dict[str, Any]) -> float:
        phrases = instruction_score(s["text"])  # works without any AI service, also in Tamil and Telugu
        if phrases >= GUARD_FLAG or not guarded:
            return phrases
        part = window(s["text"])  # the safety model reads about 2000 characters: the most suspicious ones
        key = sha(part)
        if key in _GUARD_CACHE:
            _GUARD_CACHE.move_to_end(key)
            return _GUARD_CACHE[key]
        try:
            value = await groq.injection_score(part)
        except ProviderError as exc:  # unavailable: the phrase check and the 09R screening stay
            logger.info("passage screening skipped: %s", exc)
            return phrases
        _GUARD_CACHE[key] = value
        while len(_GUARD_CACHE) > 4000:
            _GUARD_CACHE.popitem(last=False)
        return value

    scores = await asyncio.gather(*(score(s) for s in sources))
    kept = [s for s, v in zip(sources, scores, strict=True) if v < GUARD_FLAG]
    for i, s in enumerate(kept, start=1):  # renumber so ids stay S1..Sn without gaps
        s["ref"] = f"S{i}"
    return kept


async def translate(sarvam: Any, text: str, lang: str) -> str:
    if lang == "en" or not text.strip():
        return text
    parts = citations.split_for_translation(text)
    out: list[tuple[str, list[str]]] = []
    for body, refs in parts:
        if body.strip():
            body = await sarvam.translate_long(body, source="en-IN", target=LANG_CODE[lang])
        out.append((body, refs))
    return citations.join_translated(out)


async def _focus(db: Any, session: dict[str, Any]) -> str | None:
    async def topic() -> str | None:
        if not session.get("topic_id"):
            return None
        t = await db.select_one("syllabus_topics", {"select": "title", "id": f"eq.{session['topic_id']}"})
        return f"the topic “{t['title']}”" if t else None

    async def subject() -> str | None:
        if not session.get("subject_id"):
            return None
        s = await db.select_one("subjects", {"select": "name", "id": f"eq.{session['subject_id']}"})
        return f"the subject “{s['name']}”" if s else None

    bits = [b for b in await asyncio.gather(topic(), subject()) if b]
    return " in ".join(bits) or None


def is_follow_up(question: str) -> bool:
    """Does this message need the conversation to be understood? Short messages and ones that refer back do;
    a full stand-alone question is searched as it is (no rewrite call)."""
    words = question.split()
    if len(words) <= 6:
        return True
    if script_language(question):  # Tamil/Telugu: refer-back words vary too much to list — use length only
        return len(words) <= 10
    return bool(_FOLLOW_UP.search(question))


def public_source(s: dict[str, Any], hit: dict[str, Any] | None, cited: bool) -> dict[str, Any]:
    if s.get("kind") in ("open", "web"):
        return {"ref": s["ref"], "kind": s["kind"], "material_id": None, "title": s.get("title"), "url": s.get("url"),
                "license": s.get("license"), "source": s.get("source"), "page_from": None, "page_to": None,
                "snippet": " ".join(s["text"].split())[:280], "cited": cited}
    return {"ref": s["ref"], "material_id": s["material_id"], "title": s.get("title"),
            "kind": (hit or {}).get("kind"), "page_from": s["page_from"], "page_to": s["page_to"],
            "snippet": " ".join(s["text"].split())[:280], "cited": cited}


class Clock:
    """Milliseconds from the question to each step (logged and returned with the answer)."""

    def __init__(self) -> None:
        self.start = time.perf_counter()
        self.marks: dict[str, int] = {}

    def mark(self, step: str) -> None:
        self.marks.setdefault(step, round((time.perf_counter() - self.start) * 1000))


async def related_questions(llm: Any, question: str, answer: str, lang: str) -> list[str]:
    """Three likely next questions (fast model) from the question and what was found; [] when unavailable."""
    language = {"ta": "Tamil", "te": "Telugu"}.get(lang, "English")
    try:
        result = await asyncio.wait_for(llm.complete(
            [ChatMessage("system", prompts.RELATED.format(language=language)),
             ChatMessage("user", f"QUESTION: {question[:500]}\n\nWHAT WAS FOUND:\n{_plain(answer)[:1500]}")],
            json_mode=True, fast=True, max_tokens=300, temperature=0.3), RELATED_TIMEOUT)
        items = json.loads(result.text).get("questions") or []
    except (ProviderError, ValueError, AttributeError, TimeoutError) as exc:
        logger.info("related questions skipped: %s", exc)
        return []
    out = []
    for q in items:
        q = " ".join(str(q).split())[:160]
        if 3 <= len(q) and q.lower() != question.lower() and q not in out:
            out.append(q)
    return out[:3]


class Translator:
    """Tamil/Telugu while the answer is written: each finished paragraph is translated at once (a few in parallel);
    translations are remembered by their English text, so the final checked answer reuses them."""

    def __init__(self, sarvam: Any, lang: str) -> None:
        self.sarvam, self.target = sarvam, LANG_CODE[lang]
        self.memo: dict[str, asyncio.Task[str]] = {}
        self.limit = asyncio.Semaphore(TRANSLATE_PARALLEL)

    def start(self, body: str) -> asyncio.Task[str]:
        if body not in self.memo:
            self.memo[body] = asyncio.create_task(self._one(body))
        return self.memo[body]

    async def _one(self, body: str) -> str:
        if not body.strip():
            return body
        async with self.limit:
            return await self.sarvam.translate_long(body, source="en-IN", target=self.target)

    async def whole(self, text: str) -> str:
        parts = citations.split_for_translation(text)
        bodies = await asyncio.gather(*(self.start(body) for body, _ in parts))
        return citations.join_translated([(b, refs) for b, (_, refs) in zip(bodies, parts, strict=True)])

    def cancel(self) -> None:
        for task in self.memo.values():
            task.cancel()


def _result(task: asyncio.Task[list[dict[str, Any]]]) -> list[dict[str, Any]]:
    """A finished world-knowledge search's passages; [] if it is still running, was cancelled or failed."""
    if not task.done() or task.cancelled():
        return []
    if task.exception() is not None:
        logger.info("world knowledge search failed: %s", task.exception())
        return []
    return task.result()


async def _english(sarvam: Any, text: str, script: str) -> str:
    """The question in English (for searching English materials and English Wikipedia); "" when unavailable."""
    try:
        return await sarvam.translate(text, source=script, target="en-IN")
    except ProviderError as exc:
        logger.info("question translation skipped: %s", exc)
        return ""


async def _in_time(task: asyncio.Task[str], seconds: float) -> str:
    """The translation if it is ready within `seconds`, else "" (the task goes on; it is asked again if needed)."""
    try:
        return await asyncio.wait_for(asyncio.shield(task), seconds)
    except TimeoutError:
        return ""


async def _wiki(question: str, english_task: asyncio.Task[str] | None) -> list[dict[str, Any]]:
    english = None
    if english_task is not None:
        with contextlib.suppress(asyncio.TimeoutError):
            english = await asyncio.wait_for(asyncio.shield(english_task), 2.0)
    return await wiki.wiki_sources(question, english=english)


async def _drop_last_turn(db: Any, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Regenerate / edit: the last question and its answer are replaced by the new turn."""
    last_user = max((i for i, m in enumerate(rows) if m["role"] == "user"), default=None)
    if last_user is None:
        return rows
    gone = rows[last_user:]
    await asyncio.gather(*(db.delete("chat_messages", {"id": f"eq.{m['id']}"}) for m in gone))
    return rows[:last_user]


async def _screened(groq: Any, sources: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Screen a group of sources without renumbering (numbers are given once every group is in)."""
    if not sources:
        return []
    kept = await screen(groq, [dict(s) for s in sources])
    return kept


async def ask(db: Any, session: dict[str, Any], question: str, *, llm: Any, groq: Any,
              sarvam: Any, replace: bool = False) -> AsyncIterator[dict[str, Any]]:
    """Events: status · sources · delta · related · done · error (each a dict with `event` and `data`)."""
    clock = Clock()
    lang = session.get("language") or "en"
    mode = modes.canonical(session.get("mode"))  # notes (Section 2) or syllabus (Section 1)
    level = session.get("level") or "detailed"
    sid = session["id"]
    question = " ".join(question.split())
    checking = groq is not None and getattr(groq, "configured", False)

    yield {"event": "status", "data": {"step": "checking"}}
    safety = asyncio.create_task(check_question(groq, question)) if checking else None
    pending: list[asyncio.Task[Any]] = [t for t in [safety] if t is not None]
    try:
        rows = await chat_repo.messages(db, sid)
        if replace:
            rows = await _drop_last_turn(db, rows)
        history = conversation(rows)
        user_saved = asyncio.create_task(chat_repo.add_message(db, {"session_id": sid, "role": "user",
                                                                    "content": question}))
        focus_task = asyncio.create_task(_focus(db, session))
        pending += [user_saved, focus_task]

        follow_up = bool(history) and is_follow_up(question)
        if follow_up:
            yield {"event": "status", "data": {"step": "understanding"}}
        standalone = await condense(llm, history, question) if follow_up else question
        clock.mark("understood")
        yield {"event": "status", "data": {"step": "searching"}}
        script = script_language(standalone)
        english_task = (asyncio.create_task(_english(sarvam, standalone, script))
                        if script and getattr(sarvam, "configured", False) else None)
        web_task = world_task = None
        search_started = time.monotonic()
        if mode == modes.SYLLABUS:  # world knowledge is searched; the student's files never are
            web_task = asyncio.create_task(web.web_sources(groq, standalone, k=3))
            world_task = asyncio.create_task(_wiki(standalone, english_task))
            pending += [web_task, world_task]
        if english_task is not None:
            pending.append(english_task)
        focus_args = {"k": 8, "topic_id": session.get("topic_id"), "subject_id": session.get("subject_id"),
                      "material_ids": session.get("material_ids") or None, "scope": "auto",
                      "context_id": session.get("context_id")}  # a chat always searches its own workspace
        # A Tamil/Telugu question is searched as asked and in English at once (the files may be in either language)
        english = await _in_time(english_task, ENGLISH_WAIT) if english_task is not None else ""
        if mode == modes.SYLLABUS:  # Section 1: official and open sources only, never the files
            found = await retrieve.open_query(db, standalone, english=english)
        else:
            found = await retrieve.retrieve(db, standalone, english=english, **focus_args)
        if found.get("via_english"):
            standalone = english
        if mode == modes.NOTES and found["evidence"] == "none" and english_task is not None and not english:
            # the translation came too late for the first search: search once more with the question in English
            english = await english_task
            if english.strip():
                again = await retrieve.retrieve(db, english, **focus_args)
                if again["evidence"] != "none":
                    found, standalone = again, english
        clock.mark("searched")

        verdict = await safety if safety is not None else None
        clock.mark("checked")
        await user_saved
        if verdict is not None and verdict.violation:
            saved = await chat_repo.add_message(db, {"session_id": sid, "role": "assistant", "grounding": "blocked",
                                                     "asked_with": asked_with(session, None),
                                                     "content": _say("blocked", lang)})
            await _touch(db, session, question)
            yield {"event": "done", "data": {"message": saved, "timings": clock.marks}}
            return

        base = {"session_id": sid, "role": "assistant", "evidence": found["evidence"], "scope": found["scope"],
                "question": standalone[:1000], "asked_with": asked_with(session, found)}
        if mode == modes.NOTES and found["evidence"] == "none":
            saved = await chat_repo.add_message(db, {**base, "grounding": "none",
                                                     "content": await _not_found(db, session, question, lang)})
            await _touch(db, session, question)
            yield {"event": "done", "data": {"message": saved, "timings": clock.marks}}
            return

        hits = found["results"] if found["evidence"] != "none" else []
        mine = await pack.pack(db, hits) if hits else []
        # the same question over the same pages, level, language and mode: the checked answer already exists (U5)
        answer_key = None if follow_up else reuse.key(question, mine, session, level)
        earlier = None if replace else await reuse.find(db, answer_key, mode)
        if earlier is not None:
            for t in pending:
                t.cancel()
            sources = earlier.get("sources") or []
            yield {"event": "sources", "data": {"sources": sources, "evidence": found["evidence"],
                                                "scope": found["scope"], "widened": found["widened"]}}
            yield {"event": "delta", "data": {"text": earlier["content"]}}
            saved = await chat_repo.add_message(db, {
                **base, "grounding": earlier["grounding"], "content": earlier["content"], "sources": sources,
                "related": earlier.get("related") or [],
                "asked_with": {**base["asked_with"], "reused_at": earlier["created_at"]}})
            await _touch(db, session, question)
            clock.mark("reused")
            yield {"event": "done", "data": {"message": saved, "timings": clock.marks}}
            return
        mine = pack.shorten(mine, hits, level)
        mine_screened = asyncio.create_task(_screened(groq, mine))
        pending.append(mine_screened)
        by_chunk = {h["chunk_id"]: h for h in hits}

        def numbered(group: list[dict[str, Any]]) -> list[dict[str, Any]]:
            for i, s in enumerate(group, start=1):  # one numbering for every kind of source, no gaps
                s["ref"] = f"S{i}"
            return group

        found_web: list[dict[str, Any]] = []
        world_screened: asyncio.Task[list[dict[str, Any]]] | None = None
        opens_screened: asyncio.Task[list[dict[str, Any]]] | None = None
        if mode == modes.SYLLABUS:  # open references and web pages: cited as such, never as your materials
            try:
                opens = await retrieve.open_passages(db, found)
            except Exception as exc:  # noqa: BLE001 — the answer can still use the materials and general knowledge
                logger.info("open passages skipped: %s", exc)
                opens = []
            opens_screened = asyncio.create_task(_screened(groq, [
                {"kind": "open", "material_id": None, "title": o["title"], "url": o["url"], "license": o["license"],
                 "source": o["source"], "page_from": None, "page_to": None, "text": o["text"][:1600],
                 "chunk_ids": [o["chunk_id"]]} for o in opens]))
            pending.append(opens_screened)
            known = {o["url"] for o in opens if o.get("url")}
            if world_task is not None:  # Wikipedia: ≈ 1 s, so it is nearly always ready by now
                await asyncio.wait({world_task}, timeout=max(0.0, search_started + WORLD_BUDGET - time.monotonic()))
                world = _result(world_task)
                clock.mark("world")
                world_screened = asyncio.create_task(_screened(groq, [  # screened while the web is searched
                    {"kind": "open", "material_id": None, "title": w["title"], "url": w["url"],
                     "license": wiki.LICENSE, "source": "Wikipedia", "page_from": None, "page_to": None,
                     "text": w["text"], "chunk_ids": [w["url"] + "#" + sha(w["text"])[:8]]}
                    for w in world if w["url"] not in known]))
                pending.append(world_screened)
            if web_task is not None:
                if not web_task.done():  # show what is already found while the web is searched
                    early = numbered([dict(s) for s in await mine_screened + await opens_screened
                                      + (await world_screened if world_screened else [])])
                    if early:
                        yield {"event": "sources", "data": {
                            "sources": [public_source(s, by_chunk.get(s["chunk_ids"][0]), False) for s in early],
                            "evidence": found["evidence"], "scope": found["scope"], "widened": found["widened"]}}
                    yield {"event": "status", "data": {"step": "searching_web"}}
                    await asyncio.wait({web_task}, timeout=max(0.0, search_started + WEB_BUDGET - time.monotonic()))
                if web_task.done():
                    found_web = [{"kind": "web", "material_id": None, "title": w["title"], "url": w["url"],
                                  "source": web.domain(w["url"]), "page_from": None, "page_to": None,
                                  "text": w["text"], "chunk_ids": [w["url"]]} for w in _result(web_task)]
                else:  # too slow this time: the answer goes on; the search finishes and is cached for next time
                    pending.remove(web_task)
                    logger.info("web search over its %ss budget; answering without it", WEB_BUDGET)
                clock.mark("web")
        clock.mark("packed")
        # one numbering, the syllabus's own sources first: official books and open references, Wikipedia, then the web
        sources = numbered(await mine_screened + (await opens_screened if opens_screened else [])
                           + (await world_screened if world_screened else []) + await _screened(groq, found_web))
        clock.mark("screened")
        shown = [public_source(s, by_chunk.get(s["chunk_ids"][0]), False) for s in sources]
        yield {"event": "sources", "data": {"sources": shown, "evidence": found["evidence"], "scope": found["scope"],
                                            "widened": found["widened"]}}
        if mode == modes.NOTES and not sources:  # nothing in the notes: no AI call, an honest "not found"
            saved = await chat_repo.add_message(db, {**base, "grounding": "none",
                                                     "content": await _not_found(db, session, question, lang)})
            await _touch(db, session, question)
            yield {"event": "done", "data": {"message": saved, "timings": clock.marks}}
            return

        messages = [ChatMessage("system", prompts.system_prompt(mode, level))]
        for m in history[-HISTORY_MESSAGES:]:
            messages.append(ChatMessage("user" if m["role"] == "user" else "assistant", _plain(m["content"])))
        messages.append(ChatMessage("user", prompts.user_prompt(question if standalone == question else
                                                                f"{question}\n(meaning: {standalone})",
                                                                pack.as_prompt(sources), focus=await focus_task)))
        # the next likely questions are written alongside the answer (from the question and what was found)
        related_task = asyncio.create_task(related_questions(
            llm, standalone, "\n\n".join(s["text"][:400] for s in sources[:4]), lang))
        pending.append(related_task)
    except BaseException:
        for t in pending:
            t.cancel()
        raise

    yield {"event": "status", "data": {"step": "writing"}}
    full = ""
    held = ""  # held back until it cannot be the start of NOT_IN_SOURCES
    translator = Translator(sarvam, lang) if lang != "en" else None
    queued: list[asyncio.Task[str]] = []  # Tamil/Telugu paragraphs in order, translating
    shown_paras = 0
    try:
        async for piece in answer_stream(llm, messages):
            if not full:
                clock.mark("first_words")
            full += piece
            head = full.strip().upper()
            maybe_none = mode == modes.NOTES and (head.startswith("NOT_IN_SOURCES")
                                                  or "NOT_IN_SOURCES".startswith(head))
            if translator is None:
                held += piece
                if maybe_none:
                    continue  # could still be (or is) the "not in your materials" signal: never shown as text
                yield {"event": "delta", "data": {"text": held}}
                held = ""
                continue
            if maybe_none:
                continue
            done_paras = citations.split_for_translation(full)[:-1]  # the last paragraph may still be growing
            while len(queued) < len(done_paras):
                queued.append(translator.start(done_paras[len(queued)][0]))
            while shown_paras < len(queued) and queued[shown_paras].done():
                text = queued[shown_paras].result()
                if text.strip():
                    if shown_paras == 0:
                        clock.mark("first_words")
                    yield {"event": "delta", "data": {"text": text + "\n\n"}}
                shown_paras += 1
        head = full.strip().upper()
        if translator is not None and not (mode == modes.NOTES and head.startswith("NOT_IN_SOURCES")):
            paras = citations.split_for_translation(full)  # the rest, in order, each as soon as it is translated
            while len(queued) < len(paras):
                queued.append(translator.start(paras[len(queued)][0]))
            for task in queued[shown_paras:]:
                text = await task
                if text.strip():
                    clock.mark("first_words")
                    yield {"event": "delta", "data": {"text": text + "\n\n"}}
            shown_paras = len(queued)
    except (asyncio.CancelledError, GeneratorExit):  # the student pressed Stop (or left): keep what was written
        related_task.cancel()
        if translator:
            translator.cancel()
        if full.strip():
            with contextlib.suppress(Exception):
                await asyncio.shield(_save_stopped(db, base, full, sources, shown, mode, session, question))
        raise
    except ProviderError as exc:
        logger.warning("answer failed: %s", exc)
        related_task.cancel()
        if translator:
            translator.cancel()
        saved = await chat_repo.add_message(db, {**base, "grounding": "error", "content": _say("error", lang)})
        yield {"event": "error", "data": {"code": "ASSISTANT_BUSY", "message": saved["content"], "message_row": saved}}
        return
    clock.mark("written")

    checked = citations.check(full, {s["ref"] for s in sources}, mode=mode,
                              sources={s["ref"]: s["text"] for s in sources})
    if checked.removed:
        logger.info("removed invented citations %s", checked.removed)
    if checked.grounding == "none":
        content, grounding = _say("no_answer" if mode == modes.SYLLABUS else "none", lang), "none"
        cited: list[str] = []
        related_task.cancel()
    else:
        content, grounding, cited = checked.text, checked.grounding, checked.cited
        if mode == modes.SYLLABUS:  # official books, open references and web pages are not the student's materials
            grounding = "general"
        if translator is not None:
            yield {"event": "status", "data": {"step": "translating"}}
            try:
                content = await translator.whole(content)
            except ProviderError as exc:  # keep the English answer rather than losing it
                logger.warning("translation failed: %s", exc)
                answer_key = None  # an answer in the wrong language is not one to show again
    related: list[str] = []
    if not related_task.cancelled():
        with contextlib.suppress(asyncio.CancelledError):
            related = await related_task
    final_sources = [{**p, "cited": p["ref"] in cited} for p in shown]
    saved = await chat_repo.add_message(db, {**base, "grounding": grounding, "content": content[:20000],
                                             "sources": final_sources, "related": related})
    await reuse.remember(db, answer_key, saved)
    await _touch(db, session, question)
    clock.mark("saved")
    logger.info("assistant timings (ms): %s", clock.marks)
    yield {"event": "done", "data": {"message": saved, "timings": clock.marks}}


async def _save_stopped(db: Any, base: dict[str, Any], full: str, sources: list[dict[str, Any]],
                        shown: list[dict[str, Any]], mode: str, session: dict[str, Any], question: str) -> None:
    """A stopped answer keeps what was written, with its real citations (in English: no time to translate)."""
    checked = citations.check(full, {s["ref"] for s in sources}, mode=mode,
                              sources={s["ref"]: s["text"] for s in sources})
    grounding = "general" if checked.grounding != "none" and mode == modes.SYLLABUS else checked.grounding
    text = checked.text if checked.grounding != "none" else _plain(full)
    final_sources = [{**p, "cited": p["ref"] in checked.cited} for p in shown]
    await chat_repo.add_message(db, {**base, "grounding": grounding, "content": text[:20000], "stopped": True,
                                     "sources": final_sources})
    await _touch(db, session, question)


async def _touch(db: Any, session: dict[str, Any], question: str) -> None:
    """New chats take their first question as title; every question is a learning event."""
    if session.get("title") in (None, "", "New chat"):
        session["title"] = title_from(question)
    try:  # any update moves the chat to the top of the list (updated_at trigger)
        await chat_repo.update_session(db, session["id"], {"title": session["title"]})
        await events.log_event(db, context_id=session["context_id"], event_type="chat.asked",
                               subject_id=session.get("subject_id"), entity_type="chat_session",
                               entity_id=session["id"], payload={"title": session["title"][:120]})
    except Exception as exc:  # noqa: BLE001 — the answer is saved; activity is a convenience
        logger.info("chat activity not recorded: %s", exc)
