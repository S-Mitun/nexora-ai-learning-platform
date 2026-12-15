"""17R Virtual Labs: the safe maths language, LabSpec checks and the labs API."""

from __future__ import annotations

import copy
import json
import math
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.labs import design as design_mod
from app.labs import expr, spec
from app.main import app
from app.practice import generate as practice_gen
from app.providers.base import LLMResult, ProviderError
from tests.authkit import FakePostgrest, SigningKey, install, mint

api = TestClient(app)
ENGINE = Path(__file__).resolve().parents[2] / "frontend" / "src" / "features" / "labs" / "engine"
CASES = json.loads((ENGINE / "exprCases.json").read_text(encoding="utf-8"))
SPECS = json.loads((ENGINE / "specCases.json").read_text(encoding="utf-8"))


# ----------------------------------------------------------------- the maths language (shared cases)
@pytest.mark.parametrize("case", CASES["value"], ids=lambda c: c["x"])
def test_expression_values(case) -> None:
    got = expr.calculate(case["x"], case.get("values"))
    assert math.isclose(got, case["value"], rel_tol=1e-12, abs_tol=1e-12)


@pytest.mark.parametrize("case", CASES["error"], ids=lambda c: c["x"] or "(empty)")
def test_expression_errors(case) -> None:
    with pytest.raises(expr.ExprError) as err:
        expr.calculate(case["x"], case.get("values"))
    assert err.value.code == case["code"]


def test_expression_names_and_limits() -> None:
    for case in CASES["names"]:
        assert sorted(expr.names(expr.parse(case["x"]))) == case["names"]
    for text in ("1" + "+1" * 250, "(" * 60 + "1" + ")" * 60, "-" * 60 + "1"):
        with pytest.raises(expr.ExprError) as err:
            expr.parse(text)
        assert err.value.code == "too_long"


# ----------------------------------------------------------------- LabSpec (shared cases)
def changed(case: dict) -> dict:
    raw = copy.deepcopy(SPECS["valid"][0])
    for key in case.get("drop", []):
        del raw[key]
    for path, value in case.get("set", {}).items():
        *parents, last = path.split(".")
        at = raw
        for p in parents:
            at = at[int(p)] if isinstance(at, list) else at[p]
        at[int(last) if isinstance(at, list) else last] = value
    return raw


@pytest.mark.parametrize("raw", SPECS["valid"], ids=lambda r: r["title"])
def test_good_specs_are_read_and_computed(raw) -> None:
    spec.check_numbers(spec.read(raw))


@pytest.mark.parametrize("case", SPECS["invalid"], ids=lambda c: c["why"])
def test_bad_specs_are_refused(case) -> None:
    with pytest.raises(spec.SpecError):
        spec.read(changed(case))


def test_the_engine_recomputes_every_number() -> None:
    lab = spec.read(SPECS["valid"][0])
    out = spec.compute(lab, {"u": 20, "a": 45})
    assert out["R"] == pytest.approx(20**2 * math.sin(math.radians(90)) / 9.8)
    truth = spec.truth(lab, lab.predict[0])
    assert truth["change"] == "up" and truth["after"] == pytest.approx(4 * truth["before"])


@pytest.mark.parametrize(("change", "message"), [
    ({"examples.0.expected": 55}, "page says 55"),  # a wrong formula, or a misread page
    ({"outputs.0.expr": "2*u/0"}, "no value inside the range"),
    ({"outputs.0.expr": "sqrt(u - 10)"}, "no value inside the range"),
    ({"outputs.1.expr": "0*u + 5", "examples": []}, "never changes"),
    ({"plot.x.end": "0"}, "no range"),
    ({"plot.series.0.expr": "sqrt(0.5 - t)"}, "mostly empty"),
])
def test_a_lab_that_does_not_compute_is_refused(change, message) -> None:
    with pytest.raises(spec.SpecError, match=message):
        spec.check_numbers(spec.read(changed({"set": change})))


