"""Provider layer: request shapes, streaming parsing, fallback behaviour, registry selection."""

import json

import httpx
import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.providers.base import ChatMessage, ProviderError, ProviderUnavailable
from app.providers.embeddings import GeminiEmbeddings, LocalEmbeddings
from app.providers.llm import FallbackLLM, GroqLLM, OllamaLLM
from app.providers.registry import build_embeddings, build_llm, provider_status

MSGS = [ChatMessage("system", "be brief"), ChatMessage("user", "What is Ohm's law?")]


def groq(handler) -> GroqLLM:
    return GroqLLM("gsk_test", model="openai/gpt-oss-120b", fast_model="openai/gpt-oss-20b",
                   transport=httpx.MockTransport(handler))


async def test_groq_complete_sends_openai_compatible_body() -> None:
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["auth"] = request.headers["authorization"]
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={
            "model": "openai/gpt-oss-120b",
            "choices": [{"message": {"content": "V = IR"}}],
            "usage": {"prompt_tokens": 12, "completion_tokens": 4},
        })

    result = await groq(handler).complete(MSGS, json_mode=True)
    assert result.text == "V = IR" and result.provider == "groq"
    assert result.usage == {"prompt_tokens": 12, "completion_tokens": 4}
    assert seen["auth"] == "Bearer gsk_test"
    assert seen["body"]["response_format"] == {"type": "json_object"}
    assert seen["body"]["reasoning_effort"] == "low"
    assert seen["body"]["messages"][1]["content"] == "What is Ohm's law?"


async def test_groq_fast_model_selection() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        return httpx.Response(200, json={"model": body["model"],
                                         "choices": [{"message": {"content": "ok"}}]})

    result = await groq(handler).complete(MSGS, fast=True)
    assert result.model == "openai/gpt-oss-20b"


async def test_groq_stream_parses_sse() -> None:
    sse = (
        'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"V "}}]}\n\n'
        ": keep-alive\n\n"
        'data: {"choices":[{"delta":{"content":"= IR"}}]}\n\n'
        "data: [DONE]\n\n"
    )
    llm = groq(lambda r: httpx.Response(200, text=sse))
    pieces = [p async for p in llm.stream(MSGS)]
    assert "".join(pieces) == "V = IR"


async def test_groq_errors_are_classified() -> None:
    rate_limited = groq(lambda r: httpx.Response(429, json={"error": {"message": "slow down"}}))
    with pytest.raises(ProviderError) as info:
        await rate_limited.complete(MSGS)
    assert info.value.retryable

    bad_request = groq(lambda r: httpx.Response(400, json={"error": {"message": "bad"}}))
    with pytest.raises(ProviderError) as info:
        await bad_request.complete(MSGS)
    assert not info.value.retryable


async def test_groq_without_key_is_unavailable() -> None:
    llm = GroqLLM(None, model="m", fast_model="f")
    with pytest.raises(ProviderUnavailable):
        await llm.complete(MSGS)


async def test_fallback_uses_ollama_when_groq_fails() -> None:
    primary = groq(lambda r: httpx.Response(503, json={"error": {"message": "down"}}))
    ollama = OllamaLLM(base_url="http://ollama", model="llama3.2:3b",
                       transport=httpx.MockTransport(lambda r: httpx.Response(
                           200, json={"message": {"content": "local answer"}, "eval_count": 3})))
    result = await FallbackLLM([primary, ollama]).complete(MSGS)
    assert result.provider == "ollama" and result.text == "local answer"


async def test_fallback_does_not_mask_non_retryable_errors() -> None:
    primary = groq(lambda r: httpx.Response(400, json={"error": {"message": "bad"}}))
    ollama = OllamaLLM(base_url="http://ollama", model="x",
                       transport=httpx.MockTransport(lambda r: httpx.Response(200, json={})))
    with pytest.raises(ProviderError):
        await FallbackLLM([primary, ollama]).complete(MSGS)


