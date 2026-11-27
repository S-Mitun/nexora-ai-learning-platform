"""13R-K: every cited sentence of a topic article is checked against its passage."""

from __future__ import annotations

import asyncio

from app.knowledge import claims

SOURCES = {
    "M1": "Breadth-first search explores the graph level by level using a FIFO queue. It finds shortest paths in "
          "unweighted graphs.",
    "W1": "Depth-first search goes as deep as possible along each branch before backtracking, using a stack.",
}


def run(coro):
    return asyncio.run(coro)


def article(**extra):
    return {"summary": "", "sections": [], "parts": [], "key_terms": [], "worked_example": None, **extra}


def test_loose_citation_styles_are_normalised() -> None:
    assert claims.normalise("Queue【M1】 and [M1, W1] and [W1; M1]") == "Queue[M1] and [M1][W1] and [W1][M1]"


def test_sentences_backed_by_their_passage_keep_their_citation_without_a_judge() -> None:
    content = article(sections=[{"key": "overview", "title": "Overview", "sources": ["M1"],
                                 "markdown": "Breadth-first search explores the graph level by level using a FIFO queue [M1]."}])
    out = run(claims.verify(content, SOURCES, judge=None))
    assert out["sections"][0]["markdown"].endswith("[M1].")
    assert out["faithfulness"] == {"claims": 1, "supported": 1, "removed": 0, "judged": 0, "judge": "not needed"}


def test_the_judge_decides_doubtful_claims_and_rejected_citations_are_removed() -> None:
    asked = []

    async def judge(items):
        asked.extend(items)
        return {i["id"]: "unweighted" in i["claim"] for i in items}

    content = article(sections=[{"key": "overview", "title": "Overview", "sources": ["M1", "W1"], "markdown": (
        "It always returns a minimal-hop route in unweighted networks [M1]. "
        "It was invented by Konrad Zuse in 1945 [W1]. "
        "Depth-first search goes deep along each branch before backtracking, using a stack [W1]."
    )}])
    out = run(claims.verify(content, SOURCES, judge))
    text = out["sections"][0]["markdown"]
    assert "unweighted networks [M1]." in text  # judged supported
    assert "in 1945." in text and "1945 [W1]" not in text  # judged unsupported: stays, without the citation
    assert out["sections"][0]["sources"] == ["M1", "W1"]  # W1 still cited by the DFS sentence
    assert len(asked) == 2 and all("passage" in a for a in asked)
    assert out["faithfulness"]["removed"] == 1 and out["faithfulness"]["claims"] == 3


def test_without_a_judge_unconfirmed_citations_are_removed_safely() -> None:
    content = article(summary="Graph search was first described in ancient Greece [M1].")
    out = run(claims.verify(content, SOURCES, judge=None))
    assert "[M1]" not in out["summary"] and out["faithfulness"]["removed"] == 1


def test_invented_ids_disappear_and_blocks_list_only_what_they_still_cite() -> None:
    content = article(parts=[
        {"title": "BFS", "sources": ["M1", "W1"], "markdown": "BFS uses a FIFO queue level by level [M1][M9]."},
        {"title": "History", "sources": ["M1"], "markdown": "People have studied mazes for centuries."},
        {"title": "DFS", "sources": ["W1"], "markdown": "Depth-first search goes deep along each branch, using a stack."},
    ])
    out = run(claims.verify(content, SOURCES, judge=None))
    bfs, history, dfs = out["parts"]
    assert "[M9]" not in bfs["markdown"] and bfs["sources"] == ["M1"]
    assert history["sources"] == []  # cites nothing → general knowledge
    assert dfs["sources"] == ["W1"]  # forgot the inline id, but the text demonstrably comes from W1


def test_translation_keeps_each_paragraphs_citations() -> None:
    async def fake(text):
        return f"<{text}>"

    out = run(claims.translate_keeping_citations("BFS uses a queue [M1].\n\nDFS uses a stack [W1][M1].", fake))
    assert out == "<BFS uses a queue .> [M1]\n\n<DFS uses a stack .> [W1][M1]"


def test_a_rate_limited_judge_waits_and_tries_again(monkeypatch) -> None:
    from app.providers.base import ProviderError

    monkeypatch.setattr(asyncio, "sleep", lambda seconds: _noop())  # no real waiting in tests
    calls = []

    class Groq:
        configured = True
        reasoning_model = "openai/gpt-oss-120b"

        async def chat_json(self, model, system, prompt, **kw):
            calls.append(model)
            if len(calls) < 3:
                err = ProviderError("groq", "HTTP 429", retryable=True)
                err.retry_after = 2
                raise err
            return {"verdicts": [{"id": "a", "supported": True}]}

    judge = claims.groq_judge(Groq())
    assert run(judge([{"id": "a", "claim": "x", "passage": "y"}])) == {"a": True}
    assert calls == ["openai/gpt-oss-120b"] * 3


async def _noop():
    return None
