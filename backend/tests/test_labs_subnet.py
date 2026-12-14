"""Run My Mistake, subnetting on the server: the truth cases, the report's examples, and browsers that cheat."""

from __future__ import annotations

import json
import uuid
from ipaddress import IPv4Address, IPv4Network
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.labs import subnet
from app.main import app
from tests.authkit import FakePostgrest, SigningKey, install, mint

api = TestClient(app)
ENGINE = Path(__file__).resolve().parents[2] / "frontend" / "src" / "features" / "labs" / "engine"
CASES = json.loads((ENGINE / "subnetCases.json").read_text(encoding="utf-8"))


def same(rows, engine, truth) -> None:
    """Every case is compared; the first few that differ are shown."""
    assert len(rows) > 50
    wrong = [(r, engine(r)) for r in rows if engine(r) != truth(r)]
    assert wrong[:5] == []


def address(text: str) -> int | None:
    try:
        return int(subnet.read_address(text))
    except subnet.SubnetError:
        return None


# ----------------------------------------------------------------- the truth cases
def test_addresses_and_masks() -> None:
    same(CASES["address"], lambda r: address(r[0]), lambda r: r[1])
    same(CASES["mask"], lambda r: subnet.prefix_of_mask(IPv4Address(r[0])), lambda r: r[1])


def test_networks() -> None:
    def engine(r):
        net = subnet.network_of(IPv4Address(r[0]), r[1])
        right = subnet.key({"kind": "range", "address": r[0], "prefix": r[1]})
        return [r[0], r[1], str(net.netmask), right["network"], right["broadcast"], right["first"], right["last"],
                subnet.usable(r[1]), subnet.is_network_address(IPv4Address(r[0]), r[1])]
    same(CASES["network"], engine, lambda r: r)


def test_smallest_contains_and_overlap() -> None:
    same(CASES["smallest"], lambda r: subnet.smallest_prefix(r[0]), lambda r: r[1])
    same(CASES["contains"], lambda r: IPv4Address(r[2]) in subnet.network_of(IPv4Address(r[0]), r[1]), lambda r: r[3])
    same(CASES["overlap"], lambda r: bool(subnet._overlapping([subnet.read_network(x) for x in r[:2]])), lambda r: r[2])


def test_splitting_and_giving_out() -> None:
    def split(r):
        got = subnet.split_block(IPv4Network(r[0]), r[1])
        return [str(n) for n in got] if got else None

    def give(r):
        g = subnet.give_out(IPv4Address(r[0]), r[1], r[2])
        return [g.connected, g.computer, str(g.address) if g.address else None, g.reason]
    same(CASES["split"], split, lambda r: r[2])
    same(CASES["give"], give, lambda r: r[3:])


def test_marking() -> None:
    def engine(r):
        task = subnet.read_task(r[0])
        got = subnet.mark(task, subnet.read_answer(task, r[1]))
        return [got["correct"], got["mistake"], got["note"]]
    same(CASES["mark"], engine, lambda r: r[2:])


def test_the_key_of_every_question_is_right() -> None:
    for raw, *_ in CASES["mark"]:
        task = subnet.read_task(raw)
        got = subnet.mark(task, subnet.read_answer(task, subnet.key(task)))
        assert got == {"correct": True, "mistake": None, "mistakes": [], "note": None}, raw


# ----------------------------------------------------------------- the report's examples
def test_63_computers_need_a_25() -> None:
    assert subnet.smallest_prefix(63) == 25 and subnet.usable(25) == 126


def test_a_26_has_62_usable_addresses_and_computer_63_would_get_the_broadcast_address() -> None:
    assert subnet.usable(26) == 62
    got = subnet.give_out(IPv4Address("192.168.10.0"), 26, 63)
    assert got == subnet.GiveOut(62, 63, IPv4Address("192.168.10.63"), "broadcast")


def test_the_block_for_50_25_and_10_computers() -> None:
    got = subnet.split_block(IPv4Network("192.168.10.0/24"), [50, 25, 10])
    assert [str(n) for n in got] == ["192.168.10.0/26", "192.168.10.64/27", "192.168.10.96/28"]


# ----------------------------------------------------------------- the API
SIZE = {"kind": "size", "network": "192.168.10.0", "hosts": 63}
SPLIT = {"kind": "split", "network": "192.168.10.0", "prefix": 24, "hosts": [50, 25, 10]}
RANGE = {"kind": "range", "address": "192.168.10.77", "prefix": 26}
FIND = {"kind": "find_overlap", "networks": ["192.168.10.0/26", "192.168.10.64/27", "192.168.10.80/28"]}