# ----------------------------------------------------------------- the API
@pytest.fixture
def site():
    key, fake = SigningKey(), FakePostgrest()
    user, ctx, other, s1, s2, v1, u1, t1 = (str(uuid.uuid4()) for _ in range(8))
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True, "title": "CBSE Class 11"},
                                        other: {"id": other, "is_active": False, "title": "GATE"}}
    fake.tables["subjects"] = {s1: {"id": s1, "context_id": ctx, "name": "Physics"},
                               s2: {"id": s2, "context_id": ctx, "name": "Chemistry"}}
    fake.tables["syllabus_versions"] = {v1: {"id": v1, "subject_id": s1, "is_active": True}}
    fake.tables["syllabus_units"] = {u1: {"id": u1, "version_id": v1, "number": 1, "title": "Motion"}}
    fake.tables["syllabus_topics"] = {t1: {"id": t1, "version_id": v1, "unit_id": u1, "title": "Projectile motion",
                                           "syllabus_versions": {"subject_id": s1}}}
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=user)}"}, "ctx": ctx, "other": other,
           "s1": s1, "s2": s2, "t1": t1}
    reset()


def experiment(**kw) -> dict:
    return {"lab_key": "projectile", "title": "Range when the speed doubles", "level": "moderate",
            "settings": {"u": 10, "a": 45}, "prediction": {"output": "R", "choice": "up"},
            "result": {"before": 10.2, "after": 40.8}, "correct": True, **kw}


def test_the_notebook_saves_lists_edits_and_deletes(site) -> None:
    h = site["h"]
    r = api.post("/api/v1/labs/experiments", json=experiment(topic_id=site["t1"]), headers=h)
    assert r.status_code == 201, r.text
    saved = r.json()["experiment"]
    assert saved["subject_id"] == site["s1"] and saved["checked_by"] == "browser" and saved["correct"] is True
    api.post("/api/v1/labs/experiments", json=experiment(kind="question", help="own", correct=False), headers=h)
    everything = api.get("/api/v1/labs/experiments", headers=h).json()["experiments"]
    assert len(everything) == 2
    only = api.get(f"/api/v1/labs/experiments?subject_id={site['s1']}", headers=h).json()["experiments"]
    assert [e["id"] for e in only] == [saved["id"]]
    edited = api.patch(f"/api/v1/labs/experiments/{saved['id']}", json={"explanation": "Range grows with speed squared."},
                       headers=h).json()["experiment"]
    assert edited["explanation"].startswith("Range grows") and edited["title"] == saved["title"]
    res = api.get("/api/v1/labs/results", headers=h).json()
    assert res["saved"] == 2 and res["predictions"] == {"total": 1, "right": 1}
    assert res["questions"] == {"total": 1, "right": 0} and res["labs"][0]["lab_key"] == "projectile"
    assert api.delete(f"/api/v1/labs/experiments/{saved['id']}", headers=h).status_code == 204
    assert api.patch(f"/api/v1/labs/experiments/{saved['id']}", json={"title": "x"}, headers=h).status_code == 404
    kinds = [e["event_type"] for e in site["fake"].tables["learning_events"].values()]
    assert kinds == ["lab.experiment_saved", "lab.question_answered"]
    assert [e["event"] for e in site["fake"].tables["lab_events"].values()] == ["saved", "answered"]


def test_bad_experiments_are_refused(site) -> None:
    h = site["h"]
    for body in (experiment(lab_key="../x"), experiment(title=""), experiment(level="expert"),
                 experiment(settings={"x": "a" * 5000}), experiment(user_id=str(uuid.uuid4())),
                 experiment(result={"x": list(range(5000))})):
        assert api.post("/api/v1/labs/experiments", json=body, headers=h).status_code == 422
    wrong = api.post("/api/v1/labs/experiments", json=experiment(topic_id=site["t1"], subject_id=site["s2"]), headers=h)
    assert wrong.status_code == 422 and wrong.json()["error"]["code"] == "WRONG_SUBJECT"
    assert api.post("/api/v1/labs/experiments", json=experiment()).status_code == 401


