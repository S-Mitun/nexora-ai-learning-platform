"""Plan 1 Task 5: practice, revision, coach and the tutor know their section, and the map counts Section 1 only.
Fakes stand in for the database and the AI (no network, no live database)."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from pathlib import Path

from app.core.errors import AppError
from app.gaps import rules
from app.gaps.service import tries_by_topic
from app.mastery import evidence
from app.practice import sections
from tests.test_assistant import FakeLLM, ask, env, service  # noqa: F401 (env is a fixture)
from tests.test_practice import api, site  # noqa: F401 (site is a fixture)

MIGRATION = Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "20261215121000_section_columns.sql"
NOW = datetime(2026, 12, 15, 9, 0, tzinfo=UTC)


def run(coro):
    return asyncio.run(coro)


class Rows:
    """Only what `evidence.read` asks for: the student's questions and answers, no lab answers."""

    def __init__(self, questions, answers) -> None:
        self.questions, self.answers = questions, answers

    async def select_all(self, table, params, cap=0):
        if table == "practice_questions":
            return self.questions
        if table == "practice_answers":
            return self.answers
        raise AppError("DATABASE_ERROR", "no such table", 502)


def question(qid: str, grounding: str) -> dict:
    return {"id": qid, "topic_id": "t1", "subject_id": "s1", "type": "single", "level": "easy", "difficulty": 0.0,
            "options": [{"id": "A"}, {"id": "B"}, {"id": "C"}, {"id": "D"}], "grounding": grounding}


def wrong(qid: str) -> dict:
    at = (NOW - timedelta(days=1)).isoformat()
    return {"id": f"a-{qid}", "set_id": "set1", "question_id": qid, "response": "B", "score": 0.0, "correct": False,
            "answered_at": at, "graded_at": at, "help": "none", "sure": 3}


def reason_after(groundings: dict[str, str]) -> str:
    """The Gap Map reason of a topic with files and one sure, wrong answer on each question."""
    questions = [question(q, g) for q, g in groundings.items()]
    qs, answers = run(evidence.read(Rows(questions, [wrong(q) for q in groundings]), "ctx", "s1"))
    tries = tries_by_topic(qs, answers, {}).get("t1", [])
    return rules.judge(rules.Topic(files=1, cards_due=0, tries=tries, word="few"), NOW).reason


def test_section_2_answers_do_not_move_the_map() -> None:
    before = reason_after({})
    assert before == "not_practised"
    assert reason_after({"q1": "material"}) == before  # a quiz made from someone's notes cannot move the map
    assert reason_after({"q1": "general"}) == "wrong"  # the same answer on a syllabus question does
    assert reason_after({"q1": "official"}) == "wrong"
    assert reason_after({"q1": "material", "q2": "general"}) == "wrong"  # only the syllabus question counted


def test_a_set_keeps_its_section(site) -> None:  # noqa: F811
    h = site["h"]
    one = api.post("/api/v1/practice/sets", json={"topic_id": site["t1"], "count": 3, "level": "easy", "section": 1},
                   headers=h).json()
    assert one["set"]["section"] == 1 and site["calls"][-1]["section"] == 1
    two = api.post("/api/v1/practice/sets", json={"topic_id": site["t1"], "count": 3, "level": "easy", "section": 2,
                                                  "reuse": False}, headers=h).json()
    assert two["set"]["section"] == 2 and site["calls"][-1]["section"] == 2
    assert site["fake"].tables["practice_sets"][one["set"]["id"]]["section"] == 1
    assert api.post("/api/v1/practice/sets", json={"topic_id": site["t1"]}, headers=h).status_code == 422  # required
    overview = api.get("/api/v1/practice/overview", params={"section": 2}, headers=h).json()
    assert [s["id"] for s in overview["unfinished"]] == [two["set"]["id"]]
    both = api.get("/api/v1/practice/overview", headers=h).json()
    assert {s["id"] for s in both["unfinished"]} == {one["set"]["id"], two["set"]["id"]}


def test_old_sets_are_marked_by_what_they_were_made_from() -> None:
    assert sections.backfill("practice_sets", ["general", "material"]) == 2  # any file-made question
    assert sections.backfill("practice_sets", ["general", "official"]) == 1
    assert sections.backfill("practice_sets", []) == 1
    assert [sections.backfill("revision_cards", [g]) for g in ("material", "note", "general", "mine", "official")] \
        == [2, 2, 1, 1, 1]
    assert [sections.backfill("coach_tasks", [g]) for g in ("material", "mixed", "general", "official")] \
        == [2, 2, 1, 1]
    # a set read before the column exists is marked the same way
    old = {"question_ids": ["a", "b"]}
    assert sections.of_set(old, {"a": {"grounding": "general"}, "b": {"grounding": "material"}}) == 2
    assert sections.of_set({**old, "section": 1}, {"b": {"grounding": "material"}}) == 1
    # the migration says the same in SQL
    sql = MIGRATION.read_text(encoding="utf-8")
    for table in ("practice_sets", "revision_cards", "coach_tasks"):
        assert f"public.{table}" in sql
    assert "'material'" in sql and "'note'" in sql and "'mixed'" in sql
    assert "begin;" not in sql.lower() and "commit;" not in sql.lower()
    assert "\u2014" not in sql and "\u2013" not in sql


