"""Precise topic links: mapping features, the suggestion pipeline (scorer + section reading + strict check), storage."""

import asyncio
import uuid

import httpx
import numpy as np

from app.linking import suggest as linking
from app.ml import mapping
from tests.authkit import FakePostgrest


def run(coro):
    return asyncio.run(coro)


def unit(v):
    v = np.asarray(v, dtype=np.float32)
    return v / np.linalg.norm(v)


# ----------------------------------------------------------------------------------------------- features
def test_topic_names_lose_generic_openings() -> None:
    assert mapping.clean_topic("Introduction to Artificial Intelligence") == "Artificial Intelligence"
    assert mapping.clean_topic("Natural Language Processing (NLP) basics") == "Natural Language Processing (NLP)"
    assert mapping.clean_topic("Types of agents") == "agents"
    assert mapping.clean_topic("History and evolution") == "History and evolution"


def test_features_rank_topics_per_page_and_let_short_slides_inherit_their_section() -> None:
    topics = ["Breadth-first search", "Sorting"]
    pages = ["Breadth-first search explores level by level with a queue.", "Queue", "Sorting puts items in order."]
    t = np.vstack([unit([1, 0, 0]), unit([0, 1, 0])])
    chunks = [unit([0.9, 0.1, 0])[None, :], unit([0.3, 0.3, 0.9])[None, :], unit([0.05, 1, 0])[None, :]]
    f = mapping.pair_features(topics, pages, topic_embeddings=t, context_embeddings=t, chunk_embeddings=chunks).features
    idx = {name: i for i, name in enumerate(mapping.FEATURES)}
    assert f.shape == (3, 2, len(mapping.FEATURES))
    assert f[0, 0, idx["cos_rank"]] == 1.0 and f[0, 1, idx["cos_rank"]] == 0.5
    assert f[0, 0, idx["cos_margin"]] > 0 > f[0, 1, idx["cos_margin"]]
    assert f[0, 0, idx["phrase"]] == 1.0 and f[2, 1, idx["coverage"]] == 1.0
    # the bare "Queue" slide is ambiguous alone, but its neighbour pulls it towards BFS
    assert f[1, 0, idx["cos_win"]] > f[1, 0, idx["cos_max"]]


def test_page_ranges_join_close_pages_and_quotes_pick_the_telling_sentence() -> None:
    assert linking.ranges([3, 4, 5, 9, 11, 12]) == [(3, 5), (9, 12)]
    text = "Agenda for today. Breadth-first search uses a FIFO queue to visit nodes level by level. Questions?"
    assert linking.quote(text, "Breadth-first search") == "Breadth-first search uses a FIFO queue to visit nodes level by level."


# ----------------------------------------------------------------------------------------------- pipeline
class FakeScorer:
    page_threshold, topic_threshold, version = 0.6, 0.7, "test"

    def __init__(self, probs):
        self.probs = np.asarray(probs, dtype=np.float32)

    def probabilities(self, feats):
        return self.probs


class FakeGroq:
    configured = True
    reasoning_model, tools_model, vision_model = "big", "small", "qwen"

    def __init__(self, outline, verdicts):
        self.outline, self.verdicts, self.prompts = outline, verdicts, []

    async def chat_json(self, model, system, prompt, *, max_tokens, temperature=0.3, reasoning=None):
        self.prompts.append((model, temperature, prompt))
        if "SYLLABUS TOPICS" in prompt:
            return {"links": self.outline}
        topic = prompt.split("SYLLABUS TOPIC: ", 1)[1].split(" (", 1)[0]
        return self.verdicts[topic]


TOPICS = [{"id": "t-intro", "title": "Introduction to AI", "unit_label": "Unit 1"},
          {"id": "t-hist", "title": "History and evolution", "unit_label": "Unit 1"},
          {"id": "t-robot", "title": "Robotics", "unit_label": "Unit 5"},
          {"id": "t-ethics", "title": "Ethical AI", "unit_label": "Unit 5"},
          {"id": "t-search", "title": "Uninformed search", "unit_label": "Unit 2"}]
PAGES = [(1, "Course: AI. Topic: Introduction to AI"), (2, "What is intelligence? The ability to learn and solve problems."),
         (3, "Definitions of AI: making intelligent machines."), (4, "History of AI: 1956 Dartmouth meeting."),
         (5, "Robots: Honda humanoid robot walks and climbs stairs."), (6, "Self assessment: is AI ethical?")]


def setup(monkeypatch, probs, outline, verdicts):
    import app.providers.registry as registry

    groq = FakeGroq(outline, verdicts)
    monkeypatch.setattr(registry, "get_groq_services", lambda: groq)
    monkeypatch.setattr(linking, "get_mapping_scorer", lambda: FakeScorer(probs))
    monkeypatch.setattr(linking, "pair_features", lambda *a, **k: type("S", (), {"features": None})())
    return groq