def design(site, **kw) -> dict:
    row = {"id": str(uuid.uuid4()), "context_id": site["ctx"], "subject_id": site["s1"], "topic_id": site["t1"],
           "level": "moderate", "language": "en", "outcome": "model", "title": "Range", "reason": None,
           "spec": SPECS["valid"][0], "sources": [], "grounding": "material", "level_match": "exact", **kw}
    site["fake"].tables.setdefault("topic_labs", {})[row["id"]] = row
    return row


def test_a_prediction_in_a_designed_lab_is_marked_by_the_server(site) -> None:
    lab = design(site)
    asked = {"param": "u", "start": 10, "end": 20, "output": "R", "choice": "down"}
    r = api.post("/api/v1/labs/experiments", headers=site["h"], json=experiment(
        lab_key="projectile", topic_lab_id=lab["id"], prediction=asked, correct=True, result={"after": 1}))
    got = r.json()["experiment"]  # the browser said "correct": the engine here says no
    assert got["correct"] is False and got["checked_by"] == "server" and got["result"]["change"] == "up"
    assert got["lab_key"] == "topic_lab" and got["topic_id"] == site["t1"] and got["result"]["after"] == pytest.approx(40.816, abs=1e-3)
    other = api.post("/api/v1/labs/experiments", headers=site["h"], json=experiment(  # the student moved the angle too
        topic_lab_id=lab["id"], prediction={**asked, "values": {"u": 10, "a": 30}, "choice": "up"})).json()["experiment"]
    assert other["correct"] is True and other["result"]["after"] == pytest.approx(400 * math.sin(math.radians(60)) / 9.8)
    for change in ({"param": "zz"}, {"end": 5000}, {"output": "Q"}, {"values": {"a": 500}}, {"values": {"zz": 1}},
                   {"values": {"a": "x"}}, {"values": [1]}):
        bad = api.post("/api/v1/labs/experiments", headers=site["h"],
                       json=experiment(topic_lab_id=lab["id"], prediction={**asked, **change}))
        assert bad.status_code == 422 and bad.json()["error"]["code"] == "BAD_PREDICTION"
    elsewhere = design(site, context_id=site["other"])
    assert api.post("/api/v1/labs/experiments", headers=site["h"],
                    json=experiment(topic_lab_id=elsewhere["id"])).json()["error"]["code"] == "WRONG_CONTEXT"


def test_opening_a_lab_is_noted(site) -> None:
    r = api.post("/api/v1/labs/events", json={"lab_key": "pendulum", "event": "opened", "level": "easy"},
                 headers=site["h"])
    assert r.status_code == 204
    row = next(iter(site["fake"].tables["lab_events"].values()))
    assert row["lab_key"] == "pendulum" and row["event"] == "opened" and row["context_id"] == site["ctx"]
    assert api.post("/api/v1/labs/events", json={"lab_key": "pendulum", "event": "designed"},
                    headers=site["h"]).status_code == 422


# ----------------------------------------------------------------- the AI lab designer
PAGE = ("A projectile is thrown with a starting speed at an angle to the ground. The time of flight of a projectile is "
        "T = 2u sin a / g, where g = 9.8 m/s2. The horizontal range of a projectile is the horizontal speed multiplied "
        "by the time of flight, R = u cos a x T. Find the part of the speed that points up first. Gravity takes the "
        "upward speed away during the time of flight. For example, a ball thrown at 20 m/s and 45 degrees lands 40.8 m "
        "away.")
SOURCES = [{"ref": "S1", "kind": "material", "text": PAGE, "material_id": "m1", "title": "Physics book",
            "page_from": 42, "page_to": 42, "chunk_ids": ["ch1"]}]
EVIDENCE = [{"output": "T", "source": "S1", "quote": "The time of flight of a projectile is T = 2u sin a / g"},
            {"output": "R", "source": "S1", "quote": "the horizontal speed multiplied by the time of flight"}]