def test_tutor_syllabus_mode_never_searches_the_files(env, monkeypatch) -> None:  # noqa: F811
    opened: list[str] = []

    async def open_query(db, question, **kw):
        opened.append(question)
        return {"results": [], "evidence": "none", "scope": "open", "widened": False, "tried": [], "terms": [],
                "notes": [], "space": "s", "space_id": "sp", "query_vector": "[0]"}

    async def open_passages(db, found, k=3):
        return [{"chunk_id": "o1", "source": "ncert", "title": "NCERT Class 10", "url": "https://ncert.nic.in/x",
                 "license": "NCERT", "text": "A subnet splits one network into smaller ones.", "similarity": 0.9}]

    async def no_web(groq, question, k=4):
        return []

    monkeypatch.setattr(service.retrieve, "open_query", open_query, raising=False)
    monkeypatch.setattr(service.retrieve, "open_passages", open_passages)
    monkeypatch.setattr(service.web, "web_sources", no_web)
    for old_name in ("syllabus", "learning"):  # the old name means the same
        env["searched"].clear()
        events = ask(env, "What is a subnet?", llm=FakeLLM("A subnet splits a network [S1]."), mode=old_name)
        done = events[-1]["data"]["message"]
        assert env["searched"] == []  # the student's files were never searched
        assert done["sources"][0]["kind"] == "open" and done["sources"][0]["url"] == "https://ncert.nic.in/x"
        assert all(s["kind"] != "material" for s in done["sources"])
    assert opened


def test_tutor_notes_mode_never_searches_open_sources(env, monkeypatch) -> None:  # noqa: F811
    touched: list[str] = []

    async def spy(*a, **kw):
        touched.append("open")
        return []

    for name, owner in (("open_query", service.retrieve), ("open_passages", service.retrieve),
                        ("web_sources", service.web), ("wiki_sources", service.wiki)):
        monkeypatch.setattr(owner, name, spy, raising=False)
    for name in ("notes", "grounded"):  # the old name means the same
        found = ask(env, llm=FakeLLM("An agent perceives and acts [S1]."), mode=name)[-1]["data"]["message"]
        assert found["grounding"] == "materials" and found["sources"][0]["kind"] != "open"
        env["found"].update(evidence="none")  # the notes say nothing: "not in your notes", nothing else is tried
        nothing = ask(env, "What is the capital of Australia?", llm=FakeLLM("Canberra."), mode=name)[-1]
        assert nothing["data"]["message"]["grounding"] == "none"
        assert "couldn't find this in your materials" in nothing["data"]["message"]["content"]
        env["found"].update(evidence="strong")
    assert touched == []


class BeforeTheMigration:
    """A database that does not know the section column or the new mode names yet: each of them is refused."""

    def __init__(self) -> None:
        self.saved: list[tuple[str, dict]] = []

    async def insert(self, table, rows, **kw):
        row = rows[0] if isinstance(rows, list) else rows
        if "section" in row or row.get("mode") in ("syllabus", "notes"):
            raise AppError("INVALID_DATA", "column or check not there yet", 422)
        self.saved.append((table, row))
        return [{**row, "id": "new"}]


def test_before_the_migration_the_work_is_kept_without_its_section_and_old_mode_names() -> None:
    from app.assistant import repo as chat_repo
    from app.coach import repo as coach_repo
    from app.practice import repo as practice_repo
    from app.revision import repo as revision_repo

    db = BeforeTheMigration()
    run(practice_repo.create_set(db, {"title": "t", "section": 1}))
    run(coach_repo.add_task(db, {"title": "t", "section": 2}))
    assert [t for t, _ in db.saved] == ["practice_sets", "coach_tasks"] and all("section" not in r for _, r in db.saved)

    class Cards(BeforeTheMigration):
        async def select(self, table, params):
            return []

    cards = Cards()
    made, _ = run(revision_repo.insert_cards(cards, [{"context_id": "c", "fingerprint": "f", "section": 1}]))
    assert len(made) == 1 and "section" not in cards.saved[0][1]
    chat = run(chat_repo.create_session(db, {"mode": "syllabus"}))
    assert db.saved[-1][1]["mode"] == "learning" and chat["mode"] == "syllabus"  # stored old, read as new