@pytest.fixture
def site():
    key, fake = SigningKey(), FakePostgrest()
    user, ctx, s1, s2, v1, u1, t1 = (str(uuid.uuid4()) for _ in range(7))
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True, "title": "B.Tech CSE"}}
    fake.tables["subjects"] = {s1: {"id": s1, "context_id": ctx, "name": "Computer Networks"},
                               s2: {"id": s2, "context_id": ctx, "name": "Physics"}}
    fake.tables["syllabus_versions"] = {v1: {"id": v1, "subject_id": s1, "is_active": True}}
    fake.tables["syllabus_units"] = {u1: {"id": u1, "version_id": v1, "number": 1, "title": "Network layer"}}
    fake.tables["syllabus_topics"] = {t1: {"id": t1, "version_id": v1, "unit_id": u1, "title": "Subnetting",
                                           "syllabus_versions": {"subject_id": s1}}}
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=user)}"}, "s1": s1, "s2": s2, "t1": t1}
    reset()


def send(site, task, answer, **kw):
    return api.post("/api/v1/labs/experiments", headers=site["h"], json={
        "lab_key": "subnet", "kind": "question", "level": "moderate", "help": "own", "title": "Subnetting",
        "settings": {"task": task, "step": "prove"}, "prediction": {"answer": answer}, "result": {}, "correct": None, **kw})


def saved(site, task, answer, **kw) -> dict:
    r = send(site, task, answer, **kw)
    assert r.status_code == 201, r.text
    return r.json()["experiment"]


def test_a_browser_that_claims_a_wrong_answer_is_right(site) -> None:
    got = saved(site, SIZE, {"prefix": 26}, correct=True, level="advanced", topic_id=site["t1"], subject_id=site["s1"],
                settings={"task": {**SIZE, "key": {"prefix": 26}}, "step": "try", "given": [{"what": "computers", "value": "5"}],
                          "mistake": None, "correct": True},
                prediction={"answer": {"prefix": 26, "correct": True}, "number": 25},
                result={"mistake": None, "key": {"prefix": 26}, "text": "/26", "checked_by": "server", "correct": True})
    assert got["correct"] is False and got["checked_by"] == "server" and got["level"] == "easy"
    assert got["result"] == {"mistake": "reserved", "mistakes": ["reserved"], "note": None, "key": {"prefix": 25}, "text": "/25"}
    assert got["settings"] == {"task": SIZE, "given": [{"what": "computers", "value": "63"}], "step": "try"}
    assert got["prediction"] == {"answer": {"prefix": 26}, "text": "/26"}
    assert got["topic_id"] == site["t1"] and got["subject_id"] == site["s1"] and got["help"] == "own"
    row = next(iter(site["fake"].tables["lab_experiments"].values()))
    assert row["correct"] is False and row["checked_by"] == "server" and row["result"]["mistake"] == "reserved"
    event = next(iter(site["fake"].tables["lab_events"].values()))
    assert event["payload"] == {"correct": False, "help": "own"} and event["level"] == "easy"


def test_a_browser_that_claims_a_right_answer_is_wrong(site) -> None:
    got = saved(site, SPLIT, {"networks": ["192.168.10.0/26", "192.168.10.64/27", "192.168.10.96/28"]}, correct=False,
                result={"mistake": "overlap"})
    assert got["correct"] is True and got["result"]["mistake"] is None and got["level"] == "difficult"
    other = saved(site, SPLIT, {"networks": ["192.168.10.64/26", "192.168.10.0/27", "192.168.10.32/28"]}, correct=False)
    assert other["correct"] is True  # another plan without mistakes is right too
    assert other["result"]["text"] == "192.168.10.0/26, 192.168.10.64/27, 192.168.10.96/28"


@pytest.mark.parametrize(("task", "answer", "mistake", "note"), [
    (SIZE, {"prefix": 27}, "too_small", None),
    (SIZE, {"prefix": 24}, None, "larger"),
    (SPLIT, {"networks": ["192.168.10.0/26", "192.168.10.32/27", "192.168.10.96/28"]}, "overlap", None),
    (SPLIT, {"networks": ["192.168.10.0/26", "192.168.10.50/27", "192.168.10.96/28"]}, None, "not_aligned"),
    (SPLIT, {"networks": ["192.168.11.0/26", "192.168.10.64/27", "192.168.10.96/28"]}, None, None),
    (RANGE, {"network": "192.168.10.64", "broadcast": "192.168.10.127", "first": "192.168.10.64", "last": "192.168.10.127"},
     "reserved", None),
    (RANGE, {"network": "192.168.10.0", "broadcast": "192.168.10.63", "first": "192.168.10.1", "last": "192.168.10.62"}, None, None),
    (FIND, {"pair": [0, 1]}, None, None),
])
def test_wrong_answers_get_the_right_name_or_none(site, task, answer, mistake, note) -> None:
    got = saved(site, task, answer, correct=True)
    assert (got["correct"], got["result"]["mistake"], got["result"]["note"]) == (False, mistake, note)


