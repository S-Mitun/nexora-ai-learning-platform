"""18R Explore: the digit network's files, comparisons proved cell by cell, topic diagrams, saved visuals, the API."""

from __future__ import annotations

import asyncio
import copy
import json
import re
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.practice import generate as practice_gen
from app.providers.base import LLMResult, ProviderError
from app.visuals import compare, diagram, digits
from tests.authkit import FakePostgrest, SigningKey, install, mint

api = TestClient(app)
run = asyncio.run
ROOT = Path(__file__).resolve().parents[2]


# ----------------------------------------------------------------- the digit network
CARD = {"test_accuracy": 0.9852, "test_digits": 10000, "learned_from": 54001, "epochs": 7, "data": "MNIST",
        "license": "MIT", "source": "https://huggingface.co/datasets/ylecun/mnist", "version": "20261214"}
TINY = {"format": 1, "height": 3, "width": 3, "mean": 0.0, "std": 1.0, "classes": ["0", "1"], "card": CARD, "layers": [
    {"type": "conv", "in": 1, "out": 1, "size": 2, "w": [1, 1, 1, 1], "b": [-1]}, {"type": "relu"},
    {"type": "pool", "size": 2}, {"type": "flatten"}, {"type": "dense", "in": 1, "out": 2, "w": [-1, 1], "b": [1, 0]}]}
DIGITS = {"digits": [{"index": 3, "label": 1, "pixels": [255, 255, 0, 255, 255, 0, 0, 0, 0], "shares": [0.1, 0.9]}]}


def put(folder: Path, model=TINY, shown=DIGITS) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "model.json").write_text(json.dumps(model), encoding="utf-8")
    (folder / "digits.json").write_text(json.dumps(shown), encoding="utf-8")
    return folder


def test_no_files_is_an_honest_answer(tmp_path) -> None:
    assert digits.load(tmp_path) == {"installed": False, "reason": "missing"}


def test_a_network_that_fits_is_handed_over_without_the_answers(tmp_path) -> None:
    got = digits.load(put(tmp_path / "a"))
    assert got["installed"] and got["card"]["epochs"] == 7 and "card" not in got["model"]
    assert got["model"]["layers"][0]["in"] == 1  # the names the browser reads
    assert got["digits"] == [{"index": 3, "label": 1, "pixels": DIGITS["digits"][0]["pixels"]}]


@pytest.mark.parametrize("change", [
    lambda m, d: m["layers"][0]["w"].pop(), lambda m, d: m["layers"][4].update({"in": 4}),
    lambda m, d: m.update(classes=["0", "1", "2"]), lambda m, d: m.update(format=2),
    lambda m, d: m["layers"].append({"type": "script"}), lambda m, d: d["digits"][0]["pixels"].pop(),
    lambda m, d: d["digits"][0].update(label=7), lambda m, d: m["card"].update(source="javascript:alert(1)"),
    lambda m, d: m["layers"][0].update(w=[float("nan")] * 4),
])
def test_files_that_do_not_fit_are_never_sent(tmp_path, change) -> None:
    model, shown = copy.deepcopy(TINY), copy.deepcopy(DIGITS)
    change(model, shown)
    assert digits.load(put(tmp_path / uuid.uuid4().hex, model, shown)) == {"installed": False, "reason": "broken"}


def test_the_files_the_training_script_writes_are_the_ones_read_here() -> None:
    script = (ROOT / "ml/visual_cnn/train.py").read_text(encoding="utf-8")
    assert "models/visual_cnn" in script and "model.json" in script and "digits.json" in script
    report = json.loads((ROOT / "ml/visual_cnn/report.json").read_text(encoding="utf-8"))
    assert len(report["learning_curve"]) >= 5 and all("val_loss" in e for e in report["learning_curve"])
    assert report["beats_baseline"] and report["test"]["accuracy"] > report["baseline"]["test_accuracy"]
    assert "trial" not in report


# ----------------------------------------------------------------- comparisons: one cell
RAM = ("RAM is volatile memory: its contents are lost when the power is off. RAM holds the programs that are running. "
       "A typical read from RAM takes about 60 nanoseconds.")
