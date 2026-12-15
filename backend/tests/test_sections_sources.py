"""Plan 1 Task 4: Section 1 reads the syllabus, official books and open references; Section 2 reads only the
student's files. Fakes stand in for the retriever, Wikipedia and the cached topic passages (no network, no database)."""

from __future__ import annotations

import ast
import asyncio
from pathlib import Path

import pytest

from app.practice import generate

APP = Path(__file__).resolve().parents[1] / "app"
LONG = "A subnet is a logical subdivision of an IP network. " * 30  # over the 1000 character floor
HIT = {"chunk_id": "c1", "material_id": "m1", "page_from": 1, "page_to": 1}
MINE = {"ref": "S1", "kind": "material", "material_id": "m1", "title": "My notes", "text": LONG, "chunk_ids": ["c1"],
        "page_from": 1, "page_to": 1}
NCERT = {"title": "NCERT Class 10, Science, Ch 2", "url": "https://ncert.nic.in/x", "license": "NCERT",
         "source": "ncert", "text": LONG}


def run(coro):
    return asyncio.run(coro)


@pytest.fixture
def seen(monkeypatch):
    """Call recorders for every source a section could read. `official` and `opens` are what the fakes return."""
    calls: dict = {"retrieve": 0, "wiki": 0, "topic": 0, "official": 0, "official_out": [], "opens_out": []}

    async def retrieve(db, about, **kw):
        calls["retrieve"] += 1
        return {"evidence": "strong", "results": [HIT]}

    async def wiki_sources(about, k):
        calls["wiki"] += 1
        return [{"title": "Subnet", "url": "https://en.wikipedia.org/wiki/Subnet", "license": "CC BY-SA 4.0",
                 "source": "Wikipedia", "text": LONG}]

    async def topic_open(db, topic_id):
        calls["topic"] += 1
        return calls["opens_out"]

    async def official(db, topic_id):
        calls["official"] += 1
        return calls["official_out"]

    async def no_outlines(db, ids):
        return set()

    async def no_levels(db, hits):
        return {}

    async def packed(db, hits, budget):
        return [dict(MINE)]

    async def same(groq, sources):
        return sources

    monkeypatch.setattr(generate.retrieve, "retrieve", retrieve)
    monkeypatch.setattr(generate.wiki, "wiki_sources", wiki_sources)
    monkeypatch.setattr(generate, "topic_open_passages", topic_open)
    monkeypatch.setattr(generate, "official_passages", official)
    monkeypatch.setattr(generate, "syllabus_materials", no_outlines)
    monkeypatch.setattr(generate, "page_levels", no_levels)
    monkeypatch.setattr(generate.pack, "pack", packed)
    monkeypatch.setattr(generate.assistant, "screen", same)
    return calls


def gather(section, **kw):
    return run(generate.gather_sources(None, about="Subnetting", level="moderate", topic_id="t", subject_id="s",
                                       groq=None, section=section, **kw))


def test_section_1_never_reads_the_students_files(seen) -> None:
    got = gather(1)
    assert seen["retrieve"] == 0
    assert got["grounding"] == "general" and got["hits"] == []
    assert all(s["kind"] == "open" for s in got["sources"])


def test_section_1_prefers_the_official_book(seen) -> None:
    seen["official_out"] = [NCERT]
    got = gather(1)
    assert got["grounding"] == "official"
    assert got["sources"][0]["source"] == "ncert" and got["sources"][0]["ref"] == "S1"
    assert got["sources"][1]["source"] == "Wikipedia"  # open references follow the book
    assert seen["retrieve"] == 0


def test_section_2_never_reads_open_sources(seen) -> None:
    got = gather(2)
    assert seen["wiki"] == 0 and seen["topic"] == 0 and seen["official"] == 0
    assert got["grounding"] == "material" and [s["kind"] for s in got["sources"]] == ["material"]


def test_section_2_with_no_files_raises_not_enough_material(seen, monkeypatch) -> None:
    async def nothing(db, about, **kw):
        return {"evidence": "none", "results": []}

    monkeypatch.setattr(generate.retrieve, "retrieve", nothing)
    with pytest.raises(generate.NotEnoughMaterial):
        gather(2)
    assert seen["wiki"] == 0  # no fallback to open sources