def test_a_daily_groq_limit_is_not_waited_for_gemini_answers(monkeypatch) -> None:
    """Found 2026-12-06: with Groq's daily allowance used up, linking slept and retried for minutes."""
    import app.providers.registry as registry
    from app.providers.base import ProviderError

    class Limited:
        configured = True

        async def chat_json(self, model, system, prompt, **kw):
            err = ProviderError("groq", "HTTP 429: tokens per day")
            err.retry_after = 600.0
            raise err

    class Flash:
        configured = True
        calls = []

        async def generate(self, prompt, **kw):
            self.calls.append(kw)
            return '{"verdict": "teaches", "pages": [2]}'

    slept = []

    async def no_sleep(s):
        slept.append(s)

    monkeypatch.setattr(registry, "get_groq_services", lambda: Limited())
    monkeypatch.setattr(registry, "get_gemini_fast", lambda: Flash())
    monkeypatch.setattr(linking.asyncio, "sleep", no_sleep)
    data = run(linking._groq_json("system", "prompt", ["big", "small"], max_tokens=300))
    assert data == {"verdict": "teaches", "pages": [2]}
    assert slept == [] and Flash.calls[0]["json_mode"] is True and Flash.calls[0]["temperature"] == 0.0

    # A short per-minute limit is still waited out once before Gemini is asked.
    class Minute(Limited):
        async def chat_json(self, model, system, prompt, **kw):
            err = ProviderError("groq", "HTTP 429: tokens per minute")
            err.retry_after = 4.0
            raise err

    monkeypatch.setattr(registry, "get_groq_services", lambda: Minute())
    assert run(linking._groq_json("system", "prompt", ["big"], max_tokens=300))["verdict"] == "teaches"
    assert slept == [5.0]


def test_sections_teach_partial_claims_are_checked_and_mentions_are_dropped(monkeypatch) -> None:
    probs = np.zeros((6, 5))
    probs[1:3, 0] = 0.9  # the scorer agrees on the introduction
    probs[2, 4] = 0.75  # and wrongly likes "Uninformed search" on page 3 — the check will drop it
    outline = [{"topic": "T1", "pages": [2, 3], "strength": "teaches", "reason": "Slides 2-3 define AI."},
               {"topic": "T2", "pages": [4], "strength": "teaches", "reason": "Slide 4 gives the history."},
               {"topic": "T3", "pages": [5], "strength": "covers_part", "reason": "A robot example."},
               {"topic": "T4", "pages": [6], "strength": "covers_part", "reason": "Asks about ethics."},
               {"topic": "T9", "pages": [2], "strength": "teaches", "reason": "no such topic"}]
    verdicts = {"Robotics": {"verdict": "covers_part", "pages": [5], "reason": "Slide 5 shows a walking robot."},
                "Ethical AI": {"verdict": "mentions", "pages": [], "reason": "Only a question."},
                "Uninformed search": {"verdict": "unrelated", "pages": [], "reason": "About AI definitions."}}
    groq = setup(monkeypatch, probs, outline, verdicts)
    found = run(linking.propose("Intro deck", "pptx", PAGES, TOPICS, "AI"))
    by = {p.topic_id: p for p in found}
    assert set(by) == {"t-intro", "t-hist", "t-robot"}  # ethics only mentioned; search unrelated; T9 invalid
    assert by["t-intro"].pages == [2, 3] and by["t-intro"].found_by == ["section reading", "mapping model"]
    assert by["t-intro"].score >= 0.9 and by["t-hist"].score == 0.7  # agreement raises confidence
    assert by["t-robot"].strength == "covers_part" and by["t-robot"].reason == "Slide 5 shows a walking robot."
    assert by["t-intro"].evidence[0]["page"] in (2, 3) and by["t-intro"].evidence[0]["quote"]
    assert all(temp == 0.0 for _, temp, _ in groq.prompts)  # repeatable: same deck, same links


def test_without_any_language_model_only_very_strong_scores_pass(monkeypatch) -> None:
    import app.providers.registry as registry

    probs = np.zeros((6, 5))
    probs[1:3, 0] = 0.95
    probs[3, 1] = 0.72  # above the page threshold but not strong enough to trust unchecked
    monkeypatch.setattr(registry, "get_groq_services", lambda: type("G", (), {"configured": False})())
    monkeypatch.setattr(linking, "get_mapping_scorer", lambda: FakeScorer(probs))
    monkeypatch.setattr(linking, "pair_features", lambda *a, **k: type("S", (), {"features": None})())
    found = run(linking.propose("Intro deck", "pptx", PAGES, TOPICS, "AI"))
    assert [(p.topic_id, p.pages, p.found_by) for p in found] == [("t-intro", [2, 3], ["mapping model"])]
    assert "Slides 2–3" in found[0].reason  # a plain rule-based reason when no model wrote one