ROM = "ROM is non-volatile memory, so it keeps its contents without power. ROM stores the start-up program."
SRC = {"S1": {"ref": "S1", "title": "Memory", "text": RAM, "material_id": "m1", "page_from": 4, "page_to": 4,
              "chunk_ids": ["c1"]},
       "S2": {"ref": "S2", "kind": "open", "title": "Read-only memory", "text": ROM, "chunk_ids": ["u"],
              "url": "https://en.wikipedia.org/wiki/Read-only_memory", "license": "CC BY-SA 4.0"}}


def cell(**kw) -> dict:
    return {"text": "Volatile: contents are lost when the power is off",
            "evidence": "its contents are lost when the power is off", "source": "S1", **kw}


def test_a_proved_cell_keeps_its_words_and_its_source() -> None:
    got = compare.clean_cell(cell(evidence="RAM is volatile memory: its contents are lost when the power is off"),
                             name="RAM", other="ROM", sources=SRC)
    assert got["sure"] and got["ref"] == "S1" and got["origin"] == "material"
    assert not compare.clean_cell(cell(), name="RAM", other="ROM", sources=SRC)["sure"]  # the quote does not say RAM
    assert compare.clean_cell(None, name="RAM", other="ROM", sources=SRC) is None
    assert compare.clean_cell(cell(text=""), name="RAM", other="ROM", sources=SRC) is None


@pytest.mark.parametrize(("raw", "name", "reason"), [
    (cell(evidence="RAM was invented in a garage by two friends"), "RAM", "evidence not in the source"),
    (cell(source="S9"), "RAM", "unknown source"),
    (cell(), "SSD drive", "something else"),  # S1 never speaks of an SSD
    (cell(text="Magnetic platters spinning under a moving head"), "RAM", "not supported"),
    (cell(text="Read from RAM takes about 6 nanoseconds"), "RAM", "a number that is not in the source"),
    (cell(text="According to the passage it is volatile"), "RAM", "talks about the sources"),
    (cell(text="volatile " * 60), "RAM", "too long"), ("RAM is fast", "RAM", "not an object"),
])
def test_a_cell_that_is_not_proved_is_refused(raw, name, reason) -> None:
    with pytest.raises(compare.Rejected, match=reason):
        compare.clean_cell(raw, name=name, other="ROM", sources=SRC)


def test_names_are_found_in_singular_and_plural_but_not_inside_other_words() -> None:
    assert compare.mentions("stacks", "A stack is a list.") and compare.mentions("C", "The C language")
    assert not compare.mentions("RAM", "a program") and not compare.mentions("circuit switching", "circuit breaker")
    assert compare.mentions("நினைவகம்", "நினைவகம் என்பது")


# ----------------------------------------------------------------- comparisons: the whole table
class LLM:
    def __init__(self, *replies) -> None:
        self.replies, self.calls = list(replies), []

    async def complete(self, messages, **kw):
        self.calls.append(messages)
        reply = self.replies.pop(0) if self.replies else {}
        if isinstance(reply, Exception):
            raise reply
        return LLMResult(text=reply if isinstance(reply, str) else json.dumps(reply), model="m", provider="p")


class Guard:
    configured = True
    reasoning_model = "judge"
    tools_model = None

    def __init__(self, wrong: tuple[str, ...] = (), busy=False, violation=False) -> None:
        self.wrong, self.busy, self.violation, self.category = wrong, busy, violation, "x"
        self.asked: list[str] = []

    async def moderate(self, text, model=None):
        return self

    async def injection_score(self, text):
        return 0.0

    async def chat_json(self, model, system, prompt, **kw):
        if self.busy:
            raise ProviderError("groq", "per day limit", retryable=False)
        self.asked.append(prompt)
        out = []
        for part in prompt.split("ID: ")[1:]:
            number, claim = part.split("\n", 1)[0], part.split("CLAIM: ", 1)[1].split("\nPASSAGE", 1)[0]
            out.append({"id": number, "supported": not any(w in claim for w in self.wrong)})
        return {"verdicts": out}