async def test_a_busy_groq_falls_back_to_gemini_before_local_ollama() -> None:
    """Found 2026-12-06: with Groq's per-minute limit used up, the assistant fell through to Ollama (not running) and
    the student only saw "busy". Gemini flash-lite now answers in between, streamed as it writes."""
    from app.providers.gemini import GeminiChat
    from app.providers.registry import _with_gemini

    class Flash:
        configured, model = True, "gemini-3.5-flash-lite"

        async def generate(self, prompt, **kwargs):
            return "Gemini answer"

        async def stream(self, prompt, **kwargs):
            yield "Gemini "
            yield "answer"

    busy = groq(lambda r: httpx.Response(429, json={"error": {"message": "rate limit"}}))
    ollama = OllamaLLM(base_url="http://ollama", model="m",
                       transport=httpx.MockTransport(lambda r: httpx.Response(500, text="no")))
    chain = _with_gemini(FallbackLLM([busy, ollama]), Flash())
    assert [p.name for p in chain.providers] == ["groq", "gemini", "ollama"]
    assert "".join([p async for p in chain.stream(MSGS)]) == "Gemini answer"
    assert isinstance(chain.providers[1], GeminiChat)

    class Off(Flash):
        configured = False

    assert _with_gemini(None, Off()) is None


async def test_gemini_streams_as_it_writes_and_skips_a_busy_model() -> None:
    """When Groq is used up the answer comes from Gemini: streamed, so the first words show at once (not after the
    whole answer, which took ~15 s to first words in the 2026-12-06 in-app test)."""
    from app.providers.gemini import GeminiText

    seen: list[str] = []
    sse = ('data: {"candidates":[{"content":{"parts":[{"text":"thinking…","thought":true}]}}]}\n\n'
           'data: {"candidates":[{"content":{"parts":[{"text":"V "}]}}]}\n\n'
           'data: {"candidates":[{"content":{"parts":[{"text":"= IR"}]},"finishReason":"STOP"}]}\n\n')

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(f"{request.url.path.rsplit('/', 1)[-1]}?{request.url.query.decode()}")
        if "gemini-a" in request.url.path:
            return httpx.Response(429, json={"error": {"message": "busy"}})
        return httpx.Response(200, text=sse)

    text = GeminiText("key", model="gemini-a", fallback_models=("gemini-b",), transport=httpx.MockTransport(handler))
    assert [p async for p in text.stream("Ohm?", system="be brief")] == ["V ", "= IR"]
    assert seen == ["gemini-a:streamGenerateContent?alt=sse", "gemini-b:streamGenerateContent?alt=sse"]

    bad = GeminiText("key", model="m", fallback_models=(),
                     transport=httpx.MockTransport(lambda r: httpx.Response(400, json={"error": {"message": "no"}})))
    with pytest.raises(ProviderError):
        [p async for p in bad.stream("x")]


async def test_a_used_up_daily_allowance_is_skipped_without_asking_again() -> None:
    from app.providers import limits
    from app.providers.groq_services import GroqServices

    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(json.loads(request.content)["model"])
        wait = "5m55.536s" if "120b" in calls[-1] else "2.5s"  # daily allowance vs per-minute limit
        return httpx.Response(429, json={"error": {"message": f"Rate limit reached. Please try again in {wait}."}})

    llm = groq(handler)
    for _ in range(3):
        with pytest.raises(ProviderError) as info:
            await llm.complete(MSGS)
        assert info.value.retryable and info.value.retry_after > 300
    assert calls == ["openai/gpt-oss-120b"]  # asked once; then skipped at once until it is free again
    for _ in range(2):  # a per-minute limit is short: still asked (callers wait and retry)
        with pytest.raises(ProviderError):
            await llm.complete(MSGS, fast=True)
    assert calls.count("openai/gpt-oss-20b") == 2
    # the other Groq services share the record (same model, same allowance)
    services = GroqServices("gsk", transport=httpx.MockTransport(handler))
    with pytest.raises(ProviderError):
        await services.chat_json("openai/gpt-oss-120b", "s", "p")
    assert calls.count("openai/gpt-oss-120b") == 1
    assert limits.wait_seconds("try again in 1h2m3.5s") == 3723.5 and limits.wait_seconds("nothing") is None


