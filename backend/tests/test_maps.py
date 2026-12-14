"""19R Mind maps: checked relations, prerequisites with reasons, versions that cannot be overwritten, the maps API."""

from __future__ import annotations

import json
import uuid
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.maps import extract, service
from app.maps import graph as g
from app.practice import generate as practice_gen
from app.providers.base import LLMResult, ProviderError
from tests.authkit import FakePostgrest, SigningKey, install, mint

api = TestClient(app)
MIGRATION = Path(__file__).resolve().parents[2] / "supabase/migrations/20261214150000_19r_concept_maps.sql"
TEXT = ("A stack is a linear list that follows the last in, first out rule. Recursion uses a stack to keep the return "
        "address of every call. Unlike a stack, a queue removes the oldest element first. The call stack and the "
        "priority queue are kept in main memory during the run. Stacks and queues must be understood before tree "
        "traversal is studied.")
SOURCE = {"ref": "S1", "material_id": "m1", "title": "DS notes", "page_from": 4, "page_to": 5, "text": TEXT,
          "chunk_ids": ["11111111-1111-4111-8111-111111111111"]}
USES = "Recursion uses a stack to keep the return address of every call."


def rel(**kw):
    return {"from": "stack", "to": "recursion", "kind": "prerequisite", "evidence": USES, "source": "S1", **kw}


def topic(tid, title, unit="u1", pos=0, parent=None):
    return {"id": tid, "title": title, "unit_id": unit, "position": pos, "parent_id": parent}


UNITS = [{"id": "u1", "number": 1, "title": "Linear structures", "position": 0},
         {"id": "u2", "number": 2, "title": "Trees", "position": 1}]
TOPICS = [topic("t1", "Stacks"), topic("t2", "Recursion", pos=1), topic("t3", "Evaluation of expressions", pos=2),
          topic("t31", "Infix to postfix using stacks", parent="t3"), topic("t4", "Tree traversal", unit="u2")]


# ----------------------------------------------------------------- relation checks
def test_a_relation_with_a_real_quote_is_kept_with_its_passage() -> None:
    r = extract.check_relation(rel(), {"S1": SOURCE}, {})
    assert r["kind"] == "prerequisite" and r["confidence"] == "medium"
    assert r["evidence"]["quote"] == USES and r["evidence"]["chunk_ids"] == SOURCE["chunk_ids"]
    assert r["evidence"]["material_id"] == "m1" and r["evidence"]["page_from"] == 4


@pytest.mark.parametrize(("raw", "reason"), [
    (rel(evidence="Recursion always needs a stack in every programming language"), "evidence not in the source"),
    (rel(source="S9"), "unknown source"),
    (rel(kind="causes"), "unknown kind"),
    (rel(**{"to": "heap"}), "does not name both ideas"),
    (rel(**{"to": "stacks"}), "itself"),
    (rel(**{"from": "x"}), "short name"),
    (rel(**{"from": "the syllabus"}), "about the course"),
    ("text", "not an object"),
])
def test_relations_that_fail_a_check_are_dropped_with_a_reason(raw, reason) -> None:
    with pytest.raises(extract.Rejected, match=reason):
        extract.check_relation(raw, {"S1": SOURCE}, {})


def test_a_quote_that_only_mentions_both_ideas_is_not_a_stronger_link() -> None:
    quote = "The call stack and the priority queue are kept in main memory during the run."
    r = extract.check_relation(rel(**{"from": "call stack", "to": "priority queue"}, evidence=quote), {"S1": SOURCE}, {})
    assert r["kind"] == "related" and r["confidence"] == "low"
    contrast = extract.check_relation(
        rel(**{"from": "queue", "to": "stack"}, kind="contrasts_with",
            evidence="Unlike a stack, a queue removes the oldest element first."), {"S1": SOURCE}, {})
    assert contrast["kind"] == "contrasts_with"