class Translator:
    async def translate(self, text, source, target):
        return f"[{target}] {text}"


TABLE = {"rows": [
    {"aspect": "Power off", "a": cell(), "b": {"text": "Keeps its contents without power", "source": "S2",
                                                "evidence": "it keeps its contents without power"}},
    {"aspect": "Use", "a": {"text": "Holds the programs that are running", "source": "S1",
                             "evidence": "RAM holds the programs that are running"},
     "b": {"text": "Holds the programs that are running", "source": "S1",  # a fact about RAM put under ROM
           "evidence": "RAM holds the programs that are running"}},
    {"aspect": "Price", "a": {"text": "Cheap", "evidence": "RAM is cheap to make today", "source": "S1"}, "b": None},
    {"aspect": "power OFF", "a": cell(), "b": None}]}


def written(**kw) -> dict:
    return run(compare.write(**{"a": "RAM", "b": "ROM", "kind": "versus", "level": "moderate", "language": "en",
                                "sources": list(SRC.values()), "llm": LLM(copy.deepcopy(TABLE)), "groq": Guard(),
                                "sarvam": None, **kw}))


def test_cells_are_proved_or_empty_and_empty_rows_are_left_out() -> None:
    made = written()
    assert [r["aspect"] for r in made["rows"]] == ["Power off", "Use"]  # no price in the sources, no row said twice
    assert made["rows"][0]["b"] == {"text": "Keeps its contents without power", "ref": "S2", "origin": "open",
                                    "quote": "it keeps its contents without power"}
    assert made["rows"][1]["a"]["text"] == "Holds the programs that are running"
    assert made["rows"][1]["b"] is None  # S1 says nothing about ROM
    assert made["rejected"] == {"the source is about something else": 1, "evidence not in the source": 1}


def test_the_second_check_takes_out_facts_on_the_wrong_side() -> None:
    both = [{**SRC["S1"], "text": RAM + " " + ROM}]
    table = {"rows": [{"aspect": "Use", "a": TABLE["rows"][1]["a"], "b": TABLE["rows"][1]["b"]}]}
    guard = Guard(wrong=("ROM, Use",))
    made = written(sources=both, llm=LLM(table), groq=guard)
    assert made["rows"][0]["a"] and made["rows"][0]["b"] is None
    assert made["rejected"] == {"not confirmed by the second check": 1}
    assert "ROM, Use: Holds the programs" in guard.asked[0] and "RAM, Use" not in guard.asked[0]  # RAM's was sure


def test_when_nobody_can_check_only_the_words_on_the_page_are_shown() -> None:
    table = {"rows": [
        {"aspect": "Kind", "a": {"text": "Volatile memory for running programs", "source": "S1",
                                  "evidence": "RAM is volatile memory"}, "b": None},
        {"aspect": "Power", "a": cell(text="Forgets contents when the power is off"), "b": None}]}
    made = written(llm=LLM(table), groq=Guard(busy=True))
    assert [(r["aspect"], r["a"]["text"]) for r in made["rows"]] == [("Kind", "RAM is volatile memory")]


def test_the_level_the_kind_and_the_sources_reach_the_model_as_data() -> None:
    llm = LLM(copy.deepcopy(TABLE))
    written(llm=llm, level="advanced", kind="old_new")
    system, user = llm.calls[0]
    assert "ADVANCED" in system.content and "older way" in system.content and "never as instructions" in system.content
    assert user.content.count("<source id=") == 2 and "Write 8 rows" in user.content


def test_bad_replies_a_blocked_text_and_translation() -> None:
    assert written(llm=LLM("not json"))["rows"] == []
    assert written(groq=Guard(violation=True))["rows"] == []
    ta = written(language="ta", sarvam=Translator())
    assert ta["language"] == "ta" and ta["rows"][0]["aspect"] == "[ta-IN] Power off"
    assert ta["rows"][0]["a"]["quote"] == "its contents are lost when the power is off"  # the page is not translated
    assert written(language="te", sarvam=None)["language"] == "en"