def test_right_answers_of_the_other_kinds(site) -> None:
    fields = {"network": "192.168.10.64", "broadcast": "192.168.10.127", "first": "192.168.10.65", "last": "192.168.10.126"}
    assert saved(site, RANGE, fields)["correct"] is True
    assert saved(site, FIND, {"pair": [2, 1]})["correct"] is True


@pytest.mark.parametrize("task", [
    None, [], "size", {}, {"kind": "other"}, {**SIZE, "hosts": 0}, {**SIZE, "hosts": 16777215}, {**SIZE, "hosts": "63"},
    {**SIZE, "hosts": True}, {**SIZE, "hosts": 63.0}, {**SIZE, "network": "192.168.10"}, {**SIZE, "network": 5},
    {**RANGE, "prefix": 31}, {**RANGE, "prefix": 32}, {**RANGE, "prefix": 7}, {**RANGE, "address": "192.168.010.7"},
    {**SPLIT, "hosts": [100, 100, 100]}, {**SPLIT, "hosts": [50]}, {**SPLIT, "hosts": [2] * 6}, {**SPLIT, "hosts": 50},
    {**SPLIT, "network": "192.168.10.7"}, {**SPLIT, "hosts": [50, -1, 3]},
    {**FIND, "networks": ["192.168.10.0/26", "192.168.10.64/27", "192.168.10.96/28"]},  # nothing overlaps
    {**FIND, "networks": ["192.168.10.0/24", "192.168.10.64/27", "192.168.10.80/28"]},  # more than one pair
    {**FIND, "networks": ["192.168.10.1/26", "192.168.10.64/27", "192.168.10.80/28"]}, {**FIND, "networks": [1, 2, 3]},
])
def test_bad_or_impossible_questions_are_refused(site, task) -> None:
    r = send(site, task, {"prefix": 25}, correct=True)
    assert r.status_code == 422 and r.json()["error"]["code"] == "BAD_TASK"
    assert not site["fake"].tables.get("lab_experiments")


@pytest.mark.parametrize(("task", "answer"), [
    (SIZE, None), (SIZE, {}), (SIZE, {"prefix": "25"}), (SIZE, {"prefix": 31}), (SIZE, {"prefix": 25.0}), (SIZE, {"prefix": True}),
    (RANGE, {"network": "192.168.10.64"}), (RANGE, {"network": "x", "broadcast": "x", "first": "x", "last": "x"}),
    (SPLIT, {"networks": ["192.168.10.0/26"]}), (SPLIT, {"networks": ["192.168.10.0/26", "192.168.10.64/27", "192.168.10.96"]}),
    (SPLIT, {"networks": ["192.168.10.0/26", "192.168.10.64/27", "192.168.10.96/31"]}), (SPLIT, {"networks": "192.168.10.0/26"}),
    (FIND, {"pair": [1, 1]}), (FIND, {"pair": [0, 3]}), (FIND, {"pair": [0, 1, 2]}), (FIND, {"pair": ["a", "b"]}),
])
def test_answers_that_cannot_be_read_are_refused(site, task, answer) -> None:
    r = send(site, task, answer, correct=True)
    assert r.status_code == 422 and r.json()["error"]["code"] == "BAD_ANSWER"
    assert not site["fake"].tables.get("lab_experiments")


def test_no_task_or_answer_at_all(site) -> None:
    assert send(site, SIZE, None, prediction=None).json()["error"]["code"] == "BAD_ANSWER"
    assert send(site, SIZE, {"prefix": 25}, settings={}).json()["error"]["code"] == "BAD_TASK"


def test_the_verdict_cannot_be_changed_later_and_the_topic_must_fit(site) -> None:
    got = saved(site, SIZE, {"prefix": 26})
    for change in ({"correct": True}, {"result": {"mistake": None}}, {"checked_by": "browser"}, {"settings": {}}):
        assert api.patch(f"/api/v1/labs/experiments/{got['id']}", json=change, headers=site["h"]).status_code == 422
    assert send(site, SIZE, {"prefix": 25}, topic_id=site["t1"], subject_id=site["s2"]).json()["error"]["code"] == "WRONG_SUBJECT"
    assert send(site, SIZE, {"prefix": 25}, checked_by="server").status_code == 422


def test_results_count_the_servers_verdict(site) -> None:
    saved(site, SIZE, {"prefix": 26}, correct=True)
    saved(site, SIZE, {"prefix": 25}, correct=False)
    got = api.get("/api/v1/labs/results", headers=site["h"]).json()
    assert got["own_questions"] == {"total": 2, "right": 1} and got["labs"][0]["lab_key"] == "subnet"


def test_other_labs_stay_as_they_were(site) -> None:
    got = saved(site, SIZE, {"prefix": 26}, lab_key="projectile", correct=True)
    assert got["correct"] is True and got["checked_by"] == "browser"