async def test_ollama_stream_ndjson() -> None:
    lines = "\n".join(json.dumps(x) for x in [
        {"message": {"content": "Hel"}, "done": False},
        {"message": {"content": "lo"}, "done": False},
        {"message": {"content": ""}, "done": True},
    ])
    llm = OllamaLLM(base_url="http://o", model="m",
                    transport=httpx.MockTransport(lambda r: httpx.Response(200, text=lines)))
    assert "".join([p async for p in llm.stream(MSGS)]) == "Hello"


async def test_gemini_batch_embed_request_and_normalisation() -> None:
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["path"] = request.url.path
        seen["key"] = request.headers["x-goog-api-key"]
        seen["body"] = json.loads(request.content)
        n = len(seen["body"]["requests"])
        return httpx.Response(200, json={"embeddings": [{"values": [3.0, 4.0]}] * n})

    emb = GeminiEmbeddings("AIza-test", model="gemini-embedding-001", dim=2,
                           transport=httpx.MockTransport(handler))
    vectors = await emb.embed_documents(["a", "b"])
    assert seen["path"].endswith("/models/gemini-embedding-001:batchEmbedContents")
    assert seen["key"] == "AIza-test"
    first = seen["body"]["requests"][0]
    assert first["taskType"] == "RETRIEVAL_DOCUMENT" and first["outputDimensionality"] == 2
    assert vectors[0] == pytest.approx([0.6, 0.8])
    await emb.embed_query("q")
    assert seen["body"]["requests"][0]["taskType"] == "RETRIEVAL_QUERY"
    assert emb.space_key == "gemini:gemini-embedding-001:2"


class _StubEncoder:
    def __init__(self) -> None:
        self.seen: list[str] = []

    def encode(self, texts, normalize_embeddings, batch_size):
        self.seen.extend(texts)
        return [[1.0, 0.0, 0.0] for _ in texts]


async def test_local_e5_prefixes() -> None:
    stub = _StubEncoder()
    emb = LocalEmbeddings(model="intfloat/multilingual-e5-small", dim=3,
                          encoder_factory=lambda _: stub)
    await emb.embed_documents(["doc text"])
    await emb.embed_query("question")
    assert stub.seen == ["passage: doc text", "query: question"]


async def test_local_dimension_mismatch_is_detected() -> None:
    emb = LocalEmbeddings(model="intfloat/multilingual-e5-small", dim=384,
                          encoder_factory=lambda _: _StubEncoder())
    with pytest.raises(ProviderError):
        await emb.embed_query("x")


def test_registry_selection_and_status_has_no_secrets() -> None:
    no_keys = Settings(_env_file=None)
    assert [p.name for p in build_llm(no_keys).providers] == ["ollama"]
    assert build_embeddings(no_keys).name == "local"

    keyed = Settings(_env_file=None, GROQ_API_KEY=SecretStr("gsk_secretvalue123"),
                     GEMINI_API_KEY=SecretStr("AIza_secretvalue"))
    chain = build_llm(keyed).providers
    assert [p.name for p in chain] == ["groq", "groq", "ollama"]  # gpt-oss, the backup model, local Ollama
    assert chain[1].model == "qwen/qwen3.8-27b"
    assert chain[1]._body([], temperature=0, max_tokens=5, fast=False, stream=True)["reasoning_effort"] == "none"
    # 11R: the offline model is the default even with a Gemini key; Gemini only when chosen explicitly
    assert build_embeddings(keyed).name == "local"
    chosen = Settings(_env_file=None, GEMINI_API_KEY=SecretStr("AIza_secretvalue"), EMBEDDING_PROVIDER="gemini")
    assert build_embeddings(chosen).name == "gemini"
    status = json.dumps(provider_status(keyed))
    assert "secretvalue" not in status