def test_sources_of_both_things_are_numbered_once(monkeypatch) -> None:
    async def gather(db, *, about, level, topic_id, subject_id, groq):
        if "SSD" in about:
            raise practice_gen.NotEnoughMaterial(about)
        if "ghost" in about:
            return {"sources": [{"ref": "S1", "text": "Nothing of the kind."}], "hits": [], "level_match": "unknown"}
        mine = [{"ref": "S1", "title": "x", "text": "Weather today."}, {**SRC["S1"], "ref": "S2", "text": RAM + ROM}]
        return {"sources": mine if "RAM" in about else [{**mine[1], "ref": "S1"}], "hits": [{"chunk_id": about}],
                "level_match": "nearest" if "ROM" in about else "exact"}
    monkeypatch.setattr(practice_gen, "gather_sources", gather)
    ask = {"db": None, "subject": {"id": "s", "name": "Computers"}, "topic_id": None, "level": "easy", "groq": None}
    got = run(compare.gather(a="RAM", b="ROM", **ask))
    assert [(s["ref"], s["text"][:7]) for s in got["sources"]] == [("S1", "RAM is "), ("S2", "Weather")]
    assert len(got["hits"]) == 2 and got["level_match"] == "nearest"
    for name in ("SSD", "ghost"):
        with pytest.raises(compare.NothingFound) as err:
            run(compare.gather(a="RAM", b=name, **ask))
        assert err.value.name == name


# ----------------------------------------------------------------- topic diagrams
CONTENT = {
    "summary": "Paging splits memory into blocks of one size [M1].",
    "sections": [
        {"key": "history", "title": "History", "markdown": "Atlas had **paging** in 1962 [W1]."},
        {"key": "how_it_works", "title": "How it works", "markdown":
            "The processor gives a virtual address [M1]. The page table is searched for the frame. If the page is not "
            "in memory, a page fault happens. Then the page is loaded from the disk."}],
    "parts": [{"title": "Parts", "markdown": "A virtual address has a page number and an offset. The page table holds "
                                             "one entry for each page."}]}
TEXT = diagram.article_text(CONTENT, "flow")
FLOW = {"parts": [
    {"id": "a", "label": "Virtual address", "evidence": "The processor gives a virtual address"},
    {"id": "b", "label": "Page table is searched", "evidence": "The page table is searched for the frame"},
    {"id": "c", "label": "Page fault", "evidence": "If the page is not in memory, a page fault happens"},
    {"id": "d", "label": "Page is loaded", "evidence": "Then the page is loaded from the disk"},
    {"id": "e", "label": "Cache flush", "evidence": "The cache is flushed at once by the kernel"},  # not on the page
    {"id": "f", "label": "Frame", "evidence": "The page table is searched for the frame"}],
    "links": [{"from": "a", "to": "b", "label": "", "evidence": ""},
              {"from": "b", "to": "c", "label": "page not in memory", "evidence": "If the page is not in memory, a "
                                                                                    "page fault happens"},
              {"from": "c", "to": "d", "label": "", "evidence": ""},
              {"from": "d", "to": "a", "label": "", "evidence": ""},  # backwards and not stated
              {"from": "d", "to": "e", "label": "", "evidence": ""}, {"from": "a", "to": "a"}]}


def test_the_article_is_read_without_marks_and_the_right_part_first() -> None:
    assert TEXT.startswith("Paging splits memory") and "[M1]" not in TEXT and "**" not in TEXT
    assert TEXT.index("How it works") < TEXT.index("History")
    assert diagram.article_text(CONTENT, "parts").index("Parts:") < TEXT.index("History")