# ----------------------------------------------------------------- the graph
def test_the_syllabus_part_per_scope_and_level() -> None:
    subject = {"id": "s1", "name": "Data Structures"}
    nodes, edges, root = g.syllabus_part(scope="subject", subject=subject, units=UNITS, topics=TOPICS, unit_id=None,
                                         topic_id=None, level="moderate")
    assert root == "s-s1" and [n["label"] for n in nodes][:3] == ["Data Structures", "Linear structures", "Stacks"]
    assert len(nodes) == 1 + 2 + 4 and len(edges) == 6  # a subject map leaves subtopics out
    unit, _, _ = g.syllabus_part(scope="unit", subject=subject, units=UNITS, topics=TOPICS, unit_id="u1", topic_id=None,
                                 level="moderate")
    easy, _, _ = g.syllabus_part(scope="unit", subject=subject, units=UNITS, topics=TOPICS, unit_id="u1", topic_id=None,
                                 level="easy")
    assert len(unit) == 5 and len(easy) == 4  # Easy: no subtopics
    one, part, root = g.syllabus_part(scope="topic", subject=subject, units=UNITS, topics=TOPICS, unit_id="u1",
                                      topic_id="t3", level="easy")
    assert root == "t-t3" and part[0]["source"] == "t-t31" and part[0]["kind"] == "part_of" and len(one) == 2


def test_key_phrases_come_with_the_sentence_that_has_them() -> None:
    pages = [{**SOURCE, "text": "The priority queue keeps the smallest key at the front. A priority queue is built with "
              "a binary heap in most libraries."}]
    found = g.key_phrases(pages, set(), 5)
    labels = [f["label"] for f in found]
    assert any("priority queue" in x for x in labels)
    assert all(g.quote_for(f["label"], pages[0]["text"]) == f["quote"] for f in found)
    assert not any("priority queue" in f["label"] for f in g.key_phrases(pages, {g.key(x) for x in labels}, 5))


def test_levels_limit_what_is_drawn_and_every_idea_is_joined_to_the_map() -> None:
    base = g.syllabus_part(scope="unit", subject={"id": "s1", "name": "DS"}, units=UNITS, topics=TOPICS, unit_id="u1",
                           topic_id=None, level="moderate")
    loose = {"from": "call frame", "to": "return address", "kind": "part_of", "confidence": "medium",
             "evidence": {"quote": "q", "chunk_ids": ["c1"]}}
    need = {"from": "Stacks", "to": "Recursion", "kind": "prerequisite", "confidence": "medium",
            "evidence": {"quote": USES, "chunk_ids": ["c1"]}}
    out = g.assemble(*base, relations=[loose, need], phrases=[], level="moderate", topic_of_chunk={"c1": "t2"})
    kinds = {e["kind"] for e in out["edges"]}
    assert "prerequisite" not in kinds  # Moderate is the course map; what to learn first starts at Difficult
    joins = [e for e in out["edges"] if e["kind"] == "comes_up_in"]
    assert len(joins) == 1 and joins[0]["target"] == "t-t2"  # the topic its passage is linked to
    assert g.connected({n["id"]: n for n in out["nodes"]}, out["edges"], base[2]) == {n["id"] for n in out["nodes"]}
    hard = g.assemble(*base, relations=[loose, need], phrases=[], level="difficult", topic_of_chunk={})
    edge = next(e for e in hard["edges"] if e["kind"] == "prerequisite")
    assert (edge["source"], edge["target"]) == ("t-t1", "t-t2") and edge["evidence"][0]["quote"] == USES


# ----------------------------------------------------------------- what to learn first
def test_prerequisites_from_the_syllabus_say_how_sure_they_are() -> None:
    ordered = g.sequence(UNITS, TOPICS)
    assert [t["id"] for t in ordered] == ["t1", "t2", "t3", "t4"]
    found = {(e["needs_topic_id"], e["topic_id"]): e for e in g.order_prerequisites(ordered)}
    assert found[("t1", "t3")]["basis"] == "shared_words" and found[("t1", "t3")]["shared"] == "stack"
    assert found[("t1", "t3")]["confidence"] == "medium"
    assert found[("t1", "t2")]["basis"] == "order" and found[("t1", "t2")]["confidence"] == "low"
    assert ("t3", "t4") not in found  # another unit: coming earlier proves nothing


def test_the_students_decision_wins_and_circles_are_never_followed() -> None:
    computed = [{"topic_id": "b", "needs_topic_id": "a", "basis": "order", "confidence": "low", "status": "suggested"}]
    turned = [{"topic_id": "a", "needs_topic_id": "b", "basis": "student", "confidence": "high", "status": "confirmed"}]
    assert g.merge_prerequisites(turned, computed) == turned
    removed = [{**computed[0], "status": "removed"}]
    assert g.merge_prerequisites(removed, computed) == removed and g.usable(removed) == []
    circle = [{"topic_id": "b", "needs_topic_id": "a", "confidence": "medium", "status": "suggested"},
              {"topic_id": "c", "needs_topic_id": "b", "confidence": "medium", "status": "suggested"},
              {"topic_id": "a", "needs_topic_id": "c", "confidence": "low", "status": "confirmed"}]
    kept = g.usable(circle)
    assert circle[2] in kept and len(kept) == 2