def plan_form(fits: str = "model", evidence=None, **kw) -> dict:
    lab = copy.deepcopy(SPECS["valid"][0]) | {"learn": ["How speed and angle set the range."],
                                              "observe": ["Watch the range when the angle passes 45 degrees."]}
    lab.pop("level")
    return {"fits": fits, "reason": "It has a formula.", "lab": lab | kw, "evidence": EVIDENCE if evidence is None else evidence}


TEXTS = {"S1": PAGE}


def test_a_grounded_plan_becomes_a_lab() -> None:
    lab = design_mod.ground(plan_form(), level="moderate", texts=TEXTS)
    assert lab.kind == "model" and lab.level == "moderate" and lab.outputs[0].cite == "S1"
    assert lab.examples[0].expected == 40.8  # on the page, and our engine agrees


@pytest.mark.parametrize(("form", "why"), [
    (plan_form(evidence=[]), "no sentence of the sources"),
    (plan_form(evidence=[{**EVIDENCE[0], "quote": "The time of flight is always three seconds long"}, EVIDENCE[1]]),
     "no sentence of the sources"),
    (plan_form(evidence=[{**EVIDENCE[0], "source": "S9"}, EVIDENCE[1]]), "no sentence of the sources"),
    (plan_form(steps=[{"title": "Guess", "text": "Dragons carry the ball through purple clouds.", "cite": "S1"}] * 2),
     "is not what S1 says"),
    (plan_form(steps=[{"title": "Split", "text": "Find the part of the speed that points up.", "cite": None}] * 2),
     "has no source"),
    (plan_form(steps=[{"title": "Time", "text": "Gravity takes the upward speed away in 77 seconds.", "cite": "S1"}] * 2),
     "number that is not in the sources"),
    (plan_form(learn=["It always flies 333 m."]), "not in the sources"),
    (plan_form(outputs=[{"key": "T", "label": "Time", "expr": "import os"}]), "formula not understood"),
    (plan_form(code="alert(1)"), "not permitted"),
    (plan_form(diagram={"kind": "flow", "nodes": [{"id": "up", "label": "Unicorn"}, {"id": "t", "label": "Time"}]}),
     "not in the sources"),
    ({"fits": "model", "lab": "hello"}, "missing"),
])
def test_plans_the_pages_do_not_support_are_refused(form, why) -> None:
    with pytest.raises(spec.SpecError, match=why):
        design_mod.ground(form, level="easy", texts=TEXTS)


def test_a_wrong_formula_is_caught_by_the_example_on_the_page() -> None:
    wrong = copy.deepcopy(SPECS["valid"][0]["outputs"])
    wrong[0]["expr"] = "u*sin(rad(a))/9.8"  # the 2 is missing
    with pytest.raises(spec.SpecError, match="page says 40.8"):
        design_mod.ground(plan_form(outputs=wrong), level="easy", texts=TEXTS)
    # an "example" whose number is not on the page is not evidence of anything: it is left out, not believed
    made_up = plan_form(examples=[{"values": {"u": 20, "a": 45}, "output": "R", "expected": 55, "cite": "S1"}])
    assert design_mod.ground(made_up, level="easy", texts=TEXTS).examples == []


def test_dashes_go_and_numbers_are_read() -> None:
    lab = design_mod.ground(plan_form(title="Range \u2014 and time", learn=["Speed \u2013 and angle."]), level="easy", texts=TEXTS)
    assert lab.title == "Range, and time" and lab.learn == ["Speed, and angle."]
    assert design_mod.numbers("1,200 m at 9.8 m/s2, x2 and 3,5") == {1200.0, 9.8, 3.5}


class PlanLLM:
    def __init__(self, *replies) -> None:
        self.replies, self.calls = list(replies), []

    async def complete(self, messages, **kw):
        self.calls.append(messages)
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return LLMResult(text=reply if isinstance(reply, str) else json.dumps(reply), model="m", provider="p")