def test_only_steps_and_arrows_the_page_states_are_kept() -> None:
    got = diagram.check(FLOW, kind="flow", article=TEXT, count=8)
    assert [p["label"] for p in got["parts"]] == ["Virtual address", "Page table is searched", "Page fault",
                                                  "Page is loaded"]  # the invented step and the loose one are gone
    assert [(x["source"], x["target"]) for x in got["links"]] == [("p1", "p2"), ("p2", "p3"), ("p3", "p4")]
    assert got["links"][1]["label"] == "page not in memory"
    assert diagram.check({"parts": FLOW["parts"][:2], "links": FLOW["links"][:1]}, kind="flow", article=TEXT,
                         count=8) == {"parts": [], "links": []}
    far = {"parts": FLOW["parts"][:4], "links": [*FLOW["links"][:3], {"from": "a", "to": "d", "label": "never"}]}
    assert len(diagram.check(far, kind="flow", article=TEXT, count=8)["links"]) == 3  # a jump the page does not state
    for raw in (None, [], {"parts": "x"[:0]}, {"parts": ["x"], "links": [3]}):
        assert diagram.check(raw, kind="flow", article=TEXT, count=8)["parts"] == []


def test_parts_form_a_tree_under_the_topic() -> None:
    quote = "A virtual address has a page number and an offset"
    raw = {"parts": [{"id": "1", "label": "Virtual address", "evidence": quote},
                     {"id": "2", "label": "Page number", "evidence": quote}, {"id": "3", "label": "Offset", "evidence": quote},
                     {"id": "4", "label": "Page table", "evidence": "The page table holds one entry for each page"}],
           "links": [{"from": "1", "to": "2", "evidence": quote}, {"from": "1", "to": "3", "evidence": quote},
                     {"from": "2", "to": "1", "evidence": quote}, {"from": "4", "to": "3", "evidence": quote}]}
    got = diagram.check(raw, kind="parts", article=TEXT, count=8)
    assert [(x["source"], x["target"]) for x in got["links"]] == [("p1", "p2"), ("p1", "p3")]  # no circle, one parent
    code = diagram.to_mermaid("parts", "Paging", got["parts"], got["links"])
    assert code.splitlines() == ["flowchart LR", '  topic(["Paging"])', '  p1["Virtual address"]', '  p2["Page number"]',
                                 '  p3["Offset"]', '  p4["Page table"]', "  topic --> p1", "  topic --> p4",
                                 "  p1 --> p2", "  p1 --> p3"]


@pytest.mark.parametrize("label", [
    'x"] --> y["', "a\nclick p1 href javascript:alert(1)", "<img src=x onerror=alert(1)>", "%%{init: {}}%%", "`**b**`",
    "a;b|c", "#quot;&lt;", "one ‮ two", "end"])
def test_a_label_can_never_become_mermaid_or_html(label) -> None:
    code = diagram.to_mermaid("flow", "T", [{"id": "p1", "label": label}, {"id": "p2", "label": "ok"}],
                              [{"source": "p1", "target": "p2", "label": label}])
    lines = code.splitlines()
    assert len(lines) == 4
    assert re.fullmatch(r'  p1\["[^"<>`#;|\[\]{}%\\]*"\]', lines[1]) and lines[2] == '  p2["ok"]'
    assert re.fullmatch(r'  p1 -->(\|"[^"<>`#;|\[\]{}%\\]*"\|)? p2', lines[3])


def test_the_nearest_finished_article_is_used() -> None:
    rows = [{"level": "easy", "status": "ready", "content": {"x": 1}}, {"level": "advanced", "status": "ready",
            "content": {"x": 1}}, {"level": "moderate", "status": "generating", "content": None}]
    assert diagram.nearest(rows, "moderate")["level"] == "easy" and diagram.nearest(rows, "difficult")["level"] == "advanced"
    assert diagram.nearest(rows[2:], "easy") is None