def test_a_quoted_prerequisite_is_stronger_when_the_syllabus_agrees() -> None:
    ordered = g.sequence(UNITS, TOPICS)
    known = {g.key(t["title"]): t["title"] for t in ordered}
    good = extract.check_relation(rel(**{"from": "stacks", "to": "recursion"}), {"S1": SOURCE}, known)
    rows = extract.topic_prerequisites([good], ordered)
    assert rows[0]["needs_topic_id"] == "t1" and rows[0]["topic_id"] == "t2"
    assert rows[0]["basis"] == "quote_and_order" and rows[0]["confidence"] == "high"
    against = extract.topic_prerequisites([{**good, "from": "Recursion", "to": "Stacks"}], ordered)
    assert against[0]["basis"] == "quote" and against[0]["confidence"] == "medium"


# ----------------------------------------------------------------- a map the student sends back
def test_evidence_the_server_does_not_know_is_not_kept() -> None:
    proof = {"quote": USES, "chunk_ids": ["c1"]}
    sent = {"nodes": [{"id": "a", "label": "Stack", "type": "concept", "origin": "ai", "evidence": [proof], "x": 1, "y": 2,
                       "extra": "<script>"},
                      {"id": "b", "label": "Heap", "type": "concept", "origin": "ai", "evidence": [{"quote": "made up by "
                       "me today", "chunk_ids": ["c9"]}]},
                      {"id": "b", "label": "Twice"}, {"id": "c", "label": "  "},
                      {"id": "p", "label": "Paper", "type": "paper", "origin": "research", "url": "https://evil.test/x"}],
            "edges": [{"source": "a", "target": "b", "kind": "related", "origin": "ai", "evidence": [proof]},
                      {"source": "a", "target": "zz", "kind": "related"}, {"source": "a", "target": "a", "kind": "related"},
                      {"source": "a", "target": "b", "kind": "unknown"}]}
    out = g.clean(sent, trusted={g.proof_key(proof): proof}, known_refs=set())
    a, b, p = out["nodes"]
    assert a["origin"] == "ai" and a["x"] == 1 and "extra" not in a
    assert b["origin"] == "mine" and "evidence" not in b
    assert p["origin"] == "mine" and "url" not in p
    assert len(out["edges"]) == 1 and out["edges"][0]["origin"] == "ai"


def test_the_concept_panel_reads_the_article() -> None:
    content = {"summary": "All about stacks.", "key_terms": [{"term": "Stacks", "definition": "A LIFO list."}],
               "parts": [{"title": "Push and pop", "markdown": "Push adds.\n\nThe call frame is pushed first.",
                          "sources": ["M1"]}]}
    assert service.explain_from_article(content, "stack", whole=False)["text"] == "A LIFO list."
    assert service.explain_from_article(content, "call frame", whole=False)["text"] == "The call frame is pushed first."
    assert service.explain_from_article(content, "Stacks", whole=True)["from"] == "summary"
    assert service.explain_from_article(content, "graph colouring", whole=False) is None


# ----------------------------------------------------------------- the API
class MapLLM:
    def __init__(self) -> None:
        self.replies: list = []
        self.calls: list = []

    async def complete(self, messages, **kw):
        self.calls.append(messages)
        reply = self.replies.pop(0) if self.replies else {"relations": []}
        if isinstance(reply, Exception):
            raise reply
        return LLMResult(text=json.dumps(reply), model="m", provider="p")


class MapsPostgrest(FakePostgrest):
    """Does what the database triggers do: every saved version of a map is copied aside."""

    def handler(self, request: httpx.Request) -> httpx.Response:
        response = super().handler(request)
        if request.url.path.endswith("/concept_maps") and request.method in ("POST", "PATCH"):
            for row in response.json():
                kept = self.tables.setdefault("concept_map_versions", {})
                kept.setdefault(f"{row['id']}:{row['rev']}", {"map_id": row["id"], "saved_at": "2026-12-14T10:00:00Z",
                                                               **{k: json.loads(json.dumps(row[k]))
                                                                  for k in ("rev", "title", "graph")}})
        return response


