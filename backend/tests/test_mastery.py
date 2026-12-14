"""21R mastery: knowledge tracing, what counts as evidence, the words, the features and the training script's rows."""

from __future__ import annotations

import asyncio
import math
from datetime import UTC, datetime, timedelta

import pytest

from app.mastery import bkt, features, model
from app.mastery import topic as tm
from app.practice import irt

NOW = datetime(2026, 12, 14, 9, tzinfo=UTC)
EASY, HARD = irt.prior("easy")[0], irt.prior("advanced")[0]


def run(coro):
    return asyncio.run(coro)


def q(qid: str, level: str = "moderate", kind: str = "single", topic: str | None = "t1") -> dict:
    return {"id": qid, "topic_id": topic, "type": kind, "level": level, "difficulty": irt.prior(level)[0],
            "data": {"options": [{"id": i} for i in "ABCD"]} if kind == "single" else {}}


def a(qid: str, score: float, hours: float = 0, response="A") -> dict:
    return {"id": f"a-{qid}-{hours}", "question_id": qid, "score": score, "response": response,
            "graded_at": (NOW - timedelta(days=30) + timedelta(hours=hours)).isoformat()}


# ----------------------------------------------------------------- knowledge tracing
def test_bkt_is_bayes_rule_with_the_published_parameters() -> None:
    p = bkt.params()
    assert not bkt.PARAMS_FILE.exists() and not p.trained  # until the training script has run on real data
    assert (p.known, p.learn, p.slip, p.guess) == (0.5, 0.1, 0.1, 0.1) and "not trained" in p.source
    middle = bkt.middle_difficulty()
    after = 0.5 * 0.9 / (0.5 * 0.9 + 0.5 * 0.1)
    assert bkt.update(0.5, bkt.Answer(1, middle), p) == pytest.approx(after + (1 - after) * 0.1)
    after = 0.5 * 0.1 / (0.5 * 0.1 + 0.5 * 0.9)
    assert bkt.update(0.5, bkt.Answer(0, middle), p) == pytest.approx(after + (1 - after) * 0.1)


def test_hard_questions_and_blind_hits_change_what_an_answer_is_worth() -> None:
    def one(score: float, b: float, chance: float = 0.0) -> float:
        return bkt.trace([bkt.Answer(score, b, chance)])[-1]

    assert one(1, HARD) > one(1, EASY)  # right on a hard one says more
    assert one(0, HARD) > one(0, EASY)  # wrong on a hard one says less
    assert one(1, EASY, 0.5) < one(1, EASY, 0.25) < one(1, EASY)  # a true or false question may be a guess
    assert one(0, EASY) < one(0.5, EASY) < one(1, EASY)  # partly right counts in part
    for b in (EASY, 0.0, HARD, 5.0, -5.0):
        for chance in (0.0, 0.25, 0.5):
            slip, guess = bkt.emission(b, chance, bkt.params())
            assert 0 < slip <= bkt.MAX_SLIP and 0 < guess <= bkt.MAX_GUESS and slip + guess < 1


def test_a_chance_and_the_known_scale_are_each_others_inverse() -> None:
    for known in (0.1, 0.5, 0.97):
        right = bkt.chance_right(known, 0.2, 0.25)
        assert bkt.known_from_chance(right, 0.2, 0.25) == pytest.approx(known)
    assert bkt.known_from_chance(0.0, 0, 0) == 0 and bkt.known_from_chance(1.0, 0, 0) == 1


# ----------------------------------------------------------------- what counts
def test_blank_answers_and_quick_repeats_are_no_evidence() -> None:
    rows = [a("q1", 0, 0), a("q1", 1, 1), a("q1", 1, 30), a("q2", 0, 2, response=""), a("q3", 0, 3, response=None),
            a("q4", 0, 4, response={}), a("q5", 1, 5, response=False), {**a("q6", 0), "score": None}]
    assert [(r["question_id"], r["score"]) for r in tm.counted(rows)] == [("q1", 0), ("q5", 1), ("q1", 1)]


def test_words_need_enough_answers_and_mastered_needs_hard_questions() -> None:
    def word(levels: list[str], scores: list[float]) -> str:
        qs = [q(f"q{i}", lv) for i, lv in enumerate(levels)]
        got = tm.build(qs, [a(f"q{i}", s, i) for i, s in enumerate(scores)])["t1"]
        assert got.answers == len(scores)
        return got.word

    assert word(["easy"] * 2, [1, 1]) == "few"
    assert word(["easy"] * 4, [0, 0, 0, 0]) == "not_yet"
    assert word(["moderate"] * 3, [1, 1, 1]) == "getting_there"  # three right answers are a good start, not proof
    assert word(["easy"] * 12, [1] * 12) == "confident"  # easy questions alone never prove mastery
    assert word(["easy"] * 4 + ["difficult", "advanced"], [1] * 6) == "mastered"
    assert word(["difficult"] * 6, [1, 1, 1, 1, 0, 0]) == "getting_there"  # two wrong in a row


def test_the_result_names_its_evidence_and_hides_the_number_when_there_is_too_little() -> None:
    got = tm.build([q("q1"), q("q2", "easy"), q("x", topic=None)], [a("q1", 1), a("q2", 0, 1), a("x", 1, 2)])
    assert set(got) == {"t1"}
    shown = got["t1"].public()
    assert shown["word"] == "few" and shown["score"] is None and shown["answers"] == 2 and shown["needed"] == 1
    assert shown["by_level"] == {"easy": {"answers": 1, "score": 0.0, "reached": False},
                                 "moderate": {"answers": 1, "score": 1.0, "reached": False}}
    assert got["t1"].next_level == "easy" and got["t1"].basis == "model"


