"""11R: parent/child passages, topic tags from links, embeddings with reuse, re-tagging, search, the re-embed sweep."""

from __future__ import annotations

import asyncio
import uuid

import pytest
from fastapi.testclient import TestClient

from app.documents import chunking
from app.main import app
from app.vectors import index, open_corpus, spaces
from app.vectors import search as vector_search
from tests.authkit import FakePostgrest, SigningKey, install, mint
from tests.test_jobs import BASE, fake_client, scoped

api = TestClient(app)


def run(coro):
    return asyncio.run(coro)


# ------------------------------------------------------------------------------------------------- chunking
def test_token_estimates_for_english_and_indian_scripts() -> None:
    assert chunking.estimate_tokens("breadth first search uses a queue") == 8  # 6 words × 1.3
    assert 8 <= chunking.estimate_tokens("அகல முதல் தேடல் வரிசையைப் பயன்படுத்துகிறது") <= 16


def test_parents_and_children_follow_sections_and_keep_pages() -> None:
    units = [(n, ["Unit 1", "Search"], f"Slide {n}: " + "breadth first search explores level by level. " * 12)
             for n in range(1, 9)]
    units += [(n, ["Unit 2", "Logic"], f"Slide {n}: " + "propositional logic uses truth tables. " * 12)
              for n in range(9, 13)]
    parents = chunking.build(units, child_tokens=300, parent_tokens=1200)
    assert all(p.kind == "parent" and p.children for p in parents)
    # a new top section starts a new passage once the current one is reasonably full
    assert any(p.section_path[:1] == ["Unit 2"] and p.page_from == 9 for p in parents)
    children = [c for p in parents for c in p.children]
    assert [c.seq for c in children] == list(range(1, len(children) + 1))
    assert all(c.tokens <= 400 for c in children) and all(p.tokens <= 1300 for p in parents)
    covered = sorted({n for c in children for n in range(c.page_from, c.page_to + 1)})
    assert covered == list(range(1, 13))
    assert children[0].embed_text().startswith("Unit 1 › Search\n")


def test_a_long_block_is_cut_at_sentences_and_plain_text_split_keeps_spans() -> None:
    long = " ".join(f"Sentence number {i} explains one part of the algorithm." for i in range(120))
    parents = chunking.build([(4, [], long)])
    children = [c for p in parents for c in p.children]
    assert len(children) >= 3 and all(c.page_from == c.page_to == 4 for c in children)
    assert all(c.text.endswith(".") for c in children)
    spans = chunking.split_plain(long)
    assert len(spans) >= 3 and all(long[a:b].strip() == t for a, b, t in spans)


# ------------------------------------------------------------------------------------------------- topic tags
def test_passages_inherit_topics_of_overlapping_links_and_verified_ones_are_kept_apart() -> None:
    links = [{"topic_id": "t-search", "status": "verified", "location_from": 2, "location_to": 21},
             {"topic_id": "t-history", "status": "suggested", "location_from": 22, "location_to": 24},
             {"topic_id": "t-intro", "status": "verified", "location_from": None, "location_to": None},
             {"topic_id": "t-no", "status": "rejected", "location_from": 1, "location_to": 39}]
    assert index.topic_tags(20, 23, links) == (["t-history", "t-intro", "t-search"], ["t-intro", "t-search"])
    assert index.topic_tags(30, 31, links) == (["t-intro"], ["t-intro"])


# ------------------------------------------------------------------------------------------------- indexing
class FakeEmbedder:
    def __init__(self) -> None:
        self.calls: list[list[str]] = []

    async def embed_documents(self, texts):
        self.calls.append(list(texts))
        return [[0.1, 0.2, 0.3] for _ in texts]

    async def embed_query(self, text):
        return [0.3, 0.2, 0.1]


@pytest.fixture
def env(monkeypatch):
    fake, user = FakePostgrest(), str(uuid.uuid4())
    m, v = str(uuid.uuid4()), str(uuid.uuid4())
    fake.tables["embedding_spaces"] = {"1": {"id": 1, "key": "gemini:x:768", "provider": "gemini", "model": "x",
                                             "dim": 768, "is_active": True}}
    fake.tables["document_elements"] = {
        str(i): {"id": str(i), "user_id": user, "material_version_id": v, "page_no": i, "seq": 1, "kind": "paragraph",
                 "text": f"Slide {i}: " + "an agent senses and acts on its environment. " * 20,
                 "section_path": ["Agents"]} for i in range(1, 7)}
    fake.tables["material_topic_mappings"] = {"k": {"id": "k", "user_id": user, "material_id": m, "topic_id": "t1",
                                                    "status": "verified", "location_from": 1, "location_to": 3}}
    model = FakeEmbedder()
    monkeypatch.setattr(spaces, "embedder", lambda space: model)
    spaces.forget()
    yield {"fake": fake, "db": scoped(fake, user), "m": m, "v": v, "user": user, "model": model}
    spaces.forget()