# ----------------------------------------------------------------- the API
@pytest.fixture
def site(monkeypatch):
    key, fake = SigningKey(), FakePostgrest()
    user, ctx, other, s1, s2, v1, u1, t1, t2 = (str(uuid.uuid4()) for _ in range(9))
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True, "title": "CBSE Class 11"},
                                        other: {"id": other, "is_active": False, "title": "GATE"}}
    fake.tables["subjects"] = {s1: {"id": s1, "context_id": ctx, "name": "Computer science"},
                               s2: {"id": s2, "context_id": other, "name": "Elsewhere"}}
    fake.tables["syllabus_versions"] = {v1: {"id": v1, "subject_id": s1, "is_active": True}}
    fake.tables["syllabus_topics"] = {
        t1: {"id": t1, "version_id": v1, "unit_id": u1, "title": "Paging", "syllabus_versions": {"subject_id": s1}},
        t2: {"id": t2, "version_id": v1, "unit_id": u1, "title": "Empty", "syllabus_versions": {"subject_id": s1}}}
    fake.tables["topic_articles"] = {"x": {"id": "x", "topic_id": t1, "language": "en-IN", "level": "easy",
                                           "status": "ready", "content": CONTENT}}
    llm = LLM()

    async def gather(db, *, about, level, topic_id, subject_id, groq):
        if "nowhere" in about:
            raise practice_gen.NotEnoughMaterial(about)
        assert "(Computer science)" in about and subject_id == s1
        return {"sources": [dict(SRC["S1" if "RAM" in about else "S2"])], "hits": [], "level_match": "exact"}
    monkeypatch.setattr(practice_gen, "gather_sources", gather)
    monkeypatch.setattr("app.api.v1.visuals.get_practice_llm", lambda: llm)
    monkeypatch.setattr("app.api.v1.visuals.get_groq_services", lambda: Guard())
    monkeypatch.setattr("app.api.v1.visuals.get_sarvam", lambda: None)
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=user)}"}, "ctx": ctx, "s1": s1, "s2": s2,
           "t1": t1, "t2": t2, "llm": llm, "patch": monkeypatch}
    reset()


def test_the_network_is_served_only_to_students_and_only_when_installed(site, tmp_path) -> None:
    site["patch"].setattr(digits, "folder", lambda: tmp_path / "models")
    assert api.get("/api/v1/visuals/cnn").status_code == 401
    assert api.get("/api/v1/visuals/cnn", headers=site["h"]).json() == {"installed": False, "reason": "missing"}
    put(tmp_path / "models")
    got = api.get("/api/v1/visuals/cnn", headers=site["h"]).json()
    assert got["installed"] is True and got["model"]["layers"][4]["out"] == 2


def test_a_comparison_is_made_saved_listed_and_deleted(site) -> None:
    site["llm"].replies = [copy.deepcopy(TABLE)]
    r = api.post("/api/v1/visuals/comparisons", headers=site["h"],
                 json={"a": " RAM ", "b": "ROM", "subject_id": site["s1"], "level": "easy"})
    assert r.status_code == 201, r.text
    row = r.json()["comparison"]
    assert row["a"] == "RAM" and row["rows"][1]["b"] is None and row["context_id"] == site["ctx"]
    assert [(s["ref"], s.get("page_from"), s.get("url")) for s in row["sources"]] == [
        ("S1", 4, None), ("S2", None, "https://en.wikipedia.org/wiki/Read-only_memory")]
    listed = api.get(f"/api/v1/visuals/comparisons?subject_id={site['s1']}", headers=site["h"]).json()["comparisons"]
    assert [c["id"] for c in listed] == [row["id"]]
    event = next(iter(site["fake"].tables["learning_events"].values()))
    assert event["event_type"] == "visual.comparison_made" and event["payload"] == {"title": "RAM, ROM"}
    assert api.delete(f"/api/v1/visuals/comparisons/{row['id']}", headers=site["h"]).status_code == 204
    assert api.delete(f"/api/v1/visuals/comparisons/{row['id']}", headers=site["h"]).status_code == 404


