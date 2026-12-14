"""Gap Map: one honest reason per topic, from counted facts only; what "fixed" and "alone" mean."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from app.gaps import rules
from app.gaps.rules import Topic, Try, judge

NOW = datetime(2026, 12, 15, 9, 0, tzinfo=UTC)


def t(right: bool, days_ago: float, q: str | None = None, *, alone: bool = True, sure: int | None = None,
      chance: float = 0.0, mistake: str | None = None, test: str | None = None) -> Try:
    at = NOW - timedelta(days=days_ago)
    return Try(at=at, right=right, alone=alone, question=q or f"q{days_ago}{right}{alone}", sure=sure, chance=chance,
               mistake=mistake, test=test)


def gap(*tries: Try, files: int = 1, due: int = 0, word: str = "getting_there"):
    return judge(Topic(files=files, cards_due=due, tries=list(tries), word=word), NOW)


def test_a_topic_without_files_or_answers_has_no_notes_and_with_files_is_not_practised() -> None:
    assert gap(files=0).reason == "no_notes"
    assert gap(files=2).reason == "not_practised" and gap(files=2).facts == {"files": 2}


def test_one_or_two_answers_are_too_few_to_judge_and_say_so() -> None:
    g = gap(t(True, 1), word="few")
    assert g.reason == "few" and g.facts["answers"] == 1 and g.facts["needed"] == 2
    assert gap(t(False, 1), t(True, 2), word="few").reason == "few"


def test_low_mastery_with_enough_answers_is_getting_it_wrong() -> None:
    g = gap(t(False, 3), t(False, 2), t(True, 4), word="not_yet")
    assert g.reason == "wrong" and (g.facts["right"], g.facts["answers"]) == (1, 3)
    two_in_a_row = gap(t(True, 9), t(True, 8), t(True, 7), t(False, 2), t(False, 1), word="getting_there")
    assert two_in_a_row.reason == "wrong"


def test_sure_but_wrong_and_a_named_lab_mistake_count_from_the_first_answer() -> None:
    sure = gap(t(False, 1, sure=3), word="few")
    assert sure.reason == "wrong" and sure.facts["sure_wrong"] == 1
    assert gap(t(False, 1, sure=1), word="few").reason == "few"  # a guess that was wrong is no strong sign
    named = gap(t(False, 1, mistake="reserved"), word="few")
    assert named.reason == "wrong" and named.facts["mistake"] == "reserved"
    assert rules.order(sure) < rules.order(gap(t(False, 3), t(False, 2), t(True, 4), word="not_yet"))  # fixed first


def test_good_with_help_but_not_alone_needs_help() -> None:
    g = gap(t(True, 5, alone=False), t(True, 4, alone=False), t(False, 3), t(False, 1), t(True, 2), t(True, 6),
            word="getting_there")
    assert g.reason != "needs_help"  # alone 2 of 4: not clearly worse than with help
    g = gap(t(True, 5, alone=False), t(True, 4, alone=False), t(False, 3), t(True, 2.5), t(False, 2), word="few")
    assert g.reason == "needs_help"
    assert g.alone == {"answers": 3, "right": 1} and g.helped == {"answers": 2, "right": 2}


def test_cards_that_are_due_mean_fading_unless_something_worse_is_known() -> None:
    assert gap(t(True, 3), t(True, 2), t(True, 1), due=4, word="confident").reason == "fading"
    assert gap(files=1, due=2).reason == "fading"
    assert gap(t(False, 3), t(False, 2), t(False, 1), due=4, word="not_yet").reason == "wrong"


def test_fixed_needs_a_different_question_solved_alone_days_later() -> None:
    wrong = t(False, 5, "a")
    assert gap(wrong, t(True, 4.5, "b"), word="few").reason == "checking"  # right, but only half a day later
    check = gap(t(False, 0.2, "a"), t(True, 0.1, "b"), word="few")
    assert check.reason == "checking" and check.check_from == NOW - timedelta(days=0.2) + timedelta(days=2)
    assert gap(wrong, t(True, 1, "b"), word="few").reason == "fixed"
    assert gap(wrong, t(True, 1, "a"), word="few").reason == "few"  # the same question again: memory, not understanding
    assert gap(wrong, t(True, 1, "b", alone=False), word="few").reason == "few"  # with help is not alone


def test_right_answers_of_the_same_test_do_not_come_after_its_mistake() -> None:
    same = gap(t(False, 5, "a", test="T1"), t(True, 4.999, "b", test="T1"), word="few")
    assert same.reason == "few"  # both were answered before anything was corrected
    assert gap(t(False, 5, "a", test="T1"), t(True, 1, "b", test="T2"), word="few").reason == "fixed"


def test_a_lucky_pick_is_no_proof() -> None:
    wrong = t(False, 5, "a")
    one = gap(wrong, t(True, 1, "b", chance=0.25), word="few")
    assert one.reason == "few"  # one of four options: two right picks are needed
    assert gap(wrong, t(True, 1, "b", chance=0.25), t(True, 0.9, "c", chance=0.25), word="getting_there").reason == "fixed"
    assert gap(wrong, t(True, 1, "b", chance=0.5), word="few").reason == "few"


def test_a_new_mistake_after_a_fix_opens_the_topic_again() -> None:
    g = gap(t(False, 9, "a"), t(True, 6, "b"), t(False, 1, "c", sure=3), word="few")
    assert g.reason == "wrong"


def test_never_wrong_topics_are_called_solid_only_by_the_mastery_word() -> None:
    three = [t(True, 3), t(True, 2), t(True, 1)]
    assert gap(*three, word="getting_there").reason == "going"
    assert gap(*three, t(True, 4), t(True, 5), word="confident").reason == "solid"


@pytest.mark.parametrize("reason", rules.REASONS)
def test_every_reason_has_one_next_step_and_a_place_in_the_order(reason: str) -> None:
    assert rules.NEXT[reason] and rules.REASONS.index(reason) >= 0


def test_the_next_topic_is_the_most_urgent_one_in_syllabus_order() -> None:
    wrong = gap(t(False, 3), t(False, 2), t(False, 1), word="not_yet")
    rows = [("a", gap(files=0)), ("b", gap(files=1)), ("c", wrong), ("d", gap(files=1))]
    assert [i for i, _ in sorted(rows, key=lambda r: rules.order(r[1]))] == ["c", "b", "d", "a"]


# ------------------------------------------------------------------------------------------------- evidence and API
def test_lab_answers_count_only_when_the_server_checked_them_and_help_is_kept_apart() -> None:
    from app.mastery import evidence

    task = {"ask": "hosts", "hosts": 63}
    rows = [{"id": "1", "lab_key": "subnet", "topic_id": "t", "subject_id": "s", "level": "easy", "help": "own",
             "correct": False, "settings": {**task, "answer": 26}, "result": {"mistake": "reserved"}, "created_at": "x"},
            {"id": "2", "lab_key": "subnet", "topic_id": "t", "subject_id": "s", "level": "easy", "help": "full",
             "correct": True, "settings": {**task, "answer": 25}, "result": {}, "created_at": "y"},
            {"id": "3", "lab_key": "subnet", "topic_id": None, "level": "easy", "correct": True, "settings": {}}]
    questions, answers = evidence.from_labs(rows)
    assert len(questions) == 1 and questions[0]["type"] == "lab"  # the same task, whatever was answered
    assert [(a["help"], a["correct"], a["mistake"]) for a in answers] == [("none", False, "reserved"), ("full", True, None)]
    assert [a["id"] for a in evidence.alone(answers)] == ["1"]
    asked = {"lab_key": "subnet", "settings": {"task": task, "step": "try"}}
    assert evidence.task_id(asked) == evidence.task_id({**asked, "settings": {"task": task, "step": "prove"}})
    assert evidence.task_id(asked) != evidence.task_id({**asked, "settings": {"task": {**task, "hosts": 50}}})


@pytest.fixture
def site():
    import uuid

    from app.main import app
    from tests.authkit import FakePostgrest, SigningKey, install, mint

    fake, key = FakePostgrest(), SigningKey()
    ids = {k: str(uuid.uuid4()) for k in ("ctx", "s", "v", "u", "t1", "t2", "m")}
    fake.tables.update({
        "academic_contexts": {ids["ctx"]: {"id": ids["ctx"], "is_active": True, "title": "IT"}},
        "subjects": {ids["s"]: {"id": ids["s"], "context_id": ids["ctx"], "name": "Networking", "position": 1,
                                "archived_at": None}},
        "syllabus_versions": {ids["v"]: {"id": ids["v"], "subject_id": ids["s"], "is_active": True}},
        "syllabus_units": {ids["u"]: {"id": ids["u"], "version_id": ids["v"], "number": 3, "title": "Network layer",
                                      "position": 1}},
        "syllabus_topics": {ids[k]: {"id": ids[k], "version_id": ids["v"], "unit_id": ids["u"], "parent_id": None,
                                     "title": title, "position": i}
                            for i, (k, title) in enumerate((("t1", "Switching"), ("t2", "Subnetting")))},
        "practice_questions": {}, "practice_answers": {}, "revision_cards": {}, "material_topic_mappings": {},
        "lab_experiments": {}, "material_pages": {}})
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key)}"}, "install": lambda: install(app, [key], fake), **ids}


def test_the_api_tells_the_reason_and_changes_it_after_a_lab_mistake(site) -> None:
    from fastapi.testclient import TestClient

    from app.main import app

    api, fake, reset = TestClient(app), site["fake"], site["install"]()
    try:
        def ask():
            r = api.get("/api/v1/gaps", params={"subject_id": site["s"]}, headers=site["h"])
            assert r.status_code == 200, r.text
            body = r.json()
            return body, {t["title"]: t for u in body["units"] for t in u["topics"]}

        body, topics = ask()
        assert body["counts"] == {"no_notes": 2} and body["next"] == site["t1"]
        fake.tables["material_topic_mappings"]["x"] = {"id": "x", "topic_id": site["t2"], "material_id": site["m"],
                                                       "status": "verified", "materials": {"deleted_at": None}}
        assert ask()[1]["Subnetting"]["reason"] == "not_practised"

        lab = {"lab_key": "subnet", "context_id": site["ctx"], "subject_id": site["s"], "topic_id": site["t2"],
               "kind": "question", "level": "easy", "help": "own", "checked_by": "server"}
        now = datetime.now(UTC)
        fake.tables["lab_experiments"]["1"] = {**lab, "id": "1", "correct": False, "result": {"mistake": "reserved"},
                                               "settings": {"hosts": 63, "answer": 26},
                                               "created_at": (now - timedelta(minutes=9)).isoformat()}
        body, topics = ask()
        assert topics["Subnetting"]["reason"] == "wrong" and topics["Subnetting"]["facts"]["mistake"] == "reserved"
        assert body["next"] == site["t2"]  # the known mistake comes before the topic without notes
        fake.tables["lab_experiments"]["2"] = {**lab, "id": "2", "correct": True, "result": {}, "settings": {"hosts": 50},
                                               "created_at": (now - timedelta(minutes=1)).isoformat()}
        body, topics = ask()
        assert topics["Subnetting"]["reason"] == "checking" and topics["Subnetting"]["check_from"]
        assert body["next"] == site["t1"]  # nothing to do for Subnetting until the later check
        assert body["alone"] == {"answers": 2, "right": 1}
        assert api.get("/api/v1/gaps", params={"subject_id": site["m"]}, headers=site["h"]).status_code == 404
    finally:
        reset()


def test_reported_questions_and_answers_given_with_help_do_not_make_a_topic_look_better(site) -> None:
    from fastapi.testclient import TestClient

    from app.main import app

    fake, api, reset = site["fake"], TestClient(app), site["install"]()
    try:
        day = datetime.now(UTC) - timedelta(days=1)
        for i, (help_, reported) in enumerate((("none", None), ("page", None), ("none", day.isoformat()))):
            q = f"q{i}"
            fake.tables["practice_questions"][q] = {"id": q, "context_id": site["ctx"], "subject_id": site["s"],
                                                    "topic_id": site["t2"], "type": "short", "level": "easy",
                                                    "difficulty": -1.5, "reported_at": reported}
            fake.tables["practice_answers"][q] = {"id": q, "question_id": q, "response": "x", "score": 1.0, "help": help_,
                                                  "correct": True, "graded_by": "auto", "graded_at": day.isoformat()}
        body = api.get("/api/v1/gaps", params={"subject_id": site["s"]}, headers=site["h"]).json()
        assert body["alone"] == {"answers": 1, "right": 1} and body["helped"] == {"answers": 1, "right": 1}
    finally:
        reset()