@pytest.fixture
def site(monkeypatch):
    key, fake = SigningKey(), MapsPostgrest()
    user, ctx, s1, s2, v1, u1, t1, t2, t3 = (str(uuid.uuid4()) for _ in range(9))
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True, "title": "BE CSE"}}
    fake.tables["subjects"] = {s1: {"id": s1, "context_id": ctx, "name": "Data Structures", "archived_at": None},
                               s2: {"id": s2, "context_id": ctx, "name": "Networks", "archived_at": None}}
    fake.tables["syllabus_versions"] = {v1: {"id": v1, "subject_id": s1, "is_active": True}}
    fake.tables["syllabus_units"] = {u1: {"id": u1, "version_id": v1, "number": 1, "title": "Linear structures",
                                          "position": 0}}
    fake.tables["syllabus_topics"] = {
        t: {"id": t, "version_id": v1, "unit_id": u1, "parent_id": None, "title": title, "position": i,
            "syllabus_versions": {"subject_id": s1}}
        for i, (t, title) in enumerate([(t1, "Stacks"), (t2, "Recursion"), (t3, "Evaluation using stacks")])}
    chunk = SOURCE["chunk_ids"][0]
    fake.tables["material_chunks"] = {chunk: {"id": chunk, "parent_id": None, "material_id": "m1", "page_from": 4,
                                              "page_to": 5, "text": TEXT, "topic_ids": [], "verified_topic_ids": [t1]}}
    state = {"sources": [dict(SOURCE)], "asked": []}

    async def gather_sources(db, **kw):
        state["asked"].append(kw)
        if not state["sources"]:
            raise practice_gen.NotEnoughMaterial(kw["about"])
        return {"sources": [dict(s) for s in state["sources"]], "grounding": "material", "level_match": "exact",
                "hits": [{"chunk_id": chunk, "confirmed_topic_ids": [t1]}]}

    llm = MapLLM()
    monkeypatch.setattr(practice_gen, "gather_sources", gather_sources)
    monkeypatch.setattr("app.api.v1.maps.get_practice_llm", lambda: llm)
    monkeypatch.setattr("app.api.v1.maps.get_groq_services", lambda: None)
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=user)}"}, "s1": s1, "s2": s2, "u1": u1, "t1": t1,
           "t2": t2, "t3": t3, "llm": llm, "ctx": ctx, **state, "state": state}
    reset()


def test_an_ai_map_is_built_from_the_syllabus_and_checked_relations(site) -> None:
    h = site["h"]
    site["llm"].replies = [{"relations": [rel(), rel(evidence="Invented words that no page of the book has")]}]
    r = api.post("/api/v1/maps/build", json={"unit_id": site["u1"], "level": "difficult"}, headers=h)
    assert r.status_code == 201, r.text
    made = r.json()["map"]
    assert made["origin"] == "ai" and made["scope"] == "unit" and made["grounding"] == "material" and made["rev"] == 1
    assert made["report"]["kept"] == 1 and made["report"]["rejected"] == {"evidence not in the source": 1}
    quoted = [e for e in made["graph"]["edges"] if e["kind"] == "prerequisite" and e["origin"] == "ai"]
    assert quoted[0]["source"] == f"t-{site['t1']}" and quoted[0]["evidence"][0]["quote"] == USES
    assert all(n.get("evidence") for n in made["graph"]["nodes"] if n["origin"] in ("ai", "phrase"))
    assert site["state"]["asked"][0]["level"] == "difficult"
    stored = list(site["fake"].tables["topic_prerequisites"].values())
    assert stored[0]["basis"] == "quote_and_order" and stored[0]["status"] == "suggested"
    # building again is the next version of the same map; the earlier one is kept
    again = api.post("/api/v1/maps/build", json={"unit_id": site["u1"], "level": "difficult"}, headers=h).json()["map"]
    assert again["id"] == made["id"] and again["rev"] == 2
    assert [v["rev"] for v in api.get(f"/api/v1/maps/{made['id']}/versions", headers=h).json()["versions"]] == [2, 1]
    listed = api.get("/api/v1/maps", params={"subject_id": site["s1"]}, headers=h).json()["maps"]
    assert len(listed) == 1 and listed[0]["node_count"] == len(again["graph"]["nodes"])