def test_answers_on_a_subtopic_count_for_its_topic_too() -> None:
    got = tm.build([q("q1", topic="sub"), q("q2", topic="t1")], [a("q1", 1), a("q2", 1, 1)], parents={"sub": "t1"})
    assert got["sub"].answers == 1 and got["t1"].answers == 2


def test_recall_of_cards_is_mixed_in_but_never_more_than_a_third() -> None:
    assert tm.combine(0.9, 5, None, 0) == 0.9 and tm.combine(0.9, 5, 0.1, 2) == 0.9  # too few cards
    assert tm.combine(0.9, 4, 0.3, 40) == pytest.approx(0.7)
    assert tm.combine(0.9, 9, 0.3, 3) == pytest.approx(0.9 * 0.75 + 0.3 * 0.25)
    fading = tm.build([q(f"q{i}") for i in range(4)], [a(f"q{i}", 1, i) for i in range(4)], {"t1": [0.2, 0.3, 0.1]})
    fresh = tm.build([q(f"q{i}") for i in range(4)], [a(f"q{i}", 1, i) for i in range(4)])
    assert fading["t1"].score < fresh["t1"].score and fading["t1"].cards == 3 and fading["t1"].recall == 0.2


def test_topic_mastery_reads_only_this_course() -> None:
    class Db:
        asked: list = []

        async def select_all(self, table, params, cap=0):
            self.asked.append((table, params))
            if table == "practice_questions":
                return [q("q1", topic="sub")]
            if table == "practice_answers":
                return [a("q1", 1), a("other-course", 0, 1)]
            return [{"id": "c1", "topic_id": "sub", "state": 2, "stability": 10.0, "difficulty": 5.0,
                     "due": NOW.isoformat(), "last_review": (NOW - timedelta(days=10)).isoformat()}]

        async def select(self, table, params):
            assert table == "syllabus_topics" and params["id"] == "in.(sub)"
            return [{"id": "sub", "parent_id": "t1"}]

    db = Db()
    got = run(tm.topic_mastery(db, "ctx", "s1", now=NOW))
    assert got["t1"].answers == got["sub"].answers == 1 and got["t1"].cards == 1
    assert got["t1"].recall == pytest.approx(0.9, abs=0.01)  # FSRS: after `stability` days the chance is 90 %
    for table, params in db.asked:
        if table != "practice_answers":  # answers carry no course: they are matched through their questions
            assert params["context_id"] == "eq.ctx" and params["subject_id"] == "eq.s1"
    assert run(tm.topic_mastery(type("E", (), {"select_all": lambda *_, **__: _none(), "select": None})(), "c")) == {}


async def _none() -> list:
    return []


# ----------------------------------------------------------------- features shared with training
def test_features_have_one_order_and_work_without_history() -> None:
    target = bkt.Answer(0, 0.3, 0.25)
    first = features.row([], target, (0, 0.0))
    assert len(first) == len(features.FEATURES) and all(math.isfinite(x) for x in first)
    named = dict(zip(features.FEATURES, features.row(
        [bkt.Answer(0, -1.0), bkt.Answer(1, 0.5), bkt.Answer(1, 0.2)], target, (10, 0.7)), strict=True))
    assert named["share_right"] == pytest.approx(2 / 3) and named["right_streak"] == 2 and named["wrong_streak"] == 0
    assert named["hardest_right"] == 0.5 and named["target_chance"] == 0.25 and named["overall_share"] == 0.7
    assert named["recent_right"] > named["share_right"]  # newer answers weigh more
    assert named["bkt_next"] == pytest.approx(bkt.chance_right(named["bkt_known"], 0.3, 0.25))
    assert features.steps([bkt.Answer(1, 0.5), bkt.Answer(0, 0.1, 0.5)]) == [
        [1, 0.5, 0.0, 1.0, math.log1p(1)], [0, 0.1, 0.5, 0.5, math.log1p(2)]]


def test_without_a_shipped_model_bkt_is_used_and_says_so() -> None:
    model.shipped.cache_clear()
    known, source = model.known([bkt.Answer(1, 0.0)])
    assert known == bkt.trace([bkt.Answer(1, 0.0)])[-1] and source == bkt.params().source


def test_the_answers_of_one_test_count_in_the_order_they_were_given() -> None:
    from app.mastery import topic

    when = NOW.isoformat()  # a test is marked at one moment

    def row(n: int, score: float, answer_id: str) -> dict:
        return {"id": answer_id, "question_id": f"q{n}", "score": score, "response": "A", "graded_at": when,
                "answered_at": (NOW - timedelta(minutes=10 - n)).isoformat()}

    first_wrong = [row(1, 0, "z"), row(2, 1, "y"), row(3, 1, "x")]
    renamed = [{**r, "id": i} for r, i in zip(first_wrong, "abc", strict=True)]
    assert [x["question_id"] for x in topic.counted(first_wrong)] == ["q1", "q2", "q3"]
    questions = [q(f"q{n}") for n in (1, 2, 3)]
    one, two = (topic.build(questions, rows)["t1"] for rows in (first_wrong, renamed))
    assert one.score == two.score and one.wrong_in_a_row == 0  # the database's ids must not change the result
