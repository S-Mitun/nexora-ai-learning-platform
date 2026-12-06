"""14R review (part C): the live official-syllabus lookup never invents a subject."""

from __future__ import annotations

import asyncio
import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.providers.base import LLMResult, ProviderError
from app.services import syllabus_lookup as lookup
from tests.authkit import FakePostgrest, SigningKey, install, mint

OFFICIAL = {"url": "https://www.cisce.org/wp-content/uploads/2026/01/isc-regulations.pdf", "title": "ISC 2028 Regulations",
            "text": "Subjects for ISC 2028. English (compulsory). Physics 861. Chemistry 862. Mathematics 860. "
                    "Biology 863. Accounts 875."}
BLOG = {"url": "https://exam-tips.example.com/isc-subjects", "title": "ISC subjects list", "text": "Physics, Astrology"}


class FakeGroq:
    configured = True
    tools_model, reasoning_model = "small", "large"

    def __init__(self, pages=None, fail: ProviderError | None = None) -> None:
        self.pages = [OFFICIAL, BLOG] if pages is None else pages
        self.fail = fail
        self.calls: list[str | None] = []

    async def browse(self, query, *, instructions, model=None, max_tokens=400):
        self.calls.append(model)
        if self.fail:
            raise self.fail
        return {"answer": "done", "results": [], "pages": self.pages}


class FakeLLM:
    def __init__(self, subjects) -> None:
        self.subjects = subjects
        self.prompts: list[str] = []

    async def complete(self, messages, **kw):
        self.prompts.append(messages[-1].content)
        return LLMResult(text=json.dumps({"subjects": self.subjects}), model="m", provider="p", usage={})


REQ = {"curriculum": "CISCE (ICSE / ISC)", "programme": "Classes 11–12", "department": None, "stream": "Science",
       "term": "Class 11", "regulation": None}


@pytest.fixture(autouse=True)
def fresh():
    lookup._CACHE.clear()
    lookup._RECENT.clear()


def run(coro):
    return asyncio.run(coro)


def test_only_names_printed_in_the_official_page_are_kept() -> None:
    llm = FakeLLM([{"name": "Physics", "code": "861"}, {"name": "  chemistry "}, {"name": "Robotics"},
                   {"name": "Mathematics", "code": "999"}, {"name": "Physics"}, "not a dict"])
    out = run(lookup.lookup(FakeGroq(), llm, REQ))
    assert out["status"] == "found"
    # invented "Robotics" dropped; an invented code dropped; repeats dropped; names copied as given
    assert out["subjects"] == [{"name": "Physics", "code": "861"}, {"name": "chemistry", "code": ""},
                               {"name": "Mathematics", "code": ""}]
    assert out["sources"][0] == {"title": "ISC 2028 Regulations", "url": OFFICIAL["url"], "official": True}
    assert out["sources"][1]["official"] is False
    assert "cisce.org" in llm.prompts[0] and "Physics 861" in llm.prompts[0]  # the page text itself is read


def test_official_pages_are_read_before_other_sites() -> None:
    llm = FakeLLM([{"name": "Physics"}])
    out = run(lookup.lookup(FakeGroq(pages=[BLOG, OFFICIAL]), llm, REQ))
    assert out["sources"][0]["url"] == OFFICIAL["url"] and "cisce.org" in llm.prompts[0]


def test_the_same_lookup_is_remembered() -> None:
    groq, llm = FakeGroq(), FakeLLM([{"name": "Physics"}])
    run(lookup.lookup(groq, llm, REQ))
    run(lookup.lookup(groq, llm, {**REQ, "curriculum": " cisce (icse / isc) "}))
    assert len(groq.calls) == 1


def test_a_busy_search_tries_the_second_model_then_says_unavailable() -> None:
    groq = FakeGroq(fail=ProviderError("groq", "429", retryable=True))
    out = run(lookup.lookup(groq, FakeLLM([]), REQ))
    assert groq.calls == ["small", "large"] and out["status"] == "unavailable" and out["subjects"] == []
    assert run(lookup.lookup(None, FakeLLM([]), REQ))["status"] == "unavailable"