def test_index_splits_tags_and_embeds_then_a_reread_reuses_vectors(env) -> None:
    out = run(index.index(env["db"], env["m"], env["v"]))
    chunks = env["fake"].tables["material_chunks"]
    children = [c for c in chunks.values() if c["kind"] == "child"]
    assert out["passages"] == len(children) >= 2 and out["embedded"] == len(children) and out["reused"] == 0
    assert all(c["user_id"] == env["user"] for c in chunks.values())
    first = next(c for c in children if c["page_from"] == 1)
    assert first["topic_ids"] == ["t1"] and first["verified_topic_ids"] == ["t1"]
    last = max(children, key=lambda c: c["page_to"])
    if last["page_from"] > 3:
        assert last["topic_ids"] == []
    vectors = env["fake"].tables["chunk_embeddings"]
    assert len(vectors) == len(children) and all(e["embedding"].startswith("[0.1") for e in vectors.values())
    assert env["model"].calls[0][0].startswith("Agents\n")  # section title in front of the embedded text
    # reading again: identical passages reuse their vectors, the model is not called again
    calls = len(env["model"].calls)
    fake = env["fake"]
    old = {c["id"]: c["text_sha"] for c in children}
    # (the fake database has no cascade: keep the old vectors addressable by text, as the real reuse query does)
    reuse = {sha: e["embedding"] for cid, sha in old.items() for e in vectors.values() if e["chunk_id"] == cid}

    async def reusable(db, shas, space_id):
        return {s: reuse[s] for s in shas if s in reuse}

    import app.vectors.index as idx
    original = idx._reusable
    idx._reusable = reusable
    try:
        fake.tables["chunk_embeddings"] = {}
        again = run(index.index(env["db"], env["m"], env["v"]))
    finally:
        idx._reusable = original
    assert again["reused"] == again["passages"] and again["embedded"] == 0 and len(env["model"].calls) == calls


def test_retag_after_links_change(env) -> None:
    run(index.index(env["db"], env["m"], env["v"]))
    env["fake"].tables["material_topic_mappings"]["k"]["status"] = "suggested"
    changed = run(index.retag(env["db"], env["m"], env["v"]))
    assert changed >= 1
    tagged = [c for c in env["fake"].tables["material_chunks"].values() if c["topic_ids"]]
    assert tagged and all(c["verified_topic_ids"] == [] for c in tagged)


def test_without_an_active_space_passages_are_kept_and_wait_for_vectors(env) -> None:
    env["fake"].tables["embedding_spaces"]["1"]["is_active"] = False
    spaces.forget()
    out = run(index.index(env["db"], env["m"], env["v"]))
    assert out["passages"] >= 2 and out.get("waiting") == 1 and not env["fake"].tables.get("chunk_embeddings")


def test_index_job_turns_a_rate_limit_into_a_later_retry(env, monkeypatch) -> None:
    from app.providers.base import ProviderError
    from app.worker import handlers, queue

    env["fake"].tables["materials"] = {env["m"]: {"id": env["m"], "user_id": env["user"], "current_version_id": env["v"],
                                                  "deleted_at": None}}
    env["fake"].tables["processing_jobs"] = {"j": {"id": "j", "stages": []}}

    async def busy(texts):
        err = ProviderError("gemini", "HTTP 429")
        err.retry_after = 42
        raise err

    monkeypatch.setattr(env["model"], "embed_documents", busy)
    from app.db.service_client import ServiceRest

    progress = queue.Progress(ServiceRest(BASE, "k", client=fake_client(env["fake"])), {"id": "j", "stages": []})
    with pytest.raises(handlers.RetryLater) as raised:
        run(handlers.index_material(env["db"], None, {"target": {"material_id": env["m"]}}, progress))
    assert raised.value.seconds == 42
    assert env["fake"].tables["material_chunks"]  # the passages are saved; only the vectors come later