def test_no_files_still_gives_the_syllabus_map_and_says_so(site) -> None:
    site["state"]["sources"] = []
    r = api.post("/api/v1/maps/build", json={"subject_id": site["s1"], "level": "easy"}, headers=site["h"])
    assert r.status_code == 201, r.text
    made = r.json()["map"]
    assert made["grounding"] == "syllabus" and made["report"]["ai"] == "no_passages"
    assert {n["origin"] for n in made["graph"]["nodes"]} == {"syllabus"} and site["llm"].calls == []
    empty = api.post("/api/v1/maps/build", json={"subject_id": site["s2"]}, headers=site["h"])
    assert empty.status_code == 422 and empty.json()["error"]["code"] == "NOT_ENOUGH_MATERIAL"


def test_my_copy_is_saved_as_versions_and_never_overwritten(site) -> None:
    h = site["h"]
    site["llm"].replies = [{"relations": [rel()]}]
    ai = api.post("/api/v1/maps/build", json={"topic_id": site["t1"], "level": "difficult"}, headers=h).json()["map"]
    blocked = api.put(f"/api/v1/maps/{ai['id']}", json={"base_rev": 1, "graph": ai["graph"]}, headers=h)
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "AI_MAP"
    graph = ai["graph"]
    graph["nodes"].append({"id": "n1", "label": "My example", "type": "own", "origin": "mine", "x": 10, "y": 20})
    r = api.post("/api/v1/maps", json={"title": "My stacks", "graph": graph, "copied_from": ai["id"]}, headers=h)
    assert r.status_code == 201, r.text
    mine = r.json()["map"]
    assert mine["origin"] == "mine" and mine["copied_from"] == ai["id"] and mine["topic_id"] == site["t1"]
    kept = next(e for e in mine["graph"]["edges"] if e["kind"] == "prerequisite")
    assert kept["origin"] == "ai" and kept["evidence"][0]["quote"] == USES  # proof carried over from the AI map
    second = {**mine["graph"], "nodes": [*mine["graph"]["nodes"], {"id": "n2", "label": "Second"}]}
    ok = api.put(f"/api/v1/maps/{mine['id']}", json={"base_rev": 1, "graph": second, "title": "Stacks v2"}, headers=h)
    assert ok.status_code == 200 and ok.json()["map"]["rev"] == 2
    # another tab still has version 1 open: its save is refused, nothing is lost
    stale = api.put(f"/api/v1/maps/{mine['id']}", json={"base_rev": 1, "graph": mine["graph"]}, headers=h)
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "MAP_CHANGED"
    assert stale.json()["error"]["details"]["rev"] == 2
    back = api.post(f"/api/v1/maps/{mine['id']}/versions/1/restore", headers=h).json()["map"]
    assert back["rev"] == 3 and back["title"] == "My stacks" and len(back["graph"]["nodes"]) == len(graph["nodes"])
    assert api.delete(f"/api/v1/maps/{mine['id']}", headers=h).status_code == 204
    assert api.get(f"/api/v1/maps/{mine['id']}", headers=h).status_code == 404
    assert api.post("/api/v1/maps", json={"title": "Empty", "graph": {"nodes": [], "edges": []}},
                    headers=h).json()["error"]["code"] == "EMPTY_MAP"


def test_a_copy_names_only_a_map_of_the_same_student(site) -> None:
    node = {"nodes": [{"id": "n1", "label": "Mine"}], "edges": []}
    r = api.post("/api/v1/maps", json={"title": "Copy", "graph": node, "copied_from": str(uuid.uuid4())},
                 headers=site["h"])
    assert r.status_code == 404  # RLS hides other students' maps, so they look like missing ones
    # the database refuses it too: every reference is checked in the policy, and the one to concept_maps itself (a
    # policy cannot look into its own table) in a trigger on insert and update
    sql = " ".join(MIGRATION.read_text(encoding="utf-8").split())
    policy = sql.split('create policy "concept_maps: own"')[1].split(";")[0]
    assert "public.concept_maps" not in policy.replace("on public.concept_maps for all", "")
    assert "where m.id = new.copied_from and m.user_id = new.user_id" in sql
    assert "before insert or update of copied_from, user_id on public.concept_maps" in sql


