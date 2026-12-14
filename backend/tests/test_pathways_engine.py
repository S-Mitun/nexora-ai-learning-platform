"""22R: the recommendation engine, the mastery interface and the exam planner (pure Python)."""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from app.pathways import engine, mastery, planner
from app.pathways.engine import Cards, NewFile, PlanToday, Signals, Topic
from app.pathways.planner import Done, PlanTopic, Request

TODAY = date(2026, 12, 14)  # a Monday


def answers(topic: str, scores: list[float], level: str = "moderate", start: int = 0):
    qs = [{"id": f"{topic}-{level}-{i + start}", "topic_id": topic, "level": level} for i in range(len(scores))]
    return qs, [{"question_id": q["id"], "score": s} for q, s in zip(qs, scores, strict=True)]


def knows(topic: str, *scores: float, level: str = "moderate"):
    return mastery.from_answers(*answers(topic, list(scores), level))[topic]


def topics(*rows, subject: str = "s1"):
    return {r[0]: Topic(id=r[0], title=r[0].upper(), subject_id=subject, subject="DS", place=i, total=len(rows),
                        status=r[1], needs=tuple(r[2]) if len(r) > 2 else ()) for i, r in enumerate(rows)}


def kinds(s: Signals, **kw):
    return [(x["kind"], x["topic_id"]) for x in engine.recommend(s, **kw)]


# ----------------------------------------------------------------- mastery
def test_mastery_is_the_latest_answer_of_each_question_with_its_count() -> None:
    questions, rows = answers("t1", [1, 0, 1])
    newest_first = [{"question_id": questions[1]["id"], "score": 1}, *rows]  # the second question was repeated: right now
    m = mastery.from_answers(questions, newest_first)["t1"]
    assert m.score == 1.0 and m.answers == 3 and m.basis == "practice" and m.word == "fair"  # too few for "strong"
    assert mastery.from_answers(questions, []) == {}  # no answers: no number
    assert knows("t1", 0, 0).word == "few"
    assert knows("t1", 0, 0, 1).word == "weak"
    assert knows("t1", 1, 1, 1, 1, 1).word == "strong"


def test_the_pathways_use_the_words_of_the_one_mastery_model() -> None:
    from app.mastery import topic as model

    said = {w: mastery.WORD[w] for w in model.WORDS}  # every word of the model has a translation
    assert said == {"few": "few", "not_yet": "weak", "getting_there": "fair", "confident": "strong", "mastered": "strong"}
    found = {"t1": model.TopicMastery("t1", score=0.2, answers=4, right=1.0,
                                      by_level={"easy": model.LevelResult(4, 0.25)})}
    m = mastery.from_model(found)["t1"]
    assert (m.word, m.basis, m.answers, m.by_level["easy"].score) == ("weak", "model", 4, 0.25)
    assert m.next_level == "easy"
    assert m.share == 0.25 and m.score == 0.2  # "25% right in 4 answers" is counted, never the model's estimate


def test_the_next_level_is_reached_by_evidence() -> None:
    assert knows("t", 1, 1, 1, 1, 1, level="easy").next_level == "moderate"
    assert knows("t", 1, 1, 1, 1, level="easy").next_level == "easy"  # four answers are not enough
    assert knows("t", 1, 1, 0, 0, 0, level="easy").next_level == "easy"


# ----------------------------------------------------------------- the engine
def test_no_signals_no_suggestions() -> None:
    assert engine.recommend(Signals(today=TODAY)) == []
    assert engine.recommend(Signals(today=TODAY, topics=topics(("a", "completed"), ("b", "completed")))) == []


def test_a_new_student_gets_the_first_topic_of_the_syllabus() -> None:
    got = engine.recommend(Signals(today=TODAY, topics=topics(("a", "not_started"), ("b", "not_started"))))
    assert [(x["kind"], x["topic_id"]) for x in got] == [("next_topic", "a")]
    assert got[0]["why"] == [{"key": "why_first", "params": {}}]
    assert got[0]["score"] == pytest.approx(sum(p["points"] for p in got[0]["parts"]), abs=0.2)


def test_a_weak_topic_says_the_real_numbers_and_comes_before_new_ones() -> None:
    s = Signals(today=TODAY, topics=topics(("a", "completed"), ("b", "not_started", ["a"]), ("c", "not_started")),
                mastery={"a": knows("a", 0, 0, 0, 1, 0)})
    got = engine.recommend(s)
    assert got[0]["kind"] == "practise_weak" and got[0]["topic_id"] == "a"
    assert got[0]["why"][0] == {"key": "why_weak", "params": {"pct": 20, "count": 5}}
    assert got[0]["why"][1] == {"key": "why_unlocks", "params": {"count": 1}}
    assert ("next_topic", "b") not in kinds(s)  # b needs a, and a is weak


