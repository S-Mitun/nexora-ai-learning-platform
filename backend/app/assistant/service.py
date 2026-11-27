"""One question → one answer (13R). Each step reports progress as an event the screen can show.

1. **Safety check** — the question is checked against the study policy (gpt-oss-safeguard). Unsafe → polite refusal.
2. **Daily allowance** — at most DAILY_QUESTIONS a day per student, checked by the API before the answer starts
   (protects the free AI quota for everyone).
3. **Follow-ups** — "and its disadvantages?" is rewritten into a stand-alone question using the conversation.
4. **Search** — 12R retrieval within the chat's focus (files → topic → subject → library, active workspace only).
5. **Evidence** — in *From my materials* mode, no evidence means no AI call at all: an honest "not found".
6. **Sources** — passages widened to their parent passage within a budget, screened for hidden instructions
   (prompt-guard), numbered S1, S2 … and given to the model as data.
7. **Answer** — streamed from Groq (gpt-oss-120b, falls back to the smaller model / local Ollama).
8. **Citations checked** — invented ids removed; a materials-only answer without a single real citation is not
   shown as an answer. Tamil/Telugu: written in English first, then translated paragraph by paragraph (Sarvam) with
   each paragraph's citations kept.
9. **Saved** — question, answer, its sources and where it came from; an activity entry for Home / My Learning.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from collections import OrderedDict
from collections.abc import AsyncIterator
from typing import Any

from app.assistant import citations, prompts
from app.assistant import repo as chat_repo
from app.documents.chunking import sha
from app.providers.base import ChatMessage, ProviderError
from app.rag import pack, retrieve
from app.repositories import events

logger = logging.getLogger("nexora.assistant")

DAILY_QUESTIONS = 150
HISTORY_MESSAGES = 8  # the last four exchanges travel with a follow-up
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
        "en": "I couldn't find this in your materials. Try other words, choose another subject or file, or switch to "
              "**Learning mode** for a general explanation.",
        "ta": "இது உங்கள் பொருட்களில் கிடைக்கவில்லை. வேறு சொற்களில் கேளுங்கள், வேறு பாடம் அல்லது கோப்பைத் தேர்ந்தெடுங்கள், "
              "அல்லது பொது விளக்கத்திற்கு **கற்றல் முறைக்கு** மாறுங்கள்.",
        "te": "ఇది మీ సామగ్రిలో దొరకలేదు. వేరే పదాలతో అడగండి, వేరే సబ్జెక్టు లేదా ఫైల్ ఎంచుకోండి, లేదా సాధారణ వివరణ కోసం "
              "**లెర్నింగ్ మోడ్‌**కి మారండి.",
    },
    "blocked": {
        "en": "I can only help with studying. Please ask about your subjects or materials.",
        "ta": "படிப்பு தொடர்பான கேள்விகளுக்கு மட்டுமே என்னால் உதவ முடியும். உங்கள் பாடங்கள் அல்லது பொருட்களைப் பற்றிக் கேளுங்கள்.",
        "te": "నేను చదువుకు సంబంధించిన విషయాల్లో మాత్రమే సహాయం చేయగలను. మీ సబ్జెక్టులు లేదా సామగ్రి గురించి అడగండి.",
    },
    "error": {
        "en": "The assistant is busy right now. Please ask again in a minute.",
        "ta": "உதவியாளர் இப்போது பரபரப்பாக உள்ளது. ஒரு நிமிடம் கழித்து மீண்டும் கேளுங்கள்.",
        "te": "సహాయకుడు ఇప్పుడు బిజీగా ఉన్నాడు. ఒక నిమిషం తర్వాత మళ్లీ అడగండి.",
    },
}


def _say(key: str, lang: str) -> str:
    return TEXT[key].get(lang) or TEXT[key]["en"]


def asked_with(session: dict[str, Any], found: dict[str, Any] | None) -> dict[str, Any]:
    """What this answer was asked with — shown next to it, so the student always sees what was searched, in which
    mode and language (the chat's settings may change later)."""
    return {
        "mode": session.get("mode") or "grounded", "level": session.get("level") or "detailed",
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


async def condense(llm: Any, history: list[dict[str, Any]], question: str) -> str:
    if not history:
        return question
    convo = "\n".join(f"{m['role'].upper()}: {_plain(m['content'])[:600]}" for m in history[-HISTORY_MESSAGES:])
    try:
        result = await llm.complete([ChatMessage("system", prompts.CONDENSE),
                                     ChatMessage("user", f"CONVERSATION:\n{convo}\n\nLAST MESSAGE: {question}")],
                                    json_mode=True, fast=True, max_tokens=400, temperature=0.0)
        rewritten = str(json.loads(result.text).get("question") or "").strip()
    except (ProviderError, ValueError, AttributeError) as exc:
        logger.info("follow-up rewrite skipped: %s", exc)
        return question
    return rewritten[:500] if 2 <= len(rewritten) else question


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
    if groq is None or not getattr(groq, "configured", False) or not sources:
        return sources

    async def score(s: dict[str, Any]) -> float:
        key = sha(s["text"][:2000])  # what is screened (the same ids can mean a child or its whole parent)
        if key in _GUARD_CACHE:
            _GUARD_CACHE.move_to_end(key)
            return _GUARD_CACHE[key]
        try:
            value = await groq.injection_score(s["text"][:2000])
        except ProviderError as exc:  # unavailable: keep the passage (it passed the 09R screening)
            logger.info("passage screening skipped: %s", exc)
            return 0.0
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
    bits = []
    if session.get("topic_id"):
        t = await db.select_one("syllabus_topics", {"select": "title", "id": f"eq.{session['topic_id']}"})
        if t:
            bits.append(f"the topic “{t['title']}”")
    if session.get("subject_id"):
        s = await db.select_one("subjects", {"select": "name", "id": f"eq.{session['subject_id']}"})
        if s:
            bits.append(f"the subject “{s['name']}”")
    return " in ".join(bits) or None


def public_source(s: dict[str, Any], hit: dict[str, Any] | None, cited: bool) -> dict[str, Any]:
    if s.get("kind") == "open":
        return {"ref": s["ref"], "kind": "open", "material_id": None, "title": s.get("title"), "url": s.get("url"),
                "license": s.get("license"), "source": s.get("source"), "page_from": None, "page_to": None,
                "snippet": " ".join(s["text"].split())[:280], "cited": cited}
    return {"ref": s["ref"], "material_id": s["material_id"], "title": s.get("title"),
            "kind": (hit or {}).get("kind"), "page_from": s["page_from"], "page_to": s["page_to"],
            "snippet": " ".join(s["text"].split())[:280], "cited": cited}


async def ask(db: Any, session: dict[str, Any], question: str, *, llm: Any, groq: Any,
              sarvam: Any) -> AsyncIterator[dict[str, Any]]:
    """Events: status · sources · delta · done · error (each a dict with `event` and `data`)."""
    lang = session.get("language") or "en"
    mode = session.get("mode") or "grounded"
    sid = session["id"]
    question = " ".join(question.split())

    yield {"event": "status", "data": {"step": "checking"}}
    if groq is not None and getattr(groq, "configured", False):
        verdict = await check_question(groq, question)
        if verdict is not None and verdict.violation:
            await chat_repo.add_message(db, {"session_id": sid, "role": "user", "content": question})
            saved = await chat_repo.add_message(db, {"session_id": sid, "role": "assistant", "grounding": "blocked",
                                                     "asked_with": asked_with(session, None),
                                                     "content": _say("blocked", lang)})
            await _touch(db, session, question)
            yield {"event": "done", "data": {"message": saved}}
            return

    history = conversation(await chat_repo.messages(db, sid))
    await chat_repo.add_message(db, {"session_id": sid, "role": "user", "content": question})

    yield {"event": "status", "data": {"step": "understanding" if history else "searching"}}
    standalone = await condense(llm, history, question)
    yield {"event": "status", "data": {"step": "searching"}}
    focus_args = {"k": 8, "topic_id": session.get("topic_id"), "subject_id": session.get("subject_id"),
                  "material_ids": session.get("material_ids") or None, "scope": "auto",
                  "context_id": session.get("context_id")}  # a chat always searches its own workspace
    found = await retrieve.retrieve(db, standalone, **focus_args)
    script = script_language(standalone)
    if found["evidence"] == "none" and script and getattr(sarvam, "configured", False):
        # a Tamil/Telugu question about English materials: search once more with the question in English
        try:
            english = await sarvam.translate(standalone, source=script, target="en-IN")
        except ProviderError as exc:
            logger.info("question translation skipped: %s", exc)
            english = ""
        if english.strip():
            again = await retrieve.retrieve(db, english, **focus_args)
            if again["evidence"] != "none":
                found, standalone = again, english
    base = {"session_id": sid, "role": "assistant", "evidence": found["evidence"], "scope": found["scope"],
            "question": standalone[:1000], "asked_with": asked_with(session, found)}

    if mode == "grounded" and found["evidence"] == "none":
        saved = await chat_repo.add_message(db, {**base, "grounding": "none", "content": _say("none", lang)})
        await _touch(db, session, question)
        yield {"event": "done", "data": {"message": saved}}
        return

    hits = found["results"] if found["evidence"] != "none" else []
    sources = await pack.pack(db, hits) if hits else []
    if mode == "learning":  # 13R-K: open references (Wikipedia, arXiv) cited as open sources, never as your materials
        try:
            opens = await retrieve.open_passages(db, found)
        except Exception as exc:  # noqa: BLE001 — the answer can still use the materials and general knowledge
            logger.info("open passages skipped: %s", exc)
            opens = []
        for o in opens:
            sources.append({"ref": f"S{len(sources) + 1}", "kind": "open", "material_id": None, "title": o["title"],
                            "url": o["url"], "license": o["license"], "source": o["source"], "page_from": None,
                            "page_to": None, "text": o["text"][:1600], "chunk_ids": [o["chunk_id"]]})
    sources = await screen(groq, sources) if sources else []
    by_chunk = {h["chunk_id"]: h for h in hits}
    shown = [public_source(s, by_chunk.get(s["chunk_ids"][0]), False) for s in sources]
    yield {"event": "sources", "data": {"sources": shown, "evidence": found["evidence"], "scope": found["scope"],
                                        "widened": found["widened"]}}
    if mode == "grounded" and not sources:
        saved = await chat_repo.add_message(db, {**base, "grounding": "none", "content": _say("none", lang)})
        await _touch(db, session, question)
        yield {"event": "done", "data": {"message": saved}}
        return

    messages = [ChatMessage("system", prompts.system_prompt(mode, session.get("level") or "detailed"))]
    for m in history[-HISTORY_MESSAGES:]:
        messages.append(ChatMessage("user" if m["role"] == "user" else "assistant", _plain(m["content"])))
    messages.append(ChatMessage("user", prompts.user_prompt(question if standalone == question else
                                                            f"{question}\n(meaning: {standalone})",
                                                            pack.as_prompt(sources), focus=await _focus(db, session))))

    yield {"event": "status", "data": {"step": "writing"}}
    full = ""
    pending = ""  # held back until it cannot be the start of NOT_IN_SOURCES
    try:
        async for piece in answer_stream(llm, messages):
            full += piece
            if lang != "en":
                continue  # Tamil/Telugu are shown once translated
            pending += piece
            head = full.strip().upper()
            if mode == "grounded" and (head.startswith("NOT_IN_SOURCES") or "NOT_IN_SOURCES".startswith(head)):
                continue  # could still be (or is) the "not in your materials" signal: never shown as text
            yield {"event": "delta", "data": {"text": pending}}
            pending = ""
    except ProviderError as exc:
        logger.warning("answer failed: %s", exc)
        saved = await chat_repo.add_message(db, {**base, "grounding": "error", "content": _say("error", lang)})
        yield {"event": "error", "data": {"code": "ASSISTANT_BUSY", "message": saved["content"], "message_row": saved}}
        return

    checked = citations.check(full, {s["ref"] for s in sources}, mode=mode,
                              sources={s["ref"]: s["text"] for s in sources})
    if checked.removed:
        logger.info("removed invented citations %s", checked.removed)
    if checked.grounding == "none":
        content, grounding = _say("none", lang), "none"
        cited: list[str] = []
    else:
        content, grounding, cited = checked.text, checked.grounding, checked.cited
        if mode == "learning":  # open references are not the student's materials: they never earn that label
            opened = {s["ref"] for s in sources if s.get("kind") == "open"}
            from_materials = [r for r in cited if r not in opened]
            if not from_materials:
                grounding = "general"
            elif len(from_materials) < len(cited) or grounding == "mixed":
                grounding = "mixed"
        if lang != "en":
            yield {"event": "status", "data": {"step": "translating"}}
            try:
                content = await translate(sarvam, content, lang)
            except ProviderError as exc:  # keep the English answer rather than losing it
                logger.warning("translation failed: %s", exc)
    final_sources = [{**p, "cited": p["ref"] in cited} for p in shown]
    saved = await chat_repo.add_message(db, {**base, "grounding": grounding, "content": content[:20000],
                                             "sources": final_sources})
    await _touch(db, session, question)
    yield {"event": "done", "data": {"message": saved}}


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