def test_expand_adds_quoted_ideas_that_are_checked_again_on_save(site) -> None:
    h = site["h"]
    site["llm"].replies = [{"relations": [rel(), rel(**{"from": "queue", "to": "element"}, kind="related", evidence=(
        "Unlike a stack, a queue removes the oldest element first."))]}]
    r = api.post("/api/v1/maps/expand", json={"label": "Stacks", "topic_id": site["t1"]}, headers=h)
    assert r.status_code == 200, r.text
    got = r.json()
    assert [n["label"] for n in got["nodes"]] == ["recursion"]  # the other relation is not about this node
    assert got["edges"][0]["source"] == "@" and got["edges"][0]["evidence"][0]["quote"] == USES
    node = got["nodes"][0]
    forged = {"id": "f", "label": "Forged", "type": "concept", "origin": "ai",
              "evidence": [{"quote": "These words are not on that page at all", "chunk_ids": SOURCE["chunk_ids"]}]}
    made = api.post("/api/v1/maps", json={"title": "Mine", "graph": {"nodes": [node, forged], "edges": []}},
                    headers=h).json()["map"]
    assert [n["origin"] for n in made["graph"]["nodes"]] == ["ai", "mine"]
    assert made["graph"]["nodes"][0]["evidence"][0]["material_id"] == "m1"
    site["state"]["sources"] = [{"ref": "S1", "kind": "open", "title": "Wikipedia", "text": TEXT, "url": "https://x"}]
    none = api.post("/api/v1/maps/expand", json={"label": "Stacks", "topic_id": site["t1"]}, headers=h)
    assert none.status_code == 422 and none.json()["error"]["code"] == "NOT_ENOUGH_MATERIAL"


def test_labelling_prerequisites_confirm_remove_and_turn_round(site) -> None:
    h, t1, t2, t3 = site["h"], site["t1"], site["t2"], site["t3"]

    def links():
        body = api.get("/api/v1/maps/prerequisites", params={"subject_id": site["s1"]}, headers=h).json()
        return body, {(x["needs_topic_id"], x["topic_id"]): x for x in body["links"]}

    body, found = links()
    assert body["labels"] == {"total": 0, "here": 0, "needed": 400}
    assert found[(t1, t2)]["basis"] == "order" and found[(t1, t3)]["shared"] == "stack"
    assert not site["fake"].tables.get("topic_prerequisites")  # reading saves nothing
    ok = api.post("/api/v1/maps/prerequisites/label", json={"topic_id": t3, "needs_topic_id": t1, "decision": "confirm"},
                  headers=h)
    assert ok.status_code == 200 and ok.json() == {"labels": 1, "needed": 400}
    api.post("/api/v1/maps/prerequisites/label", json={"topic_id": t2, "needs_topic_id": t1, "decision": "reverse"},
             headers=h)
    body, found = links()
    assert found[(t1, t3)]["status"] == "confirmed" and found[(t1, t2)]["status"] == "removed"
    assert found[(t2, t1)]["status"] == "confirmed" and found[(t2, t1)]["basis"] == "student"
    assert body["labels"]["total"] == 2 and body["labels"]["confirm"] == 1 and body["labels"]["reverse"] == 1
    # labelling the same pair again replaces the answer: one label per pair
    again = api.post("/api/v1/maps/prerequisites/label", json={"topic_id": t3, "needs_topic_id": t1,
                                                               "decision": "remove"}, headers=h).json()
    assert again["labels"] == 2
    same = api.post("/api/v1/maps/prerequisites/label", json={"topic_id": t1, "needs_topic_id": t1,
                                                              "decision": "remove"}, headers=h)
    assert same.status_code == 422
    other = api.post("/api/v1/maps/prerequisites/label", json={"topic_id": str(uuid.uuid4()), "needs_topic_id": t1,
                                                               "decision": "confirm"}, headers=h)
    assert other.status_code == 404


def test_finding_quoted_links_never_undoes_a_decision(site) -> None:
    h = site["h"]
    site["llm"].replies = [{"relations": [rel()]}]
    r = api.post("/api/v1/maps/prerequisites/find", json={"subject_id": site["s1"]}, headers=h)
    assert r.status_code == 200 and r.json()["found"] == 1, r.text
    api.post("/api/v1/maps/prerequisites/label", json={"topic_id": site["t2"], "needs_topic_id": site["t1"],
                                                       "decision": "remove"}, headers=h)
    site["llm"].replies = [{"relations": [rel()]}]
    again = api.post("/api/v1/maps/prerequisites/find", json={"subject_id": site["s1"]}, headers=h).json()
    assert again["found"] == 0
    stored = list(site["fake"].tables["topic_prerequisites"].values())
    assert len(stored) == 1 and stored[0]["status"] == "removed"


