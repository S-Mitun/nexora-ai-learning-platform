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
    assert out["faithfulness"] == {"claims": 1, "supported": 1, "removed": 0, "quoted": 0, "quotes_not_in_source": 0,
                                   "pending": 0,
                                   "judged": 0, "judge": "not needed"}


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
    assert "[M1]" not in out["summary"] and out["faithfulness"]["pending"] == 1  # waits for the judge, not lost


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


# ------------------------------------------------------------------------------------------------- evidence-first
def test_a_sentence_restating_its_verbatim_quote_is_kept_with_its_evidence_and_no_judge() -> None:
    content = article(sections=[{"key": "overview", "title": "Overview", "sources": ["M1"], "markdown": (
        "Breadth-first search explores the graph level by level "
        "[M1 «Breadth-first search explores the graph level by level»]."
    )}])
    out = run(claims.verify(content, SOURCES, judge=None))
    section = out["sections"][0]
    assert section["markdown"] == "Breadth-first search explores the graph level by level [M1]."
    assert section["evidence"] == [{"ref": "M1", "quote": "Breadth-first search explores the graph level by level"}]
    assert out["faithfulness"]["quoted"] == 1 and out["faithfulness"]["supported"] == 1


def test_a_quote_that_is_not_in_the_source_proves_nothing() -> None:
    content = article(summary="BFS was invented in 1945 [M1 «BFS was invented by Konrad Zuse in 1945»].")
    out = run(claims.verify(content, SOURCES, judge=None))
    assert "[M1]" not in out["summary"] and out["faithfulness"]["quotes_not_in_source"] == 1
    assert out["faithfulness"]["removed"] == 1


def test_a_sentence_saying_more_than_its_quote_goes_to_the_judge_with_only_the_quote() -> None:
    asked = []

    async def judge(items):
        asked.extend(items)
        return {i["id"]: False for i in items}

    content = article(summary="BFS always finds the cheapest route in every weighted graph "
                              "[M1 «It finds shortest paths in unweighted graphs»].")
    out = run(claims.verify(content, SOURCES, judge))
    assert asked and asked[0]["passage"] == "[M1] «It finds shortest paths in unweighted graphs»"
    assert "[M1]" not in out["summary"]


def test_a_full_stop_inside_a_quote_does_not_split_the_sentence() -> None:
    content = article(summary="Using a FIFO queue, it finds shortest paths "
                              "[M1 «using a FIFO queue. It finds shortest paths»].")
    out = run(claims.verify(content, SOURCES, judge=None))
    assert out["summary"] == "Using a FIFO queue, it finds shortest paths [M1]."


def test_quotes_tolerate_spacing_case_and_punctuation_but_not_paraphrase() -> None:
    source = SOURCES["M1"]
    assert claims.quote_in_source("breadth-first SEARCH explores  the graph", source)
    assert claims.quote_in_source("Breadth first search explores the graph, level by level", source)
    assert not claims.quote_in_source("BFS visits the graph one level at a time", source)
    assert not claims.quote_in_source("the graph", source)  # too short to prove anything


def test_cited_units_counts_what_the_writer_produced() -> None:
    units = claims.cited_units("A [M1 «level by level using a FIFO»]. B is general. C [W1].")
    assert [(u["refs"], len(u["evidence"])) for u in units] == [(["M1"], 1), (["W1"], 0)]


def test_the_judges_answers_are_matched_by_simple_numbers() -> None:
    """Models shorten compound ids ("1:summary:0" came back as "1"); the checker sends 1, 2, … and maps back."""
    sent = []

    async def judge(items):
        sent.extend(i["id"] for i in items)
        return {"1": True, "2": False}

    content = article(summary=("It always returns a minimal-hop route [M1]. "
                               "It was invented by Konrad Zuse in 1945 [M1]."))
    out = run(claims.verify(content, SOURCES, judge))
    assert sent == ["1", "2"]
    assert "route [M1]." in out["summary"] and "1945 [M1]" not in out["summary"]
    assert out["faithfulness"]["judge"] == "used"


def test_labels_and_fragments_cannot_carry_a_citation() -> None:
    content = article(summary="Sources: [M1 «explores the graph level by level»]")
    out = run(claims.verify(content, SOURCES, judge=None))
    assert "[M1]" not in out["summary"] and out["faithfulness"]["removed"] == 1


def test_when_the_main_judge_is_out_for_the_day_the_second_model_judges() -> None:
    from app.providers.base import ProviderError

    used = []

    class Groq:
        configured = True
        reasoning_model, tools_model = "openai/gpt-oss-120b", "openai/gpt-oss-20b"

        async def chat_json(self, model, system, prompt, **kw):
            used.append(model)
            if model == self.reasoning_model:
                raise ProviderError("groq", "HTTP 429: Rate limit reached on tokens per day (TPD)", retryable=True)
            return {"verdicts": [{"id": "1", "supported": True}]}

    judge = claims.groq_judge(Groq())
    assert run(judge([{"id": "1", "claim": "x", "passage": "y"}])) == {"1": True}
    assert used == ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]  # no waiting on a daily limit