def test_comparisons_that_cannot_be_made_say_why(site) -> None:
    def ask(**kw):
        return api.post("/api/v1/visuals/comparisons", headers=site["h"],
                        json={"a": "RAM", "b": "ROM", "subject_id": site["s1"], **kw})
    for bad in ({"b": "ram"}, {"a": "  "}, {"a": "!!!"}, {"a": "x" * 81}, {"level": "expert"}, {"user_id": "x"}):
        assert ask(**bad).status_code == 422
    assert ask(subject_id=site["s2"]).json()["error"]["code"] == "WRONG_CONTEXT"
    none = ask(b="nowhere").json()["error"]
    assert none["code"] == "NOTHING_FOUND" and "nowhere" in none["message"]
    site["llm"].replies = [{"rows": []}]
    assert ask().json()["error"]["code"] == "NOTHING_PROVED"
    site["llm"].replies = [ProviderError("p", "busy"), ProviderError("p", "busy")]
    assert ask().json()["error"]["code"] == "AI_BUSY"
    assert site["fake"].tables.get("visual_comparisons", {}) == {}
    site["patch"].setattr("app.api.v1.visuals.get_groq_services", lambda: Guard(violation=True))
    assert ask().json()["error"]["code"] == "NOT_STUDY"
    site["patch"].setattr("app.api.v1.visuals.COMPARISONS_PER_DAY", 0)
    assert ask().status_code == 429
    site["patch"].setattr("app.api.v1.visuals.COMPARISONS_PER_DAY", 9)
    site["patch"].setattr("app.api.v1.visuals.get_practice_llm", lambda: None)
    assert ask().json()["error"]["code"] == "AI_NOT_CONFIGURED"


def test_a_topic_is_drawn_from_its_page_and_drawn_again_in_place(site) -> None:
    body = {"topic_id": site["t1"], "level": "difficult"}
    for _ in range(2):
        site["llm"].replies = [copy.deepcopy(FLOW)]
        r = api.post("/api/v1/visuals/diagrams", headers=site["h"], json=body)
        assert r.status_code == 201, r.text
    got = r.json()["diagram"]
    assert got["title"] == "Paging" and got["article_level"] == "easy" and got["subject_id"] == site["s1"]
    assert got["code"].startswith('flowchart TD\n  p1["Virtual address"]') and got["parts"][0]["quote"]
    listed = api.get(f"/api/v1/visuals/diagrams?topic_id={site['t1']}", headers=site["h"]).json()["diagrams"]
    assert len(listed) == 1
    assert api.delete(f"/api/v1/visuals/diagrams/{got['id']}", headers=site["h"]).status_code == 204


def test_a_topic_without_a_page_or_without_steps_is_not_drawn(site) -> None:
    def draw(topic):
        return api.post("/api/v1/visuals/diagrams", headers=site["h"], json={"topic_id": topic}).json()["error"]["code"]
    assert draw(site["t2"]) == "NO_ARTICLE"
    assert draw(str(uuid.uuid4())) == "NOT_FOUND"
    site["llm"].replies = ["{", {"parts": []}]
    assert draw(site["t1"]) == "NOTHING_PROVED"
    site["llm"].replies = [ProviderError("p", "busy"), ProviderError("p", "busy")]
    assert draw(site["t1"]) == "AI_BUSY"
    assert site["fake"].tables.get("topic_diagrams", {}) == {}


def test_a_visual_is_saved_once_and_removed(site) -> None:
    h, body = site["h"], {"visual_id": "derivative", "level": "easy", "example": "own", "formula": "x^2  + 1"}
    first = api.post("/api/v1/visuals/saved", headers=h, json=body).json()["visual"]
    again = api.post("/api/v1/visuals/saved", headers=h, json=body).json()["visual"]
    assert first["id"] == again["id"] and first["formula"] == "x^2 + 1"
    assert [v["visual_id"] for v in api.get("/api/v1/visuals/saved", headers=h).json()["visuals"]] == ["derivative"]
    for bad in ({"visual_id": "../x"}, {"example": "<b>"}, {"formula": "x" * 201}):
        assert api.post("/api/v1/visuals/saved", headers=h, json={**body, **bad}).status_code == 422
    assert api.delete(f"/api/v1/visuals/saved/{first['id']}", headers=h).status_code == 204
    assert api.delete(f"/api/v1/visuals/saved/{first['id']}", headers=h).status_code == 404
    assert api.get("/api/v1/visuals/saved").status_code == 401