def test_section_2_with_only_a_mention_in_the_files_raises(seen, monkeypatch) -> None:
    async def short(db, hits, budget):
        return [{**MINE, "text": "Subnetting is listed in module 3."}]

    monkeypatch.setattr(generate.pack, "pack", short)
    with pytest.raises(generate.NotEnoughMaterial):
        gather(2)
    assert seen["wiki"] == 0


def test_section_2_from_one_file_reads_that_file_only(seen, monkeypatch) -> None:
    asked: dict = {}

    async def retrieve(db, about, **kw):
        asked.update(kw)
        return {"evidence": "strong", "results": [HIT, {**HIT, "chunk_id": "c9", "material_id": "m9"}]}

    monkeypatch.setattr(generate.retrieve, "retrieve", retrieve)
    got = gather(2, material_id="m1")
    assert asked["material_ids"] == ["m1"]  # the search itself is limited to that file
    assert {h["material_id"] for h in got["hits"]} == {"m1"}  # and nothing from another file gets through
    assert got["grounding"] == "material"
    with pytest.raises(ValueError):
        gather(1, material_id="m1")  # Section 1 never reads the student's files
    assert seen["wiki"] == 0


def test_section_is_required_and_keyword_only() -> None:
    with pytest.raises(TypeError):
        run(generate.gather_sources(None, about="x", level="easy", topic_id=None, subject_id=None, groq=None))


def test_every_caller_passes_a_section(monkeypatch) -> None:
    """Call through each service that gathers sources, with a gather_sources that insists on `section`."""
    from app.coach import write
    from app.maps import service
    from app.revision import cards

    asked: list[tuple[str, int]] = []

    async def strict(db, *, about, level, topic_id, subject_id, groq, section, material_id=None):
        asked.append((about, section))
        raise generate.NotEnoughMaterial(about)

    monkeypatch.setattr(generate, "gather_sources", strict)
    place = {"about": "Networks", "topic_id": None, "subject_id": "s", "scope": "subject", "unit_id": None}
    tree = {"id": "s", "name": "Networks", "units": [], "topics": []}
    calls = [
        lambda: service.build(None, place=place, tree=tree, level="easy", llm=None, groq=None),
        lambda: service.expand(None, label="IP", topic_id=None, subject_id="s", about="Networks", level="easy",
                               llm=None, groq=None),
        lambda: cards.material_sources(None, about="IP", level="easy", topic_id=None, subject_id="s", groq=None,
                                       section=2),
        lambda: write.make_task(None, about="IP", question=None, marks=5, level="easy", words=(50, 80),
                                topic_id=None, subject_id="s", language="en", llm=None, groq=None, sarvam=None,
                                section=1),
        lambda: generate.make_questions(None, about="IP", level="easy", count=3, types=None, topic_id=None,
                                        subject_id="s", allowed_topics=None, existing=[], language="en", llm=None,
                                        groq=None, sarvam=None, embedder=None, section=1),
    ]
    for call in calls:
        try:
            run(call())
        except (generate.NotEnoughMaterial, write.NotCovered):
            pass
    assert {s for _, s in asked} <= {1, 2} and len(asked) == 5
    assert [s for _, s in asked[:2]] == [1, 2]  # the map is Section 1; "more about this node" quotes the files
    # the section the caller names is the one that arrives: nothing along the way fixes it
    assert [s for _, s in asked[2:]] == [2, 1, 1]


def test_every_call_site_in_the_app_names_its_section() -> None:
    """The route handlers need a database and the AI to run; read them instead. Any `gather_sources(` call or call to
    a function that forwards `section` must name it."""
    forwards = {"gather_sources", "material_sources", "make_task", "make_questions"}
    missing = []
    for path in APP.rglob("*.py"):
        if path.parent.name == "knowledge":  # its own gather_sources (topic articles) has no section
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Call):
                fn = node.func
                name = fn.attr if isinstance(fn, ast.Attribute) else getattr(fn, "id", "")
                if name in forwards and not any(k.arg == "section" for k in node.keywords):
                    missing.append(f"{path.name}:{node.lineno} {name}")
    assert missing == [], missing
