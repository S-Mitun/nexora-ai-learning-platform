"""The recommendation engine (22R): pure Python, no AI and no database.

Candidates come only from real signals: practice results, cards that are due or difficult, topic status, files that are
not linked or not opened, what must be learned first, the syllabus order, the exam date and today's exam plan. Each
suggestion has a score made of named parts and the reasons behind it as i18n keys with the real numbers ("why": the app
turns them into sentences in the student's language). No signal, no suggestion.

A suggestion's key is kind : target : state of the signal. One that was done or dismissed is never shown again with the
same key; it can only come back when the signal itself changes (new answers, new cards due, another level).
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from typing import Any

from app.pathways.mastery import LEVEL_ANSWERS, MIN_ANSWERS, TopicMastery

KINDS = ("plan_today", "revise_due", "revise_difficult", "learn_first", "practise_weak", "continue_topic",
         "next_topic", "stretch", "link_file", "open_file")
KIND_STYLE = {"continue_topic": "reading", "next_topic": "reading", "learn_first": "reading", "open_file": "reading",
              "practise_weak": "practice", "stretch": "practice", "revise_due": "practice",
              "revise_difficult": "practice"}  # the learning styles of Settings
EXAM_WINDOW = 30  # days before an exam in which its subject moves up
NEW_FILE_DAYS = 21
PER_KIND = 3


@dataclass(frozen=True)
class Topic:
    id: str
    title: str
    subject_id: str
    subject: str
    place: int  # 0-based place in the syllabus order of its subject
    total: int  # topics in that syllabus
    status: str = "not_started"
    needs: tuple[str, ...] = ()  # topics to learn first


@dataclass(frozen=True)
class NewFile:
    id: str
    title: str
    days_old: int
    subject_id: str | None = None
    topic_id: str | None = None  # the topic it is linked to, if any
    page: int | None = None
    opened: bool = False


@dataclass(frozen=True)
class Cards:
    due: int = 0
    difficult: int = 0


@dataclass(frozen=True)
class PlanToday:
    plan_id: str
    title: str
    subject_id: str
    left: int  # tasks of today not ticked
    missed: int  # tasks of earlier days not ticked


@dataclass
class Signals:
    today: date
    topics: dict[str, Topic] = field(default_factory=dict)
    mastery: dict[str, TopicMastery] = field(default_factory=dict)
    cards: dict[str | None, Cards] = field(default_factory=dict)  # per subject
    subjects: dict[str, str] = field(default_factory=dict)
    files: list[NewFile] = field(default_factory=list)
    exams: dict[str, date] = field(default_factory=dict)  # the next exam of each subject
    plans: list[PlanToday] = field(default_factory=list)
    focus: str | None = None  # the subject the student is working on
    likes: frozenset[str] = frozenset()  # "reading", "practice": only when the student switched a style off
    hidden: set[str] = field(default_factory=set)  # keys that were done or dismissed


def _why(key: str, **params: Any) -> dict[str, Any]:
    return {"key": key, "params": params}


class _Builder:
    def __init__(self, s: Signals) -> None:
        self.s = s
        self.out: list[dict[str, Any]] = []
        self.later: dict[str, list[str]] = defaultdict(list)  # topic → unfinished topics that need it
        for t in s.topics.values():
            if t.status != "completed":
                for n in t.needs:
                    self.later[n].append(t.id)

    def known(self, topic_id: str) -> bool:
        """Finished, and practice does not say otherwise."""
        t, m = self.s.topics.get(topic_id), self.s.mastery.get(topic_id)
        return t is not None and t.status == "completed" and (m is None or m.word != "weak")

    def blocks(self, need: str, topic_id: str) -> bool:
        """`need` must come before `topic_id`: not known yet, and the student did not turn down doing it first."""
        t, m = self.s.topics.get(need), self.s.mastery.get(need)
        if t is None or self.known(need):
            return False
        answers = m.answers if m else 0
        turned_down = {f"learn_first:{need}:{topic_id}", f"practise_weak:{need}:{answers}",
                       f"continue_topic:{need}:started"}
        return not turned_down & self.s.hidden

    def add(self, kind: str, target: str, stamp: str, parts: list[tuple[str, float]], why: list[dict[str, Any]], *,
            subject_id: str | None, topic_id: str | None = None, title: str = "", **more: Any) -> None:
        exam = self.s.exams.get(subject_id or "")
        if exam is not None and 0 <= (days := (exam - self.s.today).days) <= EXAM_WINDOW:
            parts = [*parts, ("exam", 25 * (1 - days / (EXAM_WINDOW + 1)))]
            why = [*why, _why("why_exam_today") if days == 0 else _why("why_exam", count=days)]
        if self.s.focus and subject_id == self.s.focus:
            parts = [*parts, ("focus", 8)]
        if self.s.likes and KIND_STYLE.get(kind) in self.s.likes:
            parts = [*parts, ("preference", 5)]
        shown = [{"name": n, "points": round(p, 1)} for n, p in parts if p > 0]
        self.out.append({
            "key": f"{kind}:{target}:{stamp}", "kind": kind, "title": title, "subject_id": subject_id,
            "subject": self.s.subjects.get(subject_id or "", ""), "topic_id": topic_id, "why": why, "parts": shown,
            "score": round(sum(p["points"] for p in shown), 1), **more})

    def unlocks(self, topic_id: str) -> tuple[list[tuple[str, float]], list[dict[str, Any]]]:
        n = len(self.later.get(topic_id, []))
        return ([("unlocks", min(16, 4 * n))], [_why("why_unlocks", count=n)]) if n else ([], [])


def _order_points(t: Topic) -> float:
    return 10 * (1 - t.place / max(1, t.total))


def candidates(s: Signals) -> list[dict[str, Any]]:
    b = _Builder(s)
    for p in s.plans:
        if p.left or p.missed:
            why = [_why("why_plan_today", count=p.left)] if p.left else []
            why += [_why("why_plan_missed", count=p.missed)] if p.missed else []
            b.add("plan_today", p.plan_id, f"{s.today}:{p.left}:{p.missed}", [("plan", 26 if p.left else 18)], why,
                  subject_id=p.subject_id, title=p.title, plan_id=p.plan_id)
    for subject_id, c in s.cards.items():
        title = s.subjects.get(subject_id or "", "")
        if c.due:
            b.add("revise_due", subject_id or "other", s.today.isoformat(), [("due", min(30, 12 + c.due))],
                  [_why("why_due", count=c.due)], subject_id=subject_id, title=title, count=c.due)
        if c.difficult:
            b.add("revise_difficult", subject_id or "other", str(c.difficult),
                  [("difficult", min(20, 6 + 3 * c.difficult))], [_why("why_difficult", count=c.difficult)],
                  subject_id=subject_id, title=title, count=c.difficult)

    weak = {i for i, m in s.mastery.items() if i in s.topics and m.word == "weak"}
    for t in s.topics.values():
        m = s.mastery.get(t.id)
        if t.id in weak and m is not None:
            extra, why = b.unlocks(t.id)
            b.add("practise_weak", t.id, str(m.answers), [("weak", 45 * (0.75 - m.score)), *extra],
                  [_why("why_weak", pct=round(m.score * 100), count=m.answers), *why],
                  subject_id=t.subject_id, topic_id=t.id, title=t.title, level=m.next_level or "moderate")
        elif m is not None and m.word == "strong" and (level := m.next_level) is not None:
            b.add("stretch", t.id, level, [("strong", 10)],
                  [_why("why_strong", pct=round(m.score * 100), count=m.answers)], subject_id=t.subject_id,
                  topic_id=t.id, title=t.title, level=level)
        if t.status == "in_progress" and t.id not in weak:
            extra, why = b.unlocks(t.id)
            b.add("continue_topic", t.id, "started", [("started", 18), ("order", _order_points(t)), *extra],
                  [_why("why_started"), *why], subject_id=t.subject_id, topic_id=t.id, title=t.title)

    _next_topics(b, weak)
    _files(b)
    return b.out


def _next_topics(b: _Builder, weak: set[str]) -> None:
    """Per subject: the first topic of the syllabus not started yet. When something it needs is not known, that comes
    first ("learn_first"). A dismissed one makes room for the topic after it."""
    s = b.s
    by_subject: dict[str, list[Topic]] = defaultdict(list)
    for t in sorted(s.topics.values(), key=lambda t: (t.subject_id, t.place)):
        by_subject[t.subject_id].append(t)
    for subject_id, topics in by_subject.items():
        done = sum(1 for t in topics if t.status == "completed")
        asked = [t for t in topics if t.status == "in_progress"]  # what it needs may have been skipped
        upcoming = next((t for t in topics if t.status == "not_started" and f"next_topic:{t.id}:next" not in s.hidden),
                        None)
        for t in [*asked, *([upcoming] if upcoming else [])]:
            for need in t.needs:
                first = s.topics.get(need)
                if first is None or b.known(need) or need in weak or first.status == "in_progress":
                    continue  # weak and started topics have their own suggestion
                extra, unlocks = b.unlocks(need)
                why = [_why("why_needed_for", topic=t.title), *(unlocks if len(b.later[need]) > 1 else [])]
                b.add("learn_first", need, t.id, [("needed", 16), ("order", _order_points(first)), *extra], why,
                      subject_id=subject_id, topic_id=need, title=first.title)
        if upcoming is not None and not any(b.blocks(n, upcoming.id) for n in upcoming.needs):
            extra, why = b.unlocks(upcoming.id)
            b.add("next_topic", upcoming.id, "next", [("order", _order_points(upcoming)), ("next", 6), *extra],
                  [_why("why_next", done=done, total=upcoming.total) if done else _why("why_first"), *why],
                  subject_id=subject_id, topic_id=upcoming.id, title=upcoming.title)


def _files(b: _Builder) -> None:
    for f in b.s.files:
        fresh = 14 * (1 - min(f.days_old, NEW_FILE_DAYS) / (NEW_FILE_DAYS + 1))
        when = _why("why_added_today") if f.days_old == 0 else _why("why_added", count=f.days_old)
        if f.topic_id is None:
            b.add("link_file", f.id, "new", [("new_file", fresh)], [when, _why("why_not_linked")],
                  subject_id=f.subject_id, title=f.title, material_id=f.id)
        elif not f.opened:
            topic = b.s.topics.get(f.topic_id)
            why = [when, _why("why_covers", topic=topic.title)] if topic else [when]
            b.add("open_file", f.id, "new", [("new_file", fresh)], why, subject_id=f.subject_id, topic_id=f.topic_id,
                  title=f.title, material_id=f.id, page=f.page)


def recommend(s: Signals, limit: int = 8) -> list[dict[str, Any]]:
    """The best suggestions: not done or dismissed, one per topic, at most three of a kind, highest score first."""
    order = {k: i for i, k in enumerate(KINDS)}
    ranked = sorted((c for c in candidates(s) if c["key"] not in s.hidden),
                    key=lambda c: (-c["score"], order[c["kind"]], c["key"]))
    out: list[dict[str, Any]] = []
    topics: set[str] = set()
    kinds: dict[str, int] = defaultdict(int)
    for c in ranked:
        if len(out) >= limit:
            break
        if kinds[c["kind"]] >= PER_KIND or (c["topic_id"] and c["topic_id"] in topics):
            continue
        kinds[c["kind"]] += 1
        if c["topic_id"]:
            topics.add(c["topic_id"])
        out.append(c)
    return out


def basis(s: Signals) -> dict[str, int]:
    """What the suggestions rest on, shown under them."""
    return {"topics": len(s.topics), "done": sum(1 for t in s.topics.values() if t.status == "completed"),
            "answers": sum(m.answers for m in s.mastery.values()), "due": sum(c.due for c in s.cards.values()),
            "files": len(s.files), "min_answers": MIN_ANSWERS, "level_answers": LEVEL_ANSWERS}