def test_a_busy_ai_and_no_syllabus_are_said_plainly(site) -> None:
    h = site["h"]
    site["llm"].replies = [ProviderError("p", "busy"), ProviderError("p", "busy")]
    busy = api.post("/api/v1/maps/build", json={"unit_id": site["u1"]}, headers=h)
    assert busy.status_code == 503 and busy.json()["error"]["code"] == "AI_BUSY"
    none = api.post("/api/v1/maps/prerequisites/find", json={"subject_id": site["s2"]}, headers=h)
    assert none.status_code == 422 and none.json()["error"]["code"] == "NO_SYLLABUS"


def test_an_archived_subject_is_refused_plainly(site) -> None:
    site["fake"].tables["subjects"][site["s1"]]["archived_at"] = "2026-12-01"
    for path, body in (("build", {"unit_id": site["u1"]}), ("prerequisites/find", {"subject_id": site["s1"]})):
        r = api.post(f"/api/v1/maps/{path}", json=body, headers=site["h"])
        assert r.status_code == 422 and r.json()["error"]["code"] == "WRONG_CONTEXT"


def test_an_advanced_topic_map_links_the_papers_already_found(site) -> None:
    site["fake"].tables["topic_sources"] = {"x": {"id": "x", "topic_id": site["t1"], "wiki": [], "papers": [
        {"title": "Stacks in practice", "url": "https://arxiv.org/abs/2401.00001", "text": "..."}, {"title": "No link"}]}}
    graph = api.post("/api/v1/maps/build", json={"topic_id": site["t1"], "level": "advanced"},
                     headers=site["h"]).json()["map"]["graph"]
    papers = [n for n in graph["nodes"] if n["type"] == "paper"]
    assert [p["url"] for p in papers] == ["https://arxiv.org/abs/2401.00001"]
    assert any(e["kind"] == "research" and e["source"] == papers[0]["id"] for e in graph["edges"])
    mine = api.post("/api/v1/maps", json={"title": "Mine", "graph": graph}, headers=site["h"]).json()["map"]["graph"]
    assert any(n["origin"] == "research" for n in mine["nodes"])  # kept when the student saves a copy


def test_the_concept_panel_collects_what_the_student_has(site) -> None:
    t1 = site["t1"]
    fake = site["fake"]
    fake.tables["topic_articles"] = {"a": {"id": "a", "topic_id": t1, "language": "en-IN", "level": "moderate",
                                           "status": "ready", "content": {"summary": "Stacks keep order.", "key_terms": [
                                               {"term": "Call frame", "definition": "The record of one call.",
                                                "sources": ["M1"]}]},
                                           "sources": [{"id": "M1", "title": "DS notes", "material_id": "m1", "page": 4}]}}
    fake.tables["notes"] = {"n": {"id": "n", "context_id": site["ctx"], "topic_id": None, "title": "Calls",
                                  "body": "Each call frame holds the return address.", "updated_at": "2026-12-01"},
                            "o": {"id": "o", "context_id": site["ctx"], "topic_id": None, "title": "Graphs", "body": "BFS",
                                  "updated_at": "2026-12-01"}}
    fake.tables["material_topic_mappings"] = {"m": {"id": "m", "material_id": "m1", "topic_id": t1, "location_from": 4,
                                                    "location_to": 5, "status": "verified",
                                                    "materials": {"title": "DS notes", "deleted_at": None}}}
    fake.tables["practice_questions"] = {"q": {"id": "q", "context_id": site["ctx"], "topic_id": t1}}
    r = api.get("/api/v1/maps/concept", params={"label": "call frames", "topic_id": t1}, headers=site["h"])
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["explanation"]["text"] == "The record of one call." and body["explanation"]["sources"][0]["page"] == 4
    assert [n["title"] for n in body["notes"]] == ["Calls"]
    assert body["pages"][0]["material_id"] == "m1" and body["practice_questions"] == 1 and body["revision_cards"] == 0
