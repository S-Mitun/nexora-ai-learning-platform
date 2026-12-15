"""21R Progress hub: periods and shares, gaps, mistake patterns, repair, and the exam-day memory forecast."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.analytics import mistakes, progress
from app.main import app
from app.practice import irt
from app.revision import forecast, srs
from tests.authkit import FakePostgrest, SigningKey, install, mint

api = TestClient(app)
IST = ZoneInfo("Asia/Kolkata")
NOW = datetime.now(UTC).replace(microsecond=0)
PERIOD = progress.Period(date(2026, 12, 14), 28, IST)


def at(days_ago: float) -> str:
    return (NOW - timedelta(days=days_ago)).isoformat()


# ----------------------------------------------------------------- periods, shares, trends
def test_a_period_and_the_one_before_do_not_overlap_and_follow_the_students_day() -> None:
    assert (PERIOD.start, PERIOD.before) == (date(2026, 11, 17), date(2026, 10, 20))
    assert PERIOD.which("2026-11-16T18:29:00Z") == "before" and PERIOD.which("2026-11-16T18:31:00Z") == "now"  # IST
    assert PERIOD.which("2026-10-19T10:00:00Z") is None and PERIOD.which("2026-12-15T10:00:00Z") is None
    for days in progress.PERIODS:
        p = progress.Period(date(2026, 12, 14), days, IST)
        now, before = p.buckets("now"), p.buckets("before")
        assert now[0][0] == p.start and now[-1][1] == p.today and before[-1][1] == p.start - timedelta(days=1)
        assert len(now) == len(before)


def test_a_share_needs_enough_answers_and_a_change_more_than_chance() -> None:
    assert progress.share(4, 4) is None and progress.share(4, 5) == 0.8
    assert progress.compare((9, 9), (1, 30)) == "unknown"  # too few in one period
    assert progress.compare((27, 30), (15, 30)) == "better" and progress.compare((15, 30), (27, 30)) == "lower"
    assert progress.compare((8, 12), (6, 12)) == "same"  # 67 % and 50 % of 12 answers: can be chance
    assert progress.compare((10, 10), (10, 10)) == "same"


def test_trend_points_are_empty_instead_of_invented() -> None:
    rows = [("2026-12-14T06:00:00Z", 1.0)] * 4 + [("2026-12-01T06:00:00Z", 0.0)] * 6 + [("2026-11-10T06:00:00Z", 1.0)]
    got = progress.series(rows, PERIOD)
    assert got["now"] == {"count": 10, "right": 4.0, "share": 0.4}
    assert got["before"] == {"count": 1, "right": 1.0, "share": None} and got["change"] == "unknown"
    assert [(p["count"], p["share"]) for p in got["points_now"]] == [(0, None), (0, None), (6, 0.0), (4, None)]
    assert progress.labs(None, PERIOD) is None


# ----------------------------------------------------------------- mistake patterns
def question(qid: str, page: int = 4, kind: str = "single", level: str = "easy", topic: str = "t1", **more) -> dict:
    data = {"options": [{"id": "A", "text": "LIFO"}, {"id": "B", "text": "FIFO"}, {"id": "C", "text": "Random"}]}
    return {"id": qid, "type": kind, "level": level, "topic_id": topic, "subject_id": "s1", "stem": f"Question {qid}?",
            "data": data if kind in ("single", "multi") else {}, "explanation": "A stack is LIFO.",
            "answer": {"correct": ["A"], "evidence": "A stack is last in, first out."}, "grounding": "general",
            "sources": [{"material_id": "m1", "title": "DS book", "page_from": page, "page_to": page}], **more}


def given(qid: str, response, ok: bool, n: int) -> dict:
    return {"id": f"a{n}", "question_id": qid, "response": response, "score": 1.0 if ok else 0.0, "correct": ok,
            "graded_at": f"2026-12-01T{n // 60:02}:{n % 60:02}:00+00:00"}


def test_a_wrong_idea_is_two_wrong_answers_that_the_same_passage_corrects() -> None:
    qs = [question("q1"), question("q2"), question("q3", page=9), question("q4", page=9)]
    answers = [given("q1", "B", False, 1), given("q1", "B", False, 2), given("q2", "B", False, 3),
               given("q3", "C", False, 4), given("q4", None, False, 5)]
    got = mistakes.patterns(qs, answers)
    assert got["answers"] == 4 and got["wrong"] == 4  # the empty answer is no mistake
    [idea] = got["ideas"]  # page 9 has only one wrong answer
    assert idea["times"] == 3 and not idea["repaired"]
    assert idea["passage"]["quote"] == "A stack is last in, first out." and idea["passage"]["page_from"] == 4
    assert [(w["question_id"], w["said"], w["right"], w["times"]) for w in idea["wrong"]] == [
        ("q2", "FIFO", "LIFO", 1), ("q1", "FIFO", "LIFO", 2)]
    assert got["wrong_options"] == [{"text": "FIFO", "times": 3, "questions": 2, "topic_id": "t1"}]
    fixed = mistakes.patterns(qs, [*answers, given("q1", "A", True, 6), given("q2", "A", True, 7)])
    assert fixed["ideas"][0]["repaired"] is True


def test_a_topic_stands_out_only_when_it_is_clearly_worse_than_the_rest() -> None:
    qs = [question(f"a{i}", page=i, topic="bad") for i in range(10)] + [
        question(f"b{i}", page=50 + i, topic="good") for i in range(20)]
    answers = [given(f"a{i}", "A" if i > 7 else "B", i > 7, i) for i in range(10)] + [
        given(f"b{i}", "A" if i > 3 else "C", i > 3, 20 + i) for i in range(20)]
    rows = {g["key"]: g for g in mistakes.patterns(qs, answers)["by_topic"]}
    assert rows["bad"]["stands_out"] and (rows["bad"]["wrong"], rows["bad"]["asked"]) == (8, 10)
    assert not rows["good"]["stands_out"]
    assert not mistakes.stands_out(4, 4, 0, 30)  # four answers are too few to judge


def test_answers_are_shown_in_words_for_every_kind() -> None:
    match = question("m", kind="matching", data={"left": [{"id": "1", "text": "Stack"}],
                                                 "right": [{"id": "a", "text": "LIFO"}]}, answer={"pairs": {"1": "a"}})
    order = question("o", kind="ordering", data={"items": [{"id": "p", "text": "push"}, {"id": "q", "text": "pop"}]},
                     answer={"order": ["p", "q"]})
    number = question("n", kind="numerical", data={"unit": "ms"}, answer={"value": 10.0})
    assert mistakes.right_answer(match) == "Stack: LIFO" and mistakes.right_answer(order) == "push → pop"
    assert mistakes.said(number, "12") == "12 ms" and mistakes.right_answer(number) == "10 ms"
    assert mistakes.right_answer(question("t", kind="true_false", answer={"value": False})) == "false"
    assert mistakes.said(question("s", kind="short"), "x " * 900).endswith("…")


# ----------------------------------------------------------------- the memory forecast
def reviewed(cid: str, stability: float, last_days: float, due_days: float) -> dict:
    return {"id": cid, "front": f"Card {cid}", "topic_id": "t1", "subject_id": "s1", "state": 2, "step": None,
            "stability": stability, "difficulty": 5.0, "last_review": at(last_days), "due": at(-due_days),
            "reps": 3, "lapses": 0, "suspended": False}


def test_the_forecast_without_reviews_is_the_fsrs_recall_and_reviews_help() -> None:
    sched, exam = srs.scheduler(), NOW + timedelta(days=30)
    card = reviewed("c1", 10.0, 10, 0)
    got = forecast.card(card, NOW, exam - timedelta(hours=9), exam, sched)
    assert got["without"] == pytest.approx(srs.retrievability(card, exam, sched), abs=1e-3)
    assert got["reviews"] >= 1 and got["without"] < got["low"] <= got["expected"] <= got["high"] <= 1
    later = forecast.card(reviewed("c2", 90.0, 1, 89), NOW, exam - timedelta(hours=9), exam, sched)
    assert later["reviews"] == 0 and later["low"] == later["high"] == later["without"]  # nothing planned before it
    today = forecast.card(card, NOW, NOW - timedelta(hours=2), NOW, sched)
    assert today["reviews"] == 0


def test_totals_are_ranges_and_new_cards_get_no_number() -> None:
    new = {**reviewed("n", 1, 0, 0), "last_review": None, "stability": None, "state": 1, "reps": 0}
    paused = {**reviewed("p", 10, 5, 5), "suspended": True}
    rows = [reviewed(f"c{i}", 8.0, 8, 0) for i in range(40)] + [new, paused]
    exam = NOW + timedelta(days=40)
    got = forecast.forecast(rows, NOW, exam - timedelta(hours=9), exam, srs.scheduler())
    assert got["cards"] == 40 and got["new_cards"] == 1
    assert 0 <= got["without"]["low"] <= got["without"]["middle"] <= got["without"]["high"] <= 40
    assert got["with"]["middle"] > got["without"]["middle"]
    assert forecast.spread([1.0, 0.0]) == {"middle": 1.0, "low": 1, "high": 1}
    empty = forecast.forecast([new], NOW, exam, exam, srs.scheduler())
    assert empty["without"] is None and empty["with"] is None


def test_the_back_test_uses_spaced_reviews_only_and_waits_for_enough() -> None:
    def rows(n: int, said: float, right: int) -> list[dict]:
        out = []
        for i in range(n):
            out.append({"id": f"f{i}", "card_id": f"c{i}", "rating": 3, "retrievability": None, "reviewed_at": at(9)})
            out.append({"id": f"s{i}", "card_id": f"c{i}", "rating": 3 if i < right else 1, "retrievability": said,
                        "reviewed_at": at(2)})
            out.append({"id": f"x{i}", "card_id": f"c{i}", "rating": 1, "retrievability": 0.99,
                        "reviewed_at": at(1.9)})  # the same day again: says nothing about forgetting
        return out

    few = forecast.back_test(rows(49, 0.9, 49))
    assert few == {"status": "not_enough", "counted": 49, "needed": 50}
    good = forecast.back_test(rows(60, 0.9, 54))
    assert good["counted"] == 60 and good["predicted"] == 0.9 and good["happened"] == 0.9 and good["verdict"] == "close"
    assert [b["reviews"] for b in good["bands"]] == [0, 0, 0, 60] and good["bands"][0]["happened"] is None
    assert forecast.back_test(rows(60, 0.9, 30))["verdict"] == "too_hopeful"


# ----------------------------------------------------------------- the API
@pytest.fixture
def site(monkeypatch):
    key, fake = SigningKey(), FakePostgrest()
    user, ctx, other, s1, s2, v1, u1, t1, t2, sub, m1 = (str(uuid.uuid4()) for _ in range(11))
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True, "title": "BE CSE"}}
    fake.tables["subjects"] = {s1: {"id": s1, "context_id": ctx, "name": "Data Structures", "archived_at": None},
                               s2: {"id": s2, "context_id": other, "name": "Old", "archived_at": None}}
    fake.tables["syllabus_versions"] = {v1: {"id": v1, "subject_id": s1, "is_active": True}}
    fake.tables["syllabus_units"] = {u1: {"id": u1, "version_id": v1, "number": 1, "title": "Linear", "position": 0}}
    base = {"version_id": v1, "unit_id": u1}
    fake.tables["syllabus_topics"] = {
        t1: {"id": t1, **base, "title": "Stacks", "parent_id": None, "position": 0,
             "topic_progress": [{"status": "completed"}]},
        sub: {"id": sub, **base, "title": "Push", "parent_id": t1, "position": 1, "topic_progress": None},
        t2: {"id": t2, **base, "title": "Queues", "parent_id": None, "position": 2, "topic_progress": []}}
    fake.tables["material_topic_mappings"] = {
        "l1": {"id": "l1", "topic_id": sub, "material_id": m1, "status": "verified", "materials": {"deleted_at": None}},
        "l2": {"id": "l2", "topic_id": t2, "material_id": m1, "status": "verified", "materials": {"deleted_at": "x"}}}
    questions, answers = {}, {}
    for i in range(6):
        qid = str(uuid.uuid4())
        questions[qid] = {**question(qid, page=4), "context_id": ctx, "subject_id": s1, "topic_id": sub if i else t1,
                          "difficulty": irt.prior("easy")[0]}
        answers[f"a{i}"] = {"id": f"a{i}", "question_id": qid, "response": "B", "score": 0.0, "correct": False,
                            "graded_by": "auto", "graded_at": at(5 - i / 10)}
    alien = {**question("alien"), "id": "alien", "context_id": other}
    fake.tables["practice_questions"] = {**questions, "alien": alien}
    fake.tables["practice_answers"] = {**answers, "x": {"id": "x", "question_id": "alien", "response": "B",
                                                        "score": 0.0, "correct": False, "graded_by": "auto",
                                                        "graded_at": at(1)}}
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=user)}"}, "ctx": ctx, "s1": s1, "s2": s2,
           "t1": t1, "t2": t2, "questions": questions}
    reset()


def test_the_overview_counts_real_rows_and_names_the_gap(site) -> None:
    r = api.get(f"/api/v1/analytics/overview?detail=true&subject_id={site['s1']}", headers=site["h"])
    assert r.status_code == 200, r.text
    data = r.json()
    [subject] = data["subjects"]
    assert (subject["topics"], subject["completed"], subject["with_files"], subject["practised"]) == (2, 1, 1, 1)
    assert subject["mastery"]["not_yet"] == 1 and subject["mastery"]["none"] == 1 and subject["answers"] == 6
    stacks, queues = subject["units"][0]["topics"]
    assert stacks["subtopics"] == 1 and stacks["files"] == 1 and stacks["mastery"]["word"] == "not_yet"
    assert stacks["mastery"]["answers"] == 6 and queues["mastery"] is None and queues["files"] == 0  # file in Trash
    assert [(g["kind"], g["title"], g["answers"]) for g in data["gaps"]] == [("wrong_mark", "Stacks", 6)]
    assert data["practice"]["now"] == {"count": 6, "right": 0.0, "share": 0.0}
    assert data["practice"]["before"]["share"] is None and data["practice"]["change"] == "unknown"
    assert data["revision"]["now"]["share"] is None and data["revision"]["cards"] == 0
    assert data["labs"]["done"] == {"now": 0, "before": 0}
    assert "not trained" in data["mastery_source"]
    whole = api.get("/api/v1/analytics/overview?days=7", headers=site["h"]).json()
    assert "units" not in whole["subjects"][0] and len(whole["practice"]["points_now"]) == 7


def test_without_the_labs_table_the_page_still_works(site, monkeypatch) -> None:
    import httpx

    real = site["fake"].handler

    def handler(request):
        if request.url.path.endswith(("/lab_experiments", "/exam_plans")):
            return httpx.Response(404, json={"code": "PGRST205", "message": "no table"})
        return real(request)

    monkeypatch.setattr(site["fake"], "handler", handler)
    reset = install(app, [key := SigningKey()], site["fake"])
    h = {"Authorization": f"Bearer {mint(key)}"}
    assert api.get("/api/v1/analytics/overview", headers=h).json()["labs"] is None
    assert api.get("/api/v1/analytics/memory-forecast", headers=h).json()["exams"] == []
    reset()


def test_another_courses_subject_is_refused(site) -> None:
    for path in ("overview", "mistakes", "memory-forecast"):
        r = api.get(f"/api/v1/analytics/{path}?subject_id={site['s2']}", headers=site["h"])
        assert r.status_code == 404, path
    assert api.get("/api/v1/analytics/overview?days=30", headers=site["h"]).status_code == 422
    assert api.get("/api/v1/analytics/overview").status_code == 401


def test_mistakes_show_the_passage_and_start_new_questions_on_it(site, monkeypatch) -> None:
    data = api.get("/api/v1/analytics/mistakes", headers=site["h"]).json()
    assert data["answers"] == 6 and len(data["ideas"]) == 1  # the other course's answer is not counted
    idea = data["ideas"][0]
    assert idea["times"] == 6 and idea["topic"] in ("Stacks", "Push") and len(idea["wrong"]) == 5
    asked: list[dict] = []

    async def make(db, **kw):
        asked.append(kw)
        row = {k: v for k, v in question("new").items() if k != "id"}
        return {"questions": [{**row, "topic_id": kw["topic_id"], "bloom": "remember", "checked": "quote",
                               "language": "en", "difficulty": 0.0, "discrimination": 1.0,
                               "fingerprint": uuid.uuid4().hex[:16]} for _ in range(kw["count"])],
                "grounding": "material", "level_match": "exact", "rejected": {}}

    site["fake"].rpcs["hit_rate_limit"] = lambda _: True
    site["fake"].rpcs["ai_usage_since"] = lambda _: {"tokens": 0}
    monkeypatch.setattr("app.practice.generate.make_questions", make)
    monkeypatch.setattr("app.api.v1.practice.get_practice_llm", lambda: object())
    monkeypatch.setattr("app.api.v1.practice.get_embeddings", lambda: None)
    body = {"question_id": idea["question_id"], "count": 3}
    r = api.post("/api/v1/analytics/mistakes/practice", json=body, headers=site["h"])
    assert r.status_code == 201, r.text
    assert r.json()["set"]["count"] == 3 and r.json()["made"]["reused"] == 0
    assert "last in, first out" in asked[0]["about"] and asked[0]["level"] == "easy"
    assert all("answer" not in q for q in r.json()["questions"])
    assert api.post("/api/v1/analytics/mistakes/practice", json={**body, "count": 9}, headers=site["h"]).status_code == 422
    for a in site["fake"].tables["practice_answers"].values():
        a["correct"] = True
    r = api.post("/api/v1/analytics/mistakes/practice", json=body, headers=site["h"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "NOT_A_MISTAKE"


def test_the_memory_forecast_takes_the_next_exam_and_refuses_odd_dates(site) -> None:
    exam = (NOW.astimezone(IST).date() + timedelta(days=20)).isoformat()
    site["fake"].tables["exam_plans"] = {"p": {"id": "p", "title": "Semester exam", "subject_id": site["s1"],
                                               "context_id": site["ctx"], "exam_date": exam},
                                         "old": {"id": "old", "title": "Past", "subject_id": site["s1"],
                                                 "context_id": site["ctx"], "exam_date": "2025-01-01"}}
    site["fake"].tables["revision_cards"] = {"c1": {**reviewed("c1", 5.0, 5, 0), "context_id": site["ctx"],
                                                    "subject_id": site["s1"], "topic_id": site["t1"], "section": 1}}
    data = api.get("/api/v1/analytics/memory-forecast", headers=site["h"]).json()
    assert data["exam"] == exam and [e["title"] for e in data["exams"]] == ["Semester exam"]
    assert data["forecast"]["cards"] == 1 and data["forecast"]["topics"][0]["title"] == "Stacks"
    assert data["back_test"] == {"status": "not_enough", "counted": 0, "needed": 50}
    for bad in ("2020-01-01", (NOW.date() + timedelta(days=500)).isoformat()):
        r = api.get(f"/api/v1/analytics/memory-forecast?exam={bad}", headers=site["h"])
        assert r.status_code == 422 and r.json()["error"]["code"] == "BAD_DATE"


def test_progress_mistakes_leave_out_section_2_answers(site) -> None:
    """A quiz made from someone's notes cannot move Progress: its wrong answers are no mistake pattern."""
    h = site["h"]
    before = api.get(f"/api/v1/analytics/mistakes?subject_id={site['s1']}", headers=h).json()
    assert before["answers"] == 6
    notes_question = {**question("nq", page=4, grounding="material"), "context_id": site["ctx"], "subject_id": site["s1"],
                      "topic_id": site["t1"]}
    site["fake"].tables["practice_questions"]["nq"] = notes_question
    for i in range(4):
        site["fake"].tables["practice_answers"][f"n{i}"] = {
            "id": f"n{i}", "question_id": "nq", "response": "B", "score": 0.0, "correct": False, "graded_by": "auto",
            "graded_at": at(3 - i / 10)}
    after = api.get(f"/api/v1/analytics/mistakes?subject_id={site['s1']}", headers=h).json()
    assert after["answers"] == before["answers"] and after["wrong"] == before["wrong"]
    assert after["ideas"] == before["ideas"] and after["by_topic"] == before["by_topic"]


def test_section_2_cards_do_not_change_the_memory_forecast(site) -> None:
    rows = site["fake"].tables["revision_cards"] = {}
    for cid, section, grounding in (("s1c", 1, "general"), ("n1", 2, "note"), ("n2", 2, "material"), ("m1", 2, "mine")):
        rows[cid] = {**reviewed(cid, 5.0, 5, 0), "context_id": site["ctx"], "section": section,
                     "grounding": grounding}
    data = api.get("/api/v1/analytics/memory-forecast", headers=site["h"]).json()
    assert data["all_cards"] == 1 and data["reviewed_cards"] == 1  # only the Section 1 card