class Guard:
    violation, category = False, "x"

    async def moderate(self, text, model=None):
        return self


class Translator:
    def __init__(self, drop: int = 0) -> None:
        self.drop = drop

    async def translate_long(self, text, source, target):
        lines = [f"த {line}" for line in text.split("\n")]
        return "\n".join(lines[: len(lines) - self.drop])


@pytest.fixture
def designer(site, monkeypatch):
    llm = PlanLLM()
    site["llm"], site["sarvam"] = llm, None

    async def gather(db, **kw):
        site["asked"] = kw
        if site.get("thin"):
            raise practice_gen.NotEnoughMaterial("x")
        return {"sources": copy.deepcopy(SOURCES), "hits": [{"chunk_id": "ch1", "kind": "book"}], "grounding": "material",
                "level_match": "exact"}

    monkeypatch.setattr("app.api.v1.labs.practice_gen.gather_sources", gather)
    monkeypatch.setattr("app.api.v1.labs.get_practice_llm", lambda: llm)
    monkeypatch.setattr("app.api.v1.labs.get_groq_services", lambda: Guard())
    monkeypatch.setattr("app.api.v1.labs.get_sarvam", lambda: site["sarvam"])
    return site


def ask(site, **kw):
    return api.post("/api/v1/labs/designs", json={"topic_id": site["t1"], **kw}, headers=site["h"])


def test_a_lab_is_designed_saved_listed_and_replaced(designer) -> None:
    site = designer
    site["llm"].replies = [plan_form(), plan_form(title="Second try")]
    r = ask(site, level="moderate")
    assert r.status_code == 201, r.text
    made = r.json()["design"]
    assert made["outcome"] == "model" and made["spec"]["outputs"][0]["cite"] == "S1" and made["grounding"] == "material"
    assert made["sources"][0]["material_id"] == "m1" and made["sources"][0]["page_from"] == 42
    assert site["asked"]["level"] == "moderate" and site["asked"]["about"] == "Projectile motion: Physics"
    system, user = site["llm"].calls[0][0].content, site["llm"].calls[0][1].content
    assert '<source id="S1"' in user and "MODERATE" in system and "never" in system.lower()
    spec.check_numbers(spec.read(made["spec"]))  # what was saved still computes

    again = ask(site, level="moderate").json()["design"]
    assert again["id"] == made["id"] and again["title"] == "Second try"
    rows = api.get(f"/api/v1/labs/designs?topic_id={site['t1']}", headers=site["h"]).json()["designs"]
    assert [d["title"] for d in rows] == ["Second try"]
    assert api.get(f"/api/v1/labs/designs/{made['id']}", headers=site["h"]).json()["design"]["spec"]["title"] == "Second try"
    assert api.delete(f"/api/v1/labs/designs/{made['id']}", headers=site["h"]).status_code == 204
    assert api.get(f"/api/v1/labs/designs/{made['id']}", headers=site["h"]).status_code == 404
    assert [e["event"] for e in site["fake"].tables["lab_events"].values()] == ["designed", "designed"]


def test_no_fit_is_said_plainly_and_kept(designer) -> None:
    designer["llm"].replies = [{"fits": "none", "reason": "The pages tell a story \u2014 there is no rule to try."}]
    made = ask(designer).json()["design"]
    assert made["outcome"] == "none" and made["spec"] is None
    assert made["reason"] == "The pages tell a story, there is no rule to try."
    assert not designer["fake"].tables.get("learning_events")  # nothing was made, so nothing is celebrated


def test_the_ai_is_told_why_and_gets_one_more_try(designer) -> None:
    bad = plan_form(outputs=[{"key": "T", "label": "Time", "expr": "2*u/0"}], plot=None, examples=[], predict=[],
                    steps=[{"title": "Split", "text": "Find the part of the speed that points up.", "cite": "S1"}] * 2)
    designer["llm"].replies = [bad, plan_form()]
    assert ask(designer).status_code == 201
    assert "no value inside the range" in designer["llm"].calls[1][-1].content
    designer["llm"].replies = ["not json", bad]
    refused = ask(designer, level="easy")
    assert refused.status_code == 422 and refused.json()["error"]["code"] == "LAB_NOT_CHECKED"
    assert len(designer["fake"].tables["topic_labs"]) == 1  # a refused plan is never saved