# ------------------------------------------------------------------------------------------------- search API
def test_search_endpoint_embeds_the_question_and_returns_passages_with_pages(monkeypatch) -> None:
    key, fake = SigningKey(), FakePostgrest()
    m = str(uuid.uuid4())
    fake.tables["embedding_spaces"] = {"1": {"id": 1, "key": "gemini:x:768", "provider": "gemini", "model": "x",
                                             "dim": 768, "is_active": True}}
    fake.tables["materials"] = {m: {"id": m, "title": "Introduction to AI", "kind": "pptx"}}
    sent = {}

    def match(args):
        sent.update(args)
        return [{"chunk_id": "c", "parent_id": "p", "material_id": m, "material_version_id": "v", "page_from": 12,
                 "page_to": 13, "text": "In a Turing test the interrogator …", "topic_ids": ["t"],
                 "verified_topic_ids": [], "similarity": 0.8123}]

    fake.rpcs["match_chunks"] = match
    model = FakeEmbedder()
    monkeypatch.setattr(spaces, "embedder", lambda space: model)
    spaces.forget()
    reset = install(app, [key], fake)
    try:
        body = api.get("/api/v1/search", params={"q": "what is the turing test", "k": 5},
                       headers={"Authorization": f"Bearer {mint(key)}"}).json()
    finally:
        reset()
        spaces.forget()
    assert body["results"] == [{"material_id": m, "title": "Introduction to AI", "kind": "pptx", "page_from": 12,
                                "page_to": 13, "text": "In a Turing test the interrogator …", "topic_ids": ["t"],
                                "confirmed_topic_ids": [], "score": 0.812}]
    assert sent["p_space"] == 1 and sent["p_k"] == 5 and sent["p_query"] == "[0.300000,0.200000,0.100000]"


def test_search_without_an_active_space_is_empty_not_an_error(env) -> None:
    env["fake"].tables["embedding_spaces"]["1"]["is_active"] = False
    spaces.forget()
    assert run(vector_search.search(env["db"], "agents")) == {"space": None, "results": []}


# ------------------------------------------------------------------------------------------------- sweep + open corpus
def test_sweep_indexes_files_without_passages_and_embeds_passages_without_vectors() -> None:
    from app.worker.runner import Worker

    fake = FakePostgrest()
    u1, u2 = str(uuid.uuid4()), str(uuid.uuid4())
    fake.rpcs["materials_needing_work"] = lambda args: [{"user_id": u1, "material_id": "m1", "need": "embed"},
                                                        {"user_id": u2, "material_id": "m2", "need": "index"}]
    w = Worker(BASE, "sb_secret_x", client=fake_client(fake))
    assert run(w.sweep()) == 2
    jobs = sorted(fake.tables["processing_jobs"].values(), key=lambda j: j["target"]["material_id"])
    assert [(j["user_id"], j["kind"], j["target"]) for j in jobs] == [
        (u1, "index_material", {"material_id": "m1", "retag": True}),  # vectors only
        (u2, "index_material", {"material_id": "m2"})]  # build its passages first


def test_passages_from_pages_with_instructions_to_an_ai_are_flagged(env) -> None:
    """09R promised such pages stay out of AI answers; search skips flagged passages (match_chunks: not c.flagged)."""
    env["fake"].tables["material_pages"] = {
        "p5": {"id": "p5", "user_id": env["user"], "material_version_id": env["v"], "page_no": 5, "injection_score": 0.97},
        "p2": {"id": "p2", "user_id": env["user"], "material_version_id": env["v"], "page_no": 2, "injection_score": 0.1}}

    run(index.index(env["db"], env["m"], env["v"]))
    children = [c for c in env["fake"].tables["material_chunks"].values() if c["kind"] == "child"]
    for c in children:
        assert c["flagged"] == (c["page_from"] <= 5 <= c["page_to"])
    assert any(c["flagged"] for c in children) and not all(c["flagged"] for c in children)


