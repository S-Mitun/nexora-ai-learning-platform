"""Plan 1 Task 5: practice, revision, coach and the tutor know their section, and the map counts Section 1 only.
Fakes stand in for the database and the AI (no network, no live database)."""

from __future__ import annotations

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from app.core.errors import AppError
from app.gaps import rules
from app.gaps.service import tries_by_topic
from app.mastery import evidence
from app.practice import sections
from tests.test_assistant import FakeLLM, ask, env, service  # noqa: F401 (env is a fixture)
from tests.test_practice import _answer_all, api, site  # noqa: F401 (site is a fixture)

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


def test_a_quiz_from_one_file(site) -> None:  # noqa: F811
    h, fake, ctx, s1 = site["h"], site["fake"], site["ctx"], site["s1"]
    mine, slides, elsewhere, other = (str(uuid.uuid4()) for _ in range(4))
    fake.tables["subjects"][other] = {"id": other, "context_id": ctx, "name": "Operating Systems"}
    fake.tables["materials"] = {m: {"id": m, "context_id": ctx, "subject_id": s, "title": t, "deleted_at": None}
                                for m, s, t in ((mine, s1, "DS book"), (slides, s1, "Stack slides"),
                                                (elsewhere, other, "OS notes"))}
    url, body = "/api/v1/practice/sets", {"section": 2, "topic_id": site["t1"], "count": 3, "level": "easy"}
    # Section 1 never reads the student's files
    r = api.post(url, json={**body, "section": 1, "material_id": mine}, headers=h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "FILE_NEEDS_SECTION_2"
    # a file of another subject, or one that is not in the library, is refused
    r = api.post(url, json={**body, "material_id": elsewhere}, headers=h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "WRONG_SUBJECT"
    assert api.post(url, json={**body, "material_id": str(uuid.uuid4())}, headers=h).status_code == 404
    assert site["calls"] == []  # nothing was written for a refused quiz
    # three unanswered questions in the bank, all from the first file
    api.post(url, json={**body, "reuse": False}, headers=h)
    for q in fake.tables["practice_questions"].values():
        q["sources"] = [{**q["sources"][0], "material_id": mine}]
    # a quiz from the slides reuses none of them and writes from the slides only
    two = api.post(url, json={**body, "material_id": slides}, headers=h).json()
    assert two["made"]["reused"] == 0 and site["calls"][-1]["material_id"] == slides
    assert two["set"]["section"] == 2 and two["set"]["title"] == "Stack slides · Stacks"
    # a quiz from the first file takes that file's questions and writes nothing new
    asked = len(site["calls"])
    three = api.post(url, json={**body, "material_id": mine}, headers=h).json()
    assert three["made"]["reused"] == 3 and len(site["calls"]) == asked
    # without a file nothing changes: every file of the subject can be read
    api.post(url, json={**body, "reuse": False}, headers=h)
    assert site["calls"][-1]["material_id"] is None


def test_mistakes_by_section(site) -> None:  # noqa: F811
    h = site["h"]
    data = api.post("/api/v1/practice/sets", json={"section": 2, "topic_id": site["t1"], "count": 3, "level": "easy"},
                    headers=h).json()
    _answer_all(site, data, right=False)
    api.post(f"/api/v1/practice/sets/{data['set']['id']}/submit", json={}, headers=h)
    notes = api.get("/api/v1/practice/mistakes", params={"section": 2}, headers=h).json()
    assert len(notes["wrong"]) == 3 and notes["answered"] == 3
    syllabus = api.get("/api/v1/practice/mistakes", params={"section": 1}, headers=h).json()
    assert syllabus["wrong"] == [] and syllabus["answered"] == 0 and syllabus["by_topic"] == []
    assert len(api.get("/api/v1/practice/mistakes", headers=h).json()["wrong"]) == 3  # no section: everything
    assert api.get("/api/v1/practice/mistakes", params={"section": 3}, headers=h).status_code == 422


def test_old_sets_are_marked_by_what_they_were_made_from() -> None:
    assert sections.backfill("practice_sets", ["general", "material"]) == 2  # any file-made question
    assert sections.backfill("practice_sets", ["general", "official"]) == 1
    assert sections.backfill("practice_sets", []) == 1
    assert [sections.backfill("revision_cards", [g]) for g in ("material", "note", "general", "mine", "official")] \
        == [2, 2, 1, 2, 1]  # a card the student wrote is from the student's own work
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
    from app.rag import web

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
    monkeypatch.setattr(web, "web_sources", no_web)
    for old_name in ("syllabus", "learning"):  # the old name means the same
        env["searched"].clear()
        events = ask(env, "What is a subnet?", llm=FakeLLM("A subnet splits a network [S1]."), mode=old_name)
        done = events[-1]["data"]["message"]
        assert env["searched"] == []  # the student's files were never searched
        assert done["sources"][0]["kind"] == "open" and done["sources"][0]["url"] == "https://ncert.nic.in/x"
        assert all(s["kind"] != "material" for s in done["sources"])
    assert opened


def test_tutor_notes_mode_never_searches_open_sources(env, monkeypatch) -> None:  # noqa: F811
    from app.rag import web

    touched: list[str] = []

    async def spy(*a, **kw):
        touched.append("open")
        return []

    for name, owner in (("open_query", service.retrieve), ("open_passages", service.retrieve),
                        ("web_sources", web), ("wiki_sources", service.wiki)):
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


class CardsDb(Rows):
    """Revision cards and what mastery reads with them. Understands the section filter and its fallback."""

    def __init__(self, questions, answers, cards, *, column: bool = True) -> None:
        super().__init__(questions, answers)
        self.cards, self.column = cards, column

    async def select_all(self, table, params, cap=0):
        if table != "revision_cards":
            return await super().select_all(table, params, cap)
        if "section" in params and not self.column:
            raise AppError("DATABASE_ERROR", "no such column", 502)
        rows = self.cards
        if "section" in params:
            rows = [c for c in rows if f"eq.{c.get('section')}" == params["section"]]
        if params.get("grounding", "").startswith("not.in."):
            rows = [c for c in rows if c["grounding"] not in params["grounding"][8:-1].split(",")]
        return [c for c in rows if c.get("last_review") or "last_review" not in params]

    async def select(self, table, params):
        return []


def reviewed_card(cid: str, section: int, grounding: str) -> dict:
    return {"id": cid, "topic_id": "t1", "subject_id": "s1", "state": 2, "step": None, "stability": 30.0,
            "difficulty": 5.0, "due": (NOW - timedelta(days=1)).isoformat(), "last_review": (NOW - timedelta(days=2)).isoformat(),
            "reps": 4, "suspended": False, "section": section, "grounding": grounding}


def test_section_2_cards_do_not_move_mastery_or_the_map() -> None:
    from app.analytics import load
    from app.gaps.service import due_by_topic
    from app.mastery import topic as mastery

    cards = [reviewed_card(f"n{i}", 2, "note") for i in range(6)] + [reviewed_card("mine", 2, "mine")]
    syllabus_card = reviewed_card("s", 1, "general")
    questions, answers = [question("q1", "general")], [wrong("q1")]
    plain = run(mastery.topic_mastery(CardsDb(questions, answers, []), "ctx", "s1", now=NOW))
    with_notes = run(mastery.topic_mastery(CardsDb(questions, answers, cards), "ctx", "s1", now=NOW))
    assert with_notes["t1"].cards == 0 and with_notes["t1"].score == plain["t1"].score  # notes cards are not recall
    for column in (True, False):  # with the column, and before it exists (by grounding)
        db = CardsDb(questions, answers, [*cards, syllabus_card], column=column)
        assert [c["id"] for c in run(load.cards(db, "ctx", "s1"))] == ["s"]
        assert run(mastery.topic_mastery(db, "ctx", "s1", now=NOW))["t1"].cards == 1
    assert due_by_topic(run(load.cards(CardsDb(questions, answers, cards), "ctx", "s1")), {}, NOW)["t1"] == 0
    assert due_by_topic(run(load.cards(CardsDb(questions, answers, [syllabus_card]), "ctx", "s1")), {}, NOW)["t1"] == 1


def test_the_syllabus_tutor_answers_from_world_knowledge_with_its_sources_first(env, monkeypatch) -> None:  # noqa: F811
    """Owner decision 2026-12-15: Section 1 answers every normal question; the syllabus's sources come first."""
    from app.rag import web

    searched_web: list[str] = []
    pages: list[dict] = []
    opens: list[dict] = []

    async def spy_web(groq, question, k=4):
        searched_web.append(question)
        return [dict(p) for p in pages]

    async def open_passages(db, found, k=3):
        return [dict(o) for o in opens]

    monkeypatch.setattr(web, "web_sources", spy_web)
    monkeypatch.setattr(service.retrieve, "open_passages", open_passages)
    # no source anywhere: still an answer, from general knowledge
    for mode in ("syllabus", "learning"):  # the old name means the same
        llm = FakeLLM("Canberra is the capital of Australia.")
        done = ask(env, "What is the capital of Australia?", llm=llm, mode=mode)[-1]["data"]["message"]
        assert done["grounding"] == "general" and done["content"] == "Canberra is the capital of Australia."
        assert llm.streamed and not done.get("sources")
    assert len(searched_web) == 2  # the web is searched in Section 1
    # official book and open reference first, then Wikipedia, then the web page
    opens.append({"chunk_id": "o1", "source": "ncert", "title": "NCERT Class 6", "url": "https://ncert.nic.in/x",
                  "license": "NCERT", "text": "Canberra is the capital city of Australia.", "similarity": 0.9})
    env["world"].append({"title": "Canberra", "url": "https://en.wikipedia.org/wiki/Canberra",
                         "text": "Canberra is the capital city of Australia."})
    pages.append({"title": "A travel page", "url": "https://x.example/p", "text": "Canberra is the capital."})
    llm = FakeLLM("Canberra is the capital [S1].")
    done = ask(env, "What is the capital of Australia?", llm=llm, mode="syllabus")[-1]["data"]["message"]
    assert [(s["ref"], s["kind"], s["url"]) for s in done["sources"]] == [
        ("S1", "open", "https://ncert.nic.in/x"), ("S2", "open", "https://en.wikipedia.org/wiki/Canberra"),
        ("S3", "web", "https://x.example/p")]
    assert done["grounding"] == "general" and done["sources"][0]["cited"]
    assert "Prefer the official books and open references" in llm.streamed[0][0].content
    assert env["searched"] == []  # and never the student's files
    # the notes mode stays strict: nothing in the notes is an honest "not found", with no AI call and no web
    env["found"].update(evidence="none")
    before = len(searched_web)
    llm = FakeLLM("Canberra.")
    done = ask(env, "What is the capital of Australia?", llm=llm, mode="notes")[-1]["data"]["message"]
    assert done["grounding"] == "none" and llm.streamed == [] and len(searched_web) == before


def test_section_2_cards_do_not_change_pathways_next_steps() -> None:
    from app.pathways import signals

    class Db:
        def __init__(self, column: bool) -> None:
            self.column = column

        async def select_all(self, table, params, cap=0):
            assert table == "revision_cards"
            if "section" in params and not self.column:
                raise AppError("DATABASE_ERROR", "no such column", 502)
            rows = [{"id": "s", "subject_id": "s1", "due": (NOW - timedelta(days=1)).isoformat(), "reps": 3,
                     "lapses": 4, "difficulty": 9.5, "state": 2, "section": 1, "grounding": "general"}] + [
                {"id": f"n{i}", "subject_id": "s1", "due": (NOW - timedelta(days=1)).isoformat(), "reps": 3,
                 "lapses": 4, "difficulty": 9.5, "state": 2, "section": 2, "grounding": g}
                for i, g in enumerate(("note", "material", "mine"))]
            if "section" in params:
                return [r for r in rows if f"eq.{r['section']}" == params["section"]]
            wanted = params["grounding"][8:-1].split(",")  # not.in.(...)
            return [r for r in rows if r["grounding"] not in wanted]

    for column in (True, False):
        got = run(signals._cards(Db(column), "ctx", NOW))
        assert got == {"s1": signals.Cards(due=1, difficult=got["s1"].difficult)} and got["s1"].due == 1


def test_practise_my_mistakes_keeps_to_its_section(site) -> None:  # noqa: F811
    """Fix round 1: the retry from Section 1's Mistakes tab takes Section 1 questions only."""
    h, fake = site["h"], site["fake"]
    data = api.post("/api/v1/practice/sets", json={"section": 2, "topic_id": site["t1"], "count": 3, "level": "easy"},
                    headers=h).json()
    _answer_all(site, data, right=False)
    api.post(f"/api/v1/practice/sets/{data['set']['id']}/submit", json={}, headers=h)
    syllabus_q = data["questions"][0]["id"]
    fake.tables["practice_questions"][syllabus_q]["grounding"] = "general"  # one of them is a Section 1 question
    one = api.post("/api/v1/practice/sets/mistakes", json={"section": 1}, headers=h).json()
    assert [q["id"] for q in one["questions"]] == [syllabus_q] and one["set"]["section"] == 1
    two = api.post("/api/v1/practice/sets/mistakes", json={"section": 2}, headers=h).json()
    assert syllabus_q not in [q["id"] for q in two["questions"]] and len(two["questions"]) == 2
    assert two["set"]["section"] == 2
    assert api.post("/api/v1/practice/sets/mistakes", json={"section": 3}, headers=h).status_code == 422