def test_a_process_has_steps_and_no_numbers(designer) -> None:
    form = {"fits": "process", "reason": "Stages.", "evidence": [], "lab": {
        "title": "A throw, stage by stage", "learn": ["The order of a throw."], "observe": ["What gravity does."],
        "params": [], "plot": None,
        "steps": [{"title": "Throw", "text": "A projectile is thrown at an angle to the ground.", "cite": "S1", "nodes": ["a"]},
                  {"title": "Slow", "text": "Gravity takes the upward speed away.", "cite": "S1", "nodes": ["b"]}],
        "diagram": {"kind": "flow", "nodes": [{"id": "a", "label": "Thrown"}, {"id": "b", "label": "Upward speed"}],
                    "edges": [{"source": "a", "target": "b"}]}}}
    designer["llm"].replies = [form]
    made = ask(designer, level="easy").json()["design"]
    assert made["outcome"] == "process" and made["spec"]["params"] == []


def test_tamil_words_keep_the_formulas(designer) -> None:
    designer["sarvam"] = Translator()
    designer["llm"].replies = [plan_form()]
    made = ask(designer, language="ta").json()["design"]
    assert made["language"] == "ta" and made["spec"]["title"].startswith("த ")
    assert made["spec"]["outputs"][0]["expr"] == "2*u*sin(rad(a))/9.8" and made["spec"]["params"][0]["unit"] == "m/s"
    designer["sarvam"] = Translator(drop=1)  # a line went missing: labels could be mixed up, so English stays
    designer["llm"].replies = [plan_form()]
    kept = ask(designer, language="ta", level="easy").json()["design"]
    assert kept["language"] == "en" and kept["spec"]["title"] == "Range of a projectile"


def test_designer_errors_are_plain(designer) -> None:
    designer["llm"].replies = [ProviderError("p", "busy"), ProviderError("p", "busy")]
    assert ask(designer).json()["error"]["code"] == "AI_BUSY"
    designer["thin"] = True
    assert ask(designer).json()["error"]["code"] == "NOT_ENOUGH_MATERIAL"
    assert api.post("/api/v1/labs/designs", json={"topic_id": str(uuid.uuid4())}, headers=designer["h"]).status_code == 404
    for i in range(30):
        designer["fake"].tables["lab_events"][f"x{i}"] = {"context_id": designer["ctx"], "event": "designed",
                                                          "occurred_at": "2999-01-01T00:00:00+00:00"}
    assert ask(designer).json()["error"]["code"] == "DAILY_LIMIT"


def test_a_hub_also_lists_the_experiments_in_no_subject(site) -> None:
    """Fix round 1: an experiment saved from All labs or a direct link has no subject; the Labs hub still shows it."""
    h = site["h"]
    for subject in (site["s1"], None, site["s2"]):
        r = api.post("/api/v1/labs/experiments", json=experiment(**({"subject_id": subject} if subject else {})),
                     headers=h)
        assert r.status_code == 201, r.text

    def subjects(**params):
        rows = api.get("/api/v1/labs/experiments", params=params, headers=h).json()["experiments"]
        return sorted(str(r["subject_id"]) for r in rows)

    assert subjects(subject_id=site["s1"]) == [site["s1"]]
    assert subjects(subject_id=site["s1"], unfiled="true") == sorted([site["s1"], "None"])
    assert api.get("/api/v1/labs/results", params={"subject_id": site["s1"]}, headers=h).json()["saved"] == 1
    assert api.get("/api/v1/labs/results", params={"subject_id": site["s1"], "unfiled": "true"},
                   headers=h).json()["saved"] == 2