def test_what_must_be_learned_first_comes_first() -> None:
    s = Signals(today=TODAY, topics=topics(("a", "not_started"), ("b", "in_progress", ["a"]), ("c", "not_started")))
    got = {x["kind"]: x for x in engine.recommend(s)}
    assert got["learn_first"]["topic_id"] == "a"
    assert got["learn_first"]["why"][0] == {"key": "why_needed_for", "params": {"topic": "B"}}
    assert got["continue_topic"]["topic_id"] == "b"


def test_done_or_dismissed_is_not_repeated_until_the_signal_changes() -> None:
    s = Signals(today=TODAY, topics=topics(("a", "completed"), ("b", "not_started"), ("c", "not_started")),
                mastery={"a": knows("a", 0, 0, 0)})
    first = engine.recommend(s)
    assert {x["key"] for x in first} == {"practise_weak:a:3", "next_topic:b:next"}
    s.hidden = {x["key"] for x in first}
    assert kinds(s) == [("next_topic", "c")]  # the topic after the dismissed one
    s.mastery = {"a": knows("a", 0, 0, 0, 0)}  # practised again and still weak: a new signal
    assert ("practise_weak", "a") in kinds(s)


def test_turning_down_the_prerequisite_frees_the_topic_after_it() -> None:
    s = Signals(today=TODAY, topics=topics(("a", "completed"), ("b", "not_started", ["a"])),
                mastery={"a": knows("a", 0, 0, 0)})
    assert kinds(s) == [("practise_weak", "a")]
    s.hidden = {"practise_weak:a:3"}
    assert kinds(s) == [("next_topic", "b")]


def test_the_exam_moves_its_subject_up_and_is_said() -> None:
    both = {**topics(("a", "not_started")), **{"x": Topic("x", "X", "s2", "Maths", 0, 1)}}
    s = Signals(today=TODAY, topics=both, exams={"s2": TODAY + timedelta(days=3)})
    got = engine.recommend(s)
    assert got[0]["topic_id"] == "x" and {"key": "why_exam", "params": {"count": 3}} in got[0]["why"]
    assert "exam" in {p["name"] for p in got[0]["parts"]} and "exam" not in {p["name"] for p in got[1]["parts"]}
    s.exams = {"s2": TODAY + timedelta(days=90)}
    assert "exam" not in {p["name"] for p in engine.recommend(s)[0]["parts"]}


def test_cards_files_plan_and_strong_topics_each_need_their_signal() -> None:
    s = Signals(today=TODAY, topics=topics(("a", "completed")), subjects={"s1": "DS"},
                mastery={"a": knows("a", 1, 1, 1, 1, 1, level="easy")}, cards={"s1": Cards(due=14, difficult=2)},
                files=[NewFile("m1", "Unit 1.pdf", 0, "s1"), NewFile("m2", "Unit 2.pdf", 2, "s1", "a", 4),
                       NewFile("m3", "Old.pdf", 2, "s1", "a", 1, opened=True)],
                plans=[PlanToday("p1", "End exam", "s1", 2, 1)])
    got = {x["kind"]: x for x in engine.recommend(s, limit=20)}
    assert got["revise_due"]["count"] == 14 and got["revise_difficult"]["why"][0]["params"] == {"count": 2}
    assert got["link_file"]["material_id"] == "m1" and got["link_file"]["why"][0]["key"] == "why_added_today"
    assert got["plan_today"]["why"] == [{"key": "why_plan_today", "params": {"count": 2}},
                                        {"key": "why_plan_missed", "params": {"count": 1}}]
    assert "stretch" not in got  # topic "a" already has a better suggestion: one per topic
    assert [x["level"] for x in engine.candidates(s) if x["kind"] == "stretch"] == ["moderate"]
    opened = [x for x in engine.candidates(s) if x["kind"] == "open_file"]
    assert [x["material_id"] for x in opened] == ["m2"] and opened[0]["page"] == 4


def test_one_suggestion_per_topic_three_of_a_kind_and_a_stable_order() -> None:
    many = topics(*[(f"t{i}", "in_progress") for i in range(6)])
    s = Signals(today=TODAY, topics=many, focus="s1", likes=frozenset({"reading"}))
    got = engine.recommend(s)
    assert len(got) == 3 and got == engine.recommend(s)
    assert {"focus", "preference"} <= {p["name"] for p in got[0]["parts"]}


# ----------------------------------------------------------------- the planner
def req(rows, days=10, daily=60, minutes=60, **kw) -> Request:
    return Request(topics=[PlanTopic(id=r[0], title=r[0].upper(), **(r[1] if len(r) > 1 else {})) for r in rows],
                   today=TODAY, exam=TODAY + timedelta(days=days), daily_minutes=daily, topic_minutes=minutes, **kw)