def test_every_link_change_path_refreshes_passage_topics(monkeypatch) -> None:
    """Find topics in this file, Find pages in my materials and moving a material to another subject all change
    links — each must queue a re-tag, or search would filter by stale topics."""
    import app.linking.suggest as suggest_mod

    key, fake = SigningKey(), FakePostgrest()
    m, ctx, s1, s2 = (str(uuid.uuid4()) for _ in range(4))
    fake.tables["materials"] = {m: {"id": m, "title": "Deck", "kind": "pptx", "status": "ready", "context_id": ctx,
                                    "subject_id": s1, "deleted_at": None, "created_at": "x", "updated_at": "x",
                                    "relevance_status": "accepted", "current_version_id": None}}
    fake.tables["subjects"] = {s2: {"id": s2, "context_id": ctx, "name": "Other", "archived_at": None}}

    async def fake_suggest(db, material_id, topic_ids=None):
        return {"status": "done", "suggested": 1}

    monkeypatch.setattr(suggest_mod, "suggest", fake_suggest)
    reset = install(app, [key], fake)
    h = {"Authorization": f"Bearer {mint(key)}"}
    try:
        api.post(f"/api/v1/materials/{m}/links/suggest", headers=h)
        retags = [j for j in fake.tables.get("processing_jobs", {}).values() if j["target"].get("retag")]
        assert [j["target"]["material_id"] for j in retags] == [m]
        fake.tables["processing_jobs"].clear()
        api.patch(f"/api/v1/materials/{m}", json={"subject_id": s2}, headers=h)
        retags = [j for j in fake.tables.get("processing_jobs", {}).values() if j["target"].get("retag")]
        assert [j["target"]["material_id"] for j in retags] == [m]
    finally:
        reset()


def test_open_passages_need_a_licence_and_link_and_store_no_student_data(monkeypatch) -> None:
    fake = FakePostgrest()
    fake.tables["embedding_spaces"] = {"1": {"id": 1, "key": "k", "provider": "gemini", "model": "x", "dim": 768,
                                             "is_active": True}}
    from app.db.service_client import ServiceRest

    monkeypatch.setattr(open_corpus, "_service", lambda: ServiceRest(BASE, "k", client=fake_client(fake)))
    monkeypatch.setattr(spaces, "embedder", lambda space: FakeEmbedder())
    spaces.forget()
    made = run(open_corpus.store([
        {"kind": "wikipedia", "title": "Turing test", "url": "https://en.wikipedia.org/wiki/Turing_test",
         "license": "CC BY-SA 4.0", "text": "The Turing test is a test of a machine's ability…"},
        {"kind": "material", "title": "my slides", "url": "", "license": "", "text": "private"},
        {"kind": "paper", "title": "A paper", "url": "https://arxiv.org/abs/1", "license": "CC0", "text": "Abstract"},
    ]))
    spaces.forget()
    rows = list(fake.tables["open_chunks"].values())
    assert sorted(r["source"] for r in rows) == ["arxiv", "wikipedia"] and made == 2
    assert not any("private" in r["text"] for r in rows)
    assert all(set(r) <= {"id", "source", "language", "title", "url", "license", "text", "text_sha", "created_at",
                          "updated_at", "open_chunk_embeddings"} for r in rows)


def test_the_same_open_passage_under_several_topics_is_stored_once(monkeypatch) -> None:
    """Regression: one upsert may not touch a row twice — duplicates across topics made the whole batch fail."""
    fake = FakePostgrest()
    fake.tables["embedding_spaces"] = {"1": {"id": 1, "key": "k", "provider": "local", "model": "x", "dim": 384,
                                             "is_active": True}}
    from app.db.service_client import ServiceRest

    monkeypatch.setattr(open_corpus, "_service", lambda: ServiceRest(BASE, "k", client=fake_client(fake)))
    model = FakeEmbedder()
    monkeypatch.setattr(spaces, "embedder", lambda space: model)
    spaces.forget()
    same = {"kind": "wikipedia", "title": "AI", "url": "https://en.wikipedia.org/wiki/AI", "license": "CC BY-SA 4.0",
            "text": "Artificial intelligence is intelligence shown by machines."}
    made = run(open_corpus.store([same, dict(same), dict(same)]))
    spaces.forget()
    posted = [r for r in fake.requests if r.method == "POST" and r.url.path.endswith("/open_chunks")]
    import json

    assert made == 1 and len(json.loads(posted[0].content)) == 1 and model.calls == [[same["text"]]]


# ------------------------------------------------------------------------------------------------- second review
def test_reads_page_past_the_databases_1000_row_limit(env) -> None:
    """Supabase returns at most 1000 rows per request; a long textbook has more elements than that."""
    fake, v, user = env["fake"], env["v"], env["user"]
    fake.tables["document_elements"] = {
        f"e{i:05d}": {"id": f"e{i:05d}", "user_id": user, "material_version_id": v, "page_no": i, "seq": 1,
                      "kind": "paragraph", "text": f"Page {i} explains topic number {i}.", "section_path": []}
        for i in range(1, 2501)}
    rows = run(env["db"].select_all("document_elements", {"select": "id", "material_version_id": f"eq.{v}"}))
    assert len(rows) == 2500
    out = run(index.index(env["db"], env["m"], env["v"]))
    children = [c for c in fake.tables["material_chunks"].values() if c["kind"] == "child"]
    assert max(c["page_to"] for c in children) == 2500 and out["embedded"] == len(children)