# ----------------------------------------------------------------------------------------------- storage
def db_with(fake):
    from app.db.supabase import SupabaseRest

    return SupabaseRest("https://x.supabase.co", "sb_publishable_test", "jwt",
                        client=httpx.AsyncClient(transport=httpx.MockTransport(fake.handler)))


def test_suggestions_are_stored_decided_links_never_move_and_rejected_topics_stay_rejected(monkeypatch) -> None:
    fake = FakePostgrest()
    material_id, version_id, sv, subject_id = (str(uuid.uuid4()) for _ in range(4))
    m_intro, m_ethics, m_old = (str(uuid.uuid4()) for _ in range(3))
    fake.tables["materials"] = {material_id: {"id": material_id, "title": "Intro deck", "kind": "pptx", "subject_id": subject_id,
                                              "current_version_id": version_id, "deleted_at": None, "link_mode": "suggest"}}
    fake.tables["material_topic_mappings"] = {
        m_intro: {"id": m_intro, "material_id": material_id, "topic_id": "t-intro", "status": "verified",
                    "method": "manual", "location_kind": "whole", "location_from": None, "location_to": None},
        m_ethics: {"id": m_ethics, "material_id": material_id, "topic_id": "t-ethics", "status": "rejected",
                     "method": "automatic", "location_kind": "slide", "location_from": 6, "location_to": 6},
        "m-flag": {"id": "11111111-1111-1111-1111-111111111111", "material_id": material_id, "topic_id": "t-robot",
                   "status": "verified", "method": "manual", "location_kind": "whole", "location_from": None,
                   "location_to": None},
        m_old: {"id": m_old, "material_id": material_id, "topic_id": "t-search", "status": "suggested",
                  "method": "automatic", "location_kind": "slide", "location_from": 3, "location_to": 3},
    }

    async def versions(db, subject_id):
        return [{"id": sv, "is_active": True}]

    async def parts(db, version_id):
        return [{"id": "u1", "number": 1, "title": "Intro"}], [{"id": t["id"], "title": t["title"], "unit_id": "u1"}
                                                               for t in TOPICS], []

    async def pages(db, ids):
        return [{"page_no": n, "text": t} for n, t in PAGES]

    async def subject(db, sid):
        return {"name": "AI"}

    seen = {}

    async def fake_propose(title, kind, pages_, topics, subject_name, *, only=None, skip=None):
        seen["skip"] = skip
        return [linking.Proposal("t-intro", [2, 3], "teaches", "Slides 2-3 define AI.", 0.95, ["section reading"],
                                 [{"page": 2, "score": 0.9, "quote": "What is intelligence?"}]),
                linking.Proposal("t-hist", [4], "teaches", "Slide 4 gives the history.", 0.7, ["section reading"], [])]

    monkeypatch.setattr(linking.curriculum_repo, "versions", versions)
    monkeypatch.setattr(linking.curriculum_repo, "version_parts", parts)
    monkeypatch.setattr(linking.curriculum_repo, "get_subject", subject)
    monkeypatch.setattr(linking.knowledge_repo, "pages_for_versions", pages)
    monkeypatch.setattr(linking, "propose", fake_propose)
    monkeypatch.setattr(linking, "get_mapping_scorer", lambda: None)
    summary = run(linking.suggest(db_with(fake), uuid.UUID(material_id)))

    rows = fake.tables["material_topic_mappings"]
    assert summary["status"] == "done" and summary["suggested"] == 1 and summary["updated"] == 1
    assert seen["skip"] == {"t-ethics"}  # a rejected topic is never proposed again
    intro = rows[m_intro]  # the student's own link keeps its place; Nexora adds why and where
    assert (intro["status"], intro["location_kind"]) == ("verified", "whole")
    assert intro["reason"] == "Slides 2-3 define AI." and intro["evidence"][0]["page"] == 2
    new = next(r for r in rows.values() if r["topic_id"] == "t-hist")
    assert (new["status"], new["method"], new["location_kind"], new["location_from"], new["location_to"]) == (
        "suggested", "automatic", "slide", 4, 4)
    assert m_old not in rows and summary["withdrawn"] == 1  # a stale suggestion is withdrawn
    assert rows[m_ethics]["status"] == "rejected"
    actions = [h["action"] for h in fake.tables["material_mapping_history"].values()]
    assert sorted(actions) == ["created", "removed"]
    robot = rows["m-flag"]  # confirmed by the student but no page teaches it: kept, and honestly flagged
    assert robot["status"] == "verified" and "found none that teaches this topic" in robot["reason"]