def by_day(plan):
    out: dict[str, list] = {}
    for t in plan["tasks"]:
        out.setdefault(t["day"], []).append((t["kind"], t["topic_id"], t["minutes"]))
    return out


def test_a_plan_studies_in_order_and_spaces_revision() -> None:
    plan = planner.make_plan(req([["a"], ["b"]], days=12, daily=90))
    s = plan["summary"]
    assert s["enough"] and s["left_out"] == [] and s["topics_planned"] == 2 and s["final_review"]
    revisions = [(t["topic_id"], t["reason"]["n"], (date.fromisoformat(t["day"]) - TODAY).days)
                 for t in plan["tasks"] if t["kind"] == "revise"]
    assert ("a", 1, 1) in revisions and ("a", 2, 3) in revisions and ("a", 3, 7) in revisions
    assert plan["tasks"][0]["kind"] == "study" and plan["tasks"][0]["topic_id"] == "a"
    assert plan["tasks"][-1]["day"] == (TODAY + timedelta(days=11)).isoformat()  # the day before the exam
    assert "final" in {t["kind"] for t in plan["tasks"] if t["day"] == plan["tasks"][-1]["day"]}


def test_no_day_is_over_full_and_days_off_stay_free() -> None:
    rows = [[f"t{i}"] for i in range(8)]
    r = req(rows, days=21, daily=50, minutes=70, days_off=frozenset({6}), off_dates=frozenset({date(2026, 12, 16)}))
    plan = planner.make_plan(r)
    assert all(sum(m for _, _, m in tasks) <= 50 for tasks in by_day(plan).values())
    used = {date.fromisoformat(d) for d in by_day(plan)}
    assert not any(d.weekday() == 6 for d in used) and date(2026, 12, 16) not in used and max(used) < r.exam
    split = [t for t in plan["tasks"] if t["topic_id"] == "t0" and t["kind"] == "study"]
    assert sum(t["minutes"] for t in split) == 70 and [t["part"] for t in split] == list(range(1, len(split) + 1))
    assert all(t["minutes"] >= 15 for t in plan["tasks"])
    assert plan == planner.make_plan(r)  # the same input gives the same plan


def test_a_topic_never_comes_before_what_it_needs() -> None:
    plan = planner.make_plan(req([["a", {"needs": ("c",)}], ["b"], ["c"]], days=15))
    first = [t["topic_id"] for t in plan["tasks"] if t["kind"] == "study"]
    assert first.index("c") < first.index("a") < first.index("b")


def test_prerequisite_rescue_pulls_in_topics_outside_the_chosen_units_and_weak_ones() -> None:
    rows = [["basics", {"wanted": False}], ["old", {"wanted": False, "status": "completed", "weak": True}],
            ["fine", {"wanted": False, "status": "completed"}], ["main", {"needs": ("basics", "old", "fine")}]]
    plan = planner.make_plan(req(rows, days=14))
    order = list(dict.fromkeys((t["kind"], t["topic_id"]) for t in plan["tasks"] if t["kind"] in ("study", "rescue")))
    assert order == [("rescue", "basics"), ("rescue", "old"), ("study", "main")]
    rescue = next(t for t in plan["tasks"] if t["topic_id"] == "old" and t["kind"] == "rescue")
    assert rescue["minutes"] == planner.RESCUE_MINUTES and rescue["reason"] == {"key": "rescue_weak", "topic": "MAIN"}
    assert [x["title"] for x in plan["summary"]["rescued"]] == ["BASICS", "OLD"]


def test_not_enough_time_is_said_and_names_what_is_left_out() -> None:
    rows = [["a"], ["b"], ["c"], ["d", {"needs": ()}], ["e"], ["f"]]
    plan = planner.make_plan(req(rows, days=4, daily=60))
    s = plan["summary"]
    assert not s["enough"] and s["left_out"] and s["minutes_needed"] > s["minutes_available"]
    assert [x["title"] for x in s["left_out"]][-1] == "F"  # from the end of the syllabus
    planned = {t["topic_id"] for t in plan["tasks"] if t["kind"] == "study"}
    assert planned and planned.isdisjoint({x["topic_id"] for x in s["left_out"]})
    assert s["extra_daily"] >= 15
    # a topic another planned topic needs is never the one left out
    needed = planner.make_plan(req([["a", {"needs": ("f",)}], ["b"], ["c"], ["f"]], days=3, daily=60))
    assert "F" not in [x["title"] for x in needed["summary"]["left_out"]]


def test_the_exam_is_today_or_every_day_is_off() -> None:
    today = planner.make_plan(req([["a"]], days=0))
    assert today["tasks"] == [] and not today["summary"]["enough"] and today["summary"]["days"] == 0
    assert [x["title"] for x in today["summary"]["left_out"]] == ["A"]