def test_a_whole_file_link_tags_every_passage_even_with_an_old_range() -> None:
    links = [{"topic_id": "t-all", "status": "verified", "location_kind": "whole", "location_from": 1, "location_to": 2}]
    assert index.topic_tags(30, 31, links) == (["t-all"], ["t-all"])


def test_text_without_spaces_is_measured_split_and_never_cut_short() -> None:
    blob = "x" * 60000  # OCR run / formula / URL soup: one "word"
    assert chunking.estimate_tokens(blob) >= 15000
    assert chunking.estimate_tokens("机器学习" * 100) >= 400  # Chinese: about one token per character
    parents = chunking.build([(1, [], blob)])
    kids = [c for p in parents for c in p.children]
    assert all(len(c.text) <= chunking.MAX_CHUNK_CHARS for c in parents + kids)
    assert sum(len(c.text) for c in kids) == len(blob)  # nothing lost


def test_vector_reuse_is_keyed_on_what_was_embedded() -> None:
    a = chunking.Chunk("child", 1, 1, 1, ["Unit 1", "Search"], "Same words.", 3)
    b = chunking.Chunk("child", 1, 1, 1, ["Unit 2", "Graphs"], "Same words.", 3)
    assert a.text_sha != b.text_sha and a.text_sha == chunking.sha(a.embed_text())


def _job_env(env):
    from app.db.service_client import ServiceRest
    from app.worker import queue

    env["fake"].tables["materials"] = {env["m"]: {"id": env["m"], "user_id": env["user"],
                                                  "current_version_id": env["v"], "deleted_at": None}}
    env["fake"].tables["processing_jobs"] = {"j": {"id": "j", "stages": []}}
    return queue.Progress(ServiceRest(BASE, "k", client=fake_client(env["fake"])), {"id": "j", "stages": []})


def test_a_link_change_while_the_job_runs_is_not_lost(env, monkeypatch) -> None:
    """Requests made while the job runs are merged into it (one job key per material): the job re-checks at the end."""
    from app.worker import handlers

    progress = _job_env(env)
    real_index, retags = index.index, []

    async def index_then_link_changes(db, material_id, version_id, on_stage=None):
        out = await real_index(db, material_id, version_id, on_stage=on_stage)
        env["fake"].tables["material_topic_mappings"]["k"]["status"] = "rejected"  # the student acts meanwhile
        return out

    real_retag = index.retag

    async def counting_retag(db, material_id, version_id):
        retags.append(version_id)
        return await real_retag(db, material_id, version_id)

    monkeypatch.setattr(index, "index", index_then_link_changes)
    monkeypatch.setattr(index, "retag", counting_retag)
    run(handlers.index_material(env["db"], None, {"target": {"material_id": env["m"]}}, progress))
    assert retags == [env["v"]]
    assert all(c["topic_ids"] == [] for c in env["fake"].tables["material_chunks"].values())


def test_a_retag_request_before_any_passages_builds_them(env) -> None:
    from app.worker import handlers

    progress = _job_env(env)
    out = run(handlers.index_material(env["db"], None, {"target": {"material_id": env["m"], "retag": True}}, progress))
    assert out["passages"] >= 2 and env["fake"].tables["material_chunks"]


def test_index_and_retag_share_one_job_key(env) -> None:
    run(index.request_index(env["db"], env["m"]))
    run(index.request_retag(env["db"], env["m"]))
    keys = {j["dedupe_key"] for j in env["fake"].tables["processing_jobs"].values()}
    assert keys == {f"index:{env['m']}"}


def test_blank_search_is_refused(monkeypatch) -> None:
    key, fake = SigningKey(), FakePostgrest()
    reset = install(app, [key], fake)
    try:
        r = api.get("/api/v1/search", params={"q": "     "}, headers={"Authorization": f"Bearer {mint(key)}"})
        assert r.status_code == 422 and r.json()["error"]["code"] == "QUERY_TOO_SHORT"
    finally:
        reset()


def test_the_local_model_loads_once_when_asked_twice_at_once() -> None:
    import threading
    import time

    from app.providers.embeddings import LocalEmbeddings

    made = []

    def factory(name):
        made.append(name)
        time.sleep(0.05)
        return object()

    emb = LocalEmbeddings(model="intfloat/multilingual-e5-small", dim=384, encoder_factory=factory)
    threads = [threading.Thread(target=emb._load) for _ in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(made) == 1