def test_nothing_found_is_said_plainly_with_the_pages_that_were_read() -> None:
    out = run(lookup.lookup(FakeGroq(), FakeLLM([{"name": "Invented subject"}]), REQ))
    assert out["status"] == "not_found" and out["subjects"] == [] and out["sources"]


def test_official_sites_are_recognised() -> None:
    assert lookup.is_official("https://jntuh.ac.in/x") and lookup.is_official("https://cbseacademic.nic.in/x")
    assert lookup.is_official("https://www.cisce.org/x") and lookup.is_official("https://exams.nta.ac.in/JEE")
    assert not lookup.is_official("https://cisce.org.fake-site.com/x")
    assert not lookup.is_official("https://www.shiksha.com/x")


def test_long_documents_are_cut_to_the_parts_about_the_students_term() -> None:
    text = ("Fees and hostel rules. " * 400) + "Semester 3 course structure: Data Structures, Discrete Mathematics. " \
        + ("Anti-ragging policy. " * 400)
    part = lookup.excerpt(text, {"curriculum": "JNTUH", "term": "Semester 3"})
    assert "Data Structures" in part and len(part) <= lookup.MAX_EXCERPT_CHARS + 100


def test_the_lookup_endpoint_is_limited_per_student(monkeypatch) -> None:
    key, fake = SigningKey(), FakePostgrest()
    reset = install(app, [key], fake)

    async def fake_lookup(groq, llm, req):
        return {"status": "found", "subjects": [{"name": "Physics", "code": ""}], "sources": [], "target": "x"}

    monkeypatch.setattr(lookup, "lookup", fake_lookup)
    monkeypatch.setattr(lookup, "LOOKUPS_PER_HOUR", 2)
    client = TestClient(app, base_url="http://127.0.0.1")
    headers = {"Authorization": f"Bearer {mint(key, sub='6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10')}"}
    try:
        body = {"curriculum": "CISCE", "programme": "Classes 11–12", "term": "11"}
        assert client.post("/api/v1/academics/catalog/lookup", json=body, headers=headers).json()["status"] == "found"
        assert client.post("/api/v1/academics/catalog/lookup", json=body, headers=headers).status_code == 200
        third = client.post("/api/v1/academics/catalog/lookup", json=body, headers=headers)
        assert third.status_code == 429 and third.json()["error"]["code"] == "LOOKUP_LIMIT"
        bad = client.post("/api/v1/academics/catalog/lookup", json={**body, "extra": 1}, headers=headers)
        assert bad.status_code == 422
    finally:
        reset()


def test_a_semester_is_found_however_the_syllabus_prints_it() -> None:
    filler = "Rules and regulations of the university. " * 300
    jntu = filler + "III YEAR I SEMESTER  Automata Theory and Compiler Design  Artificial Intelligence " + filler
    anna = filler + "Semester - V  Computer Networks  Software Engineering " + filler
    assert "Automata Theory" in lookup.excerpt(jntu, {"term": "Semester 5"})
    assert "Computer Networks" in lookup.excerpt(anna, {"term": "Semester 5"})
    assert "Automata Theory" not in lookup.excerpt(jntu, {"term": "Semester 3"})[:200]
    assert lookup.term_meaning({"term": "Semester 6"}) == \
        "Semester 6 (also written Semester VI, or III Year II Semester)"


def test_a_semester_heading_inside_a_pdf_table_is_found() -> None:
    """Found 2026-12-06: the Anna University R2025 course table prints "| Semester | – IV |"; only the later detailed
    syllabus "SEMESTER IV" matched, so 1 of the semester's 6 subjects was found."""
    filler = "Programme outcomes and rules. " * 300
    table = ("| | | | | Semester | – IV | | | |\n| 1. | MA25C13 | Probability and Statistics | T |\n"
             "| 5. | CS25C11 | Operating | Systems | LIT |\n| | | | Semester | – | V | | |\n| 1. | CS25C10 | Computer Networks |")
    text = filler + table + filler + "SEMESTER IV\n\nMA25C13\n\nProbability and Statistics\n" + filler
    part = lookup.excerpt(text, {"term": "Semester 4"})
    assert part.startswith("Semester | – IV") and "Operating | Systems" in part
    assert not lookup.term_heading({"term": "Semester 5"}).search("| Semester | – IV |")  # IV is not V
