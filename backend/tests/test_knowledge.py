"""Topic knowledge view (explainable links) and the database client's handling of non-2xx answers."""

import asyncio

import httpx
import pytest

from app.core.errors import AppError
from app.db.supabase import SupabaseRest
from app.services.knowledge import terms, topic_knowledge

UNITS = [
    {"id": "u1", "number": 1, "title": "ARTIFICIAL INTELLIGENCE", "hours": 6, "position": 1, "tools": ["Python", "Colab"]},
    {"id": "u2", "number": 2, "title": "PROBLEM SOLVING & SEARCH TECHNIQUES", "hours": 6, "position": 2, "tools": []},
]
TOPICS = [
    {"id": "t1", "unit_id": "u1", "parent_id": None, "title": "Characteristics of intelligent agents", "position": 1},
    {"id": "t2", "unit_id": "u2", "parent_id": None, "title": "Uninformed search", "position": 1,
     "topic_progress": [{"status": "in_progress"}]},
    {"id": "s1", "unit_id": "u2", "parent_id": "t2", "title": "BFS", "position": 1},
    {"id": "s2", "unit_id": "u2", "parent_id": "t2", "title": "DFS", "position": 2},
    {"id": "t3", "unit_id": "u2", "parent_id": None, "title": "Game playing", "position": 2},
]
OUTCOMES = [
    {"id": "o1", "code": "CO1", "description": "Understand intelligent agents", "level": "U", "position": 1},
    {"id": "o2", "code": "CO2", "description": "Formulate problems as search problems", "level": "AP", "position": 2},
]
ITEMS = [
    {"kind": "practical", "position": 1, "text": "Implementation of BFS and DFS algorithms", "url": None},
    {"kind": "practical", "position": 2, "text": "Mini project on AI application", "url": None},
    {"kind": "textbook", "position": 1, "text": "Russell & Norvig, AIMA", "url": None},
    {"kind": "web", "position": 2, "text": "MIT OCW", "url": "https://ocw.mit.edu"},
    {"kind": "tool", "position": 3, "text": "PyTorch", "url": None},
]
MAPPINGS = [
    {"id": "m1", "material_id": "mat1", "status": "needs_review", "method": "manual", "confidence": None,
     "location_kind": "page", "location_from": 70, "location_to": 92, "materials": {"title": "AIMA ch3", "kind": "pdf"}},
    {"id": "m2", "material_id": "mat2", "status": "verified", "method": "manual", "confidence": None,
     "location_kind": "slide", "location_from": 4, "location_to": 9, "materials": {"title": "Search slides", "kind": "pptx"}},
    {"id": "m3", "material_id": "mat3", "status": "verified", "method": "manual", "confidence": None,
     "location_kind": "document", "location_from": None, "location_to": None,
     "materials": {"title": "Old notes", "kind": "pdf", "deleted_at": "2026-11-16T00:00:00Z"}},
]


def knowledge(topic_id: str, mappings: list | None = None) -> dict:
    return topic_knowledge(
        topic_id=topic_id, subject={"id": "sub", "name": "AI and Applications", "code": "25ADC01"},
        version={"id": "v1", "version_no": 1, "is_active": True, "regulation": None, "course_code": "25ADC01"},
        units=UNITS, topics=TOPICS, outcomes=OUTCOMES, items=ITEMS, mappings=MAPPINGS if mappings is None else mappings,
    )


def test_terms_keep_acronyms_and_drop_filler_words() -> None:
    assert set(terms("Introduction to BFS and DFS search algorithms").values()) == {"BFS", "DFS", "search", "algorithms"}


def test_topic_view_links_labs_materials_and_sequence_with_reasons() -> None:
    k = knowledge("t2")
    assert k["topic"] == {"id": "t2", "title": "Uninformed search", "status": "in_progress", "is_subtopic": False}
    assert [s["title"] for s in k["subtopics"]] == ["BFS", "DFS"]
    assert k["practicals"] == [{"text": "Implementation of BFS and DFS algorithms", "because": ["BFS", "DFS"]}]
    assert k["outcomes"][0]["code"] == "CO2" and k["outcomes"][0]["because"] == ["search"]
    # confirmed material first; trashed material never shown
    assert [m["title"] for m in k["materials"]] == ["Search slides", "AIMA ch3"]
    assert k["sequence"]["previous"] is None and k["sequence"]["next"] == {"id": "t3", "title": "Game playing"}
    assert k["tools"] == ["PyTorch"] and k["web"] == [{"text": "MIT OCW", "url": "https://ocw.mit.edu"}]
    assert k["gaps"] == [] and k["ai_explanation"] is None


def test_topic_without_direct_links_falls_back_to_the_unit_and_reports_gaps() -> None:
    k = knowledge("t1", mappings=[])
    assert k["outcomes"][0]["code"] == "CO1" and k["outcomes_basis"] == "topic"
    assert k["unit"]["tools"] == ["Python", "Colab"]
    assert "no_confirmed_material" in k["gaps"]


def test_subtopic_is_shown_in_the_context_of_its_topic() -> None:
    k = knowledge("s1")
    assert k["topic"]["is_subtopic"] is True and k["parent"] == {"id": "t2", "title": "Uninformed search"}


# ------------------------------------------------------------------------------------- database client
@pytest.mark.parametrize("status", [300, 404, 500])
def test_non_2xx_answers_are_errors_never_data(status: int) -> None:
    """HTTP 300 (ambiguous embed) once reached the upload code as if it were rows and crashed every upload."""
    transport = httpx.MockTransport(lambda r: httpx.Response(status, json={"code": "PGRST201", "message": "ambiguous"}))
    client = httpx.AsyncClient(transport=transport)
    db = SupabaseRest("https://x.supabase.co", "sb_publishable_test", "jwt", client=client)
    with pytest.raises(AppError):
        asyncio.run(db.select("material_versions", {"select": "id"}))


def test_network_blips_are_retried_for_reads_but_inserts_are_never_repeated(monkeypatch) -> None:
    import app.db.supabase as db_module

    monkeypatch.setattr(db_module, "RETRY_WAITS", (0, 0))
    calls = {"GET": 0, "POST": 0}

    def flaky(request: httpx.Request) -> httpx.Response:
        calls[request.method] += 1
        if calls[request.method] < 3:
            raise httpx.ConnectError("blip", request=request)
        return httpx.Response(200, json=[{"id": 1}])

    db = SupabaseRest("https://x.supabase.co", "pk", "jwt", client=httpx.AsyncClient(transport=httpx.MockTransport(flaky)))
    assert asyncio.run(db.select("subjects", {"select": "id"})) == [{"id": 1}] and calls["GET"] == 3
    with pytest.raises(AppError):
        asyncio.run(db.insert("subjects", {"name": "x"}))
    assert calls["POST"] == 1  # a plain insert is not repeated (it could create a duplicate)
