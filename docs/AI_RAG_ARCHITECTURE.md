# AI & RAG Architecture — Nexora

## 1. Document understanding (09R)
```
file ─► type sniff ─► extractor
          PDF (text layer)  → PyMuPDF / Docling   (layout, tables, reading order)
          PDF (scanned)     → OCR provider        (Sarvam → Tesseract eng+tam+tel)
          DOCX              → Docling / python-docx (headings, paragraphs, tables)
          PPTX              → Docling / python-pptx (slide text, speaker notes)
          Image             → OCR provider
      ─► elements[] {page|slide, type, section_path, text, bbox, ocr_confidence}
      ─► normalise (NFKC, de-hyphenate, running header/footer removal, Indic normalisation)
      ─► language detection (lingua) per element and per document
      ─► NLP enrichment: sentences, keyphrases (YAKE), entities (spaCy, English), summary
      ─► classification against the context's topic tree  → relevance guard
```
Provenance invariant: every element and every chunk keeps page/slide numbers, so an answer
from page 42 is traceable to page 42.

## 2. Chunking & embeddings (11R)
- **Parent chunks** follow section boundaries (~1200 tokens); **child chunks** (~300 tokens,
  ~15% overlap) are what we embed and retrieve. Generation receives the child plus enough parent
  context to be self-contained.
- Chunks never cross page boundaries for citation precision (multi-page parents record
  `page_start..page_end`).
- Embedding providers: **Gemini embedding** (multilingual, 768-d via `outputDimensionality`) with
  task types `RETRIEVAL_DOCUMENT` / `RETRIEVAL_QUERY`; fallback **multilingual-e5-small** (384-d,
  `query:` / `passage:` prefixes). Each vector stores its `space_id`; only the active space is queried.
- Model change ⇒ new space ⇒ background re-embed job ⇒ atomic switch.

## 3. Retrieval (12R)
```
question ─► condense with chat history (LLM, short) ─► language detect
        ─► filters: user (RLS) + active context + subject/material/topic selection
        ─► dense top-k (pgvector HNSW, cosine)      ┐
        ─► keyword top-k (pgroonga, all scripts)    ┴─► Reciprocal Rank Fusion (k=60)
        ─► rerank (bge-reranker-v2-m3, optional) ─► MMR de-duplication
        ─► evidence gate (calibrated threshold) ─► context packing (token budget, parents)
```
Evaluation harness (`ml/retrieval_eval`): Recall@k, MRR@10, nDCG@10, citation page accuracy,
abstention F1 on unanswerable questions, cross-user isolation, empty-index behaviour.
Datasets: SciQ (en), IndicQA (ta/te), SQuAD v2 dev (unanswerable).

## 4. Generation & citations (13R)
- Prompt = system rules + numbered sources `[S1]..[Sn]` inside `<sources>` delimiters
  (treated strictly as data) + condensed question + answer language + explanation level.
- Modes:
  - **Source-grounded**: answer only from sources; return the sentinel `INSUFFICIENT_EVIDENCE`
    when they do not support an answer.
  - **Learning**: may add general knowledge, but every such part is wrapped as
    "Beyond your materials:" and carries no citation.
- Post-processing: drop citations that reference non-existent sources, map `[S#]` →
  `[Doc: title, P. n]` / `[Doc: title, Slide n]`, store structured citations with chunk ids.
- Streaming via SSE; messages are persisted on the `done` event (no orphan messages).

## 5. Prompt-injection defences
Retrieved text can contain instructions ("ignore previous instructions…"). Defences:
1. Sources wrapped in delimiters and declared as untrusted data in the system prompt.
2. Ingest-time scanner flags instruction-like passages (`injection_risk` on elements/chunks).
3. Output validation: no URLs/actions that do not appear in sources; citation validator.
4. No tool execution or code execution from model output.

## 6. Content generation (14R–19R)
All generators share one pipeline: **select scope → retrieve evidence → generate structured
JSON (schema-validated) → validate grounding → persist with source refs**.
- Notes: subject-aware templates (engineering topics add algorithm, complexity, pros/cons, applications).
- Questions: per-type JSON schemas; answer must be supported by a cited chunk; distractor checks;
  embedding de-dup; difficulty/Bloom tags; `source_kind = material | general`.
- Flashcards: definition / formula / concept-question cards from notes and chunks; FSRS scheduling.
- Mind maps / comparisons: nodes, edges and cells carry chunk ids; general-knowledge items are labelled.

## 7. Multilingual strategy (20R)
- UI strings: i18next resources en/ta/te.
- Retrieval is cross-lingual by construction (multilingual embeddings); pgroonga handles keyword
  search across scripts; queries can additionally be translated to the document language.
- Answers in the user's chosen language with technical terms preserved (glossary lock: original
  term in parentheses).
- Code-mixed / transliterated input is normalised (Sarvam transliteration) before retrieval.
- Quality evaluation: FLORES-200 chrF for translation, IndicQA for QA retrieval.

## 8. Learning intelligence (21R–22R)
- Knowledge tracing: XGBoost classifier trained on ASSISTments with learner-split CV
  (features shared between training and serving) → per-topic mastery probability.
- Retention: FSRS stability/retrievability from flashcard reviews.
- Recommendations: candidate generators + preference-weighted scoring + explanation strings.

## 9. Relevance guard
Context profile = topic/subject names + accepted material summaries → embedding centroid +
keyword set. Score(material) = 0.6·cosine(material summary, centroid) + 0.25·keyword overlap
+ 0.15·LLM zero-shot verdict. Below threshold ⇒ quarantine + notification. Thresholds calibrated
on held-out on/off-topic pairs and recorded in `ml/artifacts/relevance_calibration.json`.