def test_everything_done_becomes_a_revision_plan_weak_topics_first() -> None:
    rows = [["a", {"status": "completed"}], ["b", {"status": "completed", "weak": True}]]
    plan = planner.make_plan(req(rows, days=6, daily=30))
    revise = [t for t in plan["tasks"] if t["kind"] == "revise"]
    assert [t["topic_id"] for t in revise] == ["b", "a"] and revise[0]["reason"]["key"] == "refresh_weak"
    assert plan["summary"]["enough"] and plan["summary"]["topics_planned"] == 0


def test_replanning_after_missed_days_keeps_what_was_ticked() -> None:
    tasks = [{"topic_id": "a", "kind": "study", "minutes": 60, "day": "2026-12-11", "done_on": date(2026, 12, 11)},
             {"topic_id": "a", "kind": "revise", "minutes": 15, "day": "2026-12-12", "done_on": date(2026, 12, 14)},
             {"topic_id": "b", "kind": "study", "minutes": 45, "day": "2026-12-12", "done_on": date(2026, 12, 12)},
             {"topic_id": "b", "kind": "study", "minutes": 15, "day": "2026-12-13", "done_on": None},
             {"topic_id": "c", "kind": "study", "minutes": 60, "day": "2026-12-13", "done_on": None},
             {"topic_id": None, "kind": "final", "minutes": 60, "day": "2026-12-20", "done_on": None}]
    done, used, missed = planner.already_done(tasks, TODAY)
    assert missed == 2 and used == 15
    assert done["a"] == Done(60, date(2026, 12, 11), 1, date(2026, 12, 14)) and done["b"].finished_on is None
    r = req([["a", {"status": "completed"}], ["b", {"status": "in_progress"}], ["c"]], days=10)
    r.done, r.used_today = done, used
    plan = planner.make_plan(r)
    assert plan["tasks"][0]["topic_id"] == "b" and plan["tasks"][0]["minutes"] == 15  # only what is left of it
    assert sum(m for _, _, m in by_day(plan)[TODAY.isoformat()]) <= 45  # today already has 15 minutes ticked
    second = next(t for t in plan["tasks"] if t["topic_id"] == "a" and t["kind"] == "revise")
    assert second["reason"]["n"] == 2 and second["day"] == "2026-12-16"  # 2 days after the first revision
    assert plan["summary"]["enough"]


def test_every_plan_keeps_its_promises() -> None:
    """Many different students (fixed seed): no day over the limit, nothing before what it needs, every topic is either
    planned in full or named as left out, and revisions never come on a day off or after the exam."""
    import random

    rng = random.Random(22)
    for _ in range(300):
        n = rng.randint(1, 18)
        rows = [PlanTopic(id=str(i), title=f"T{i}", status=rng.choice(["not_started"] * 3 + ["in_progress", "completed"]),
                          needs=tuple({str(rng.randrange(i)) for _ in range(rng.randint(0, 2))}) if i else (),
                          weak=rng.random() < 0.2, wanted=rng.random() < 0.8) for i in range(n)]
        r = Request(topics=rows, today=TODAY, exam=TODAY + timedelta(days=rng.randint(0, 40)),
                    daily_minutes=rng.choice([15, 20, 30, 45, 60, 90, 180]), topic_minutes=rng.choice([15, 25, 40, 60, 95, 120]),
                    days_off=frozenset(rng.sample(range(7), rng.randint(0, 5))), used_today=rng.choice([0, 0, 15, 60]))
        plan = planner.make_plan(r)
        s, by_id = plan["summary"], {t.id: t for t in rows}
        days = {d.isoformat() for d in planner.study_days(r)}
        assert all(t["day"] in days and t["minutes"] > 0 for t in plan["tasks"])
        for day, tasks in by_day(plan).items():
            room = r.daily_minutes - (min(r.used_today, r.daily_minutes) if day == TODAY.isoformat() else 0)
            assert sum(m for _, _, m in tasks) <= room
        study = [t for t in plan["tasks"] if t["kind"] in ("study", "rescue")]
        left = {x["topic_id"] for x in s["left_out"]}
        open_wanted = {t.id for t in rows if t.wanted and t.status != "completed"}
        planned = {t["topic_id"] for t in study}
        assert planned.isdisjoint(left) and open_wanted <= planned | left
        assert s["enough"] == (not left)
        last = {i: max(k for k, t in enumerate(study) if t["topic_id"] == i) for i in planned}
        first = {i: min(k for k, t in enumerate(study) if t["topic_id"] == i) for i in planned}
        for i in planned:
            assert sum(t["minutes"] for t in study if t["topic_id"] == i) >= planner._minutes(by_id[i], r) - 5
            for need in by_id[i].needs:
                if need in planned:
                    assert last[need] < first[i]
                else:
                    assert by_id[need].status == "completed"  # known already, so it needs no place in the plan
