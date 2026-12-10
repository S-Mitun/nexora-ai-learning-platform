"""Build the level corpus for Nexora's level classifier (09R core rule: Nexora's own trained models).

The same topics are collected at four levels, so the classifier learns *level*, not *topic*:

| Label     | Source (public API, no key)                          | Licence      |
|-----------|------------------------------------------------------|--------------|
| easy      | Simple English Wikipedia article text                | CC BY-SA 4.0 |
| moderate  | English Wikipedia lead section (the overview)        | CC BY-SA 4.0 |
| difficult | English Wikipedia technical body sections            | CC BY-SA 4.0 |
| advanced  | arXiv abstracts on the topic (metadata)              | CC0 1.0      |

Plus OneStopEnglish (Hugging Face `iastate/onestop_english`, CC BY-SA 4.0) — the same news texts rewritten at three
reading levels — used only as an *outside check* of the ordering (never for training).

Output (outside git): <NEXORA_DATA_DIR>/datasets/level_corpus/{corpus.jsonl, onestop.parquet, data_card.json}
Requests use a generic User-Agent and carry no user data. arXiv is queried one request every 3 s (its policy).

Run:  PYTHONUTF8=1 python -I ml/level_classifier/build_corpus.py [--from-cache]
"""

from __future__ import annotations

import asyncio
import json
import re
import sys
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.core.config import settings  # noqa: E402
from app.knowledge import arxiv, wikipedia  # noqa: E402

OUT = settings.data_dir / "datasets/level_corpus"
UA = {"User-Agent": wikipedia.USER_AGENT}
MIN_WORDS, MAX_WORDS = 60, 220
PER_TOPIC = 3

# Broad study topics across the subjects Nexora's students take (CS/AI first, then maths, science, engineering).
TOPICS = """
Algorithm; Sorting algorithm; Bubble sort; Quicksort; Merge sort; Binary search; Linear search; Hash table;
Linked list; Stack (abstract data type); Queue (abstract data type); Binary tree; Binary search tree;
Heap (data structure); Graph (abstract data type); Graph theory; Breadth-first search; Depth-first search;
Dijkstra's algorithm; A* search algorithm; Dynamic programming; Greedy algorithm; Recursion (computer science);
Big O notation; Computational complexity theory; P versus NP problem; Turing machine; Finite-state machine;
Regular expression; Compiler; Interpreter (computing); Operating system; Process (computing); Thread (computing);
Deadlock; Virtual memory; File system; Computer network; Internet protocol suite; Transmission Control Protocol;
Routing; Encryption; Public-key cryptography; RSA (cryptosystem); Hash function; Database; Relational database; SQL;
Database normalization; Cloud computing; Distributed computing; Parallel computing; Computer architecture;
Central processing unit; Cache (computing); Logic gate; Boolean algebra; Binary number; Artificial intelligence;
Machine learning; Supervised learning; Unsupervised learning; Reinforcement learning; Artificial neural network;
Deep learning; Convolutional neural network; Recurrent neural network; Backpropagation; Gradient descent;
Decision tree; Random forest; Support vector machine; K-means clustering; Principal component analysis;
Linear regression; Logistic regression; Overfitting; Natural language processing; Computer vision; Expert system;
Search algorithm; Minimax; Alpha–beta pruning; Genetic algorithm; Fuzzy logic;
Knowledge representation and reasoning; Bayesian network; Markov chain; Hidden Markov model; Speech recognition;
Robotics; Chatbot; Large language model; Transformer (deep learning architecture); Software engineering;
Object-oriented programming; Software testing; Version control; Agile software development; Computer security;
Computer virus; Firewall (computing); Data compression; Information theory; Entropy (information theory); Number;
Prime number; Fraction; Algebra; Linear equation; Quadratic equation; Polynomial; Function (mathematics); Calculus;
Derivative; Integral; Limit (mathematics); Differential equation; Matrix (mathematics); Determinant;
Eigenvalues and eigenvectors; Vector space; Linear algebra; Probability; Probability distribution;
Normal distribution; Statistics; Standard deviation; Hypothesis testing; Set theory; Mathematical logic;
Mathematical proof; Mathematical induction; Geometry; Triangle; Circle; Pythagorean theorem; Trigonometry;
Logarithm; Complex number; Fourier transform; Laplace transform; Topology; Number theory; Combinatorics;
Permutation; Graph coloring; Physics; Force; Newton's laws of motion; Gravity; Energy; Kinetic energy; Momentum;
Work (physics); Friction; Electric current; Voltage; Electrical resistance and conductance; Ohm's law; Magnetism;
Electromagnetism; Electromagnetic induction; Light; Reflection (physics); Refraction; Lens; Wave; Sound;
Temperature; Heat; Thermodynamics; Entropy; Atom; Electron; Nuclear fission; Radioactive decay; Quantum mechanics;
Special relativity; Semiconductor; Transistor; Diode; Capacitor; Inductor; Electric motor; Electric generator;
Transformer; Alternating current; Direct current; Electrical circuit; Signal processing; Control theory; Feedback;
Chemistry; Chemical element; Periodic table; Chemical bond; Covalent bond; Ionic bonding; Molecule;
Chemical reaction; Acid; Base (chemistry); PH; Oxidation; Redox; Catalysis; Chemical equilibrium; Stoichiometry;
Organic chemistry; Polymer; Electrochemistry; Biology; Cell (biology); DNA; RNA; Protein; Enzyme; Photosynthesis;
Cellular respiration; Mitosis; Meiosis; Genetics; Gene; Evolution; Natural selection; Ecosystem; Bacteria; Virus;
Immune system; Nervous system; Neuron; Heart; Blood; Hormone; Economics; Supply and demand; Inflation; Accounting;
Climate change; Renewable energy; Solar energy; Internet of things; Blockchain; Data structure; Data science;
Big data; Data mining; Computer graphics; Image processing; Embedded system; Microcontroller; Sensor;
Digital electronics; Analog signal; Information retrieval; Search engine; Recommender system; Cluster analysis;
Statistical classification; Optimization (mathematics); Linear programming; Game theory; Automata theory;
Formal language; Context-free grammar; Lambda calculus
"""
TOPIC_LIST = [t.strip() for t in TOPICS.replace("\n", " ").split(";") if t.strip()]

TECHNICAL = re.compile(
    r"algorithm|analysis|complexity|proof|definition|formal|propert|mechanism|theor|implement|derivation|mathemat|"
    r"formulation|equation|structure|model|pseudocode|variant|performance|correct|operation|principle|method|"
    r"technique|calculation|kinetics|thermodynamic|function|representation|architecture|design|process",
    re.I,
)


def passages(text: str) -> list[str]:
    """Paragraph-aligned passages of 60–220 words (formula-only and list-only fragments are dropped)."""
    out, cur = [], []
    for para in re.split(r"\n+", text):
        words = para.split()
        if not words:
            continue
        if cur and len(cur) + len(words) > MAX_WORDS:
            if len(cur) >= MIN_WORDS:
                out.append(" ".join(cur))
            cur = []
        cur.extend(words[:MAX_WORDS])
    if len(cur) >= MIN_WORDS:
        out.append(" ".join(cur))
    return [p for p in out if len(re.findall(r"[A-Za-z]{3,}", p)) >= 40]


class FetchFailed(Exception):
    """The API kept refusing (rate limit) — the topic is not cached, so the next run tries it again."""


async def article(c: httpx.AsyncClient, topic: str, lang: str) -> wikipedia.WikiArticle | None:
    """One article (None when it does not exist). Wikimedia answers 429 with Retry-After when asked too fast: we wait
    exactly that long, one request at a time."""
    params = {"action": "query", "prop": "extracts|info|pageprops", "explaintext": 1, "exsectionformat": "wiki",
              "inprop": "url", "titles": topic, "redirects": 1, "format": "json", "formatversion": 2}
    for attempt in range(6):
        await asyncio.sleep(1.0)  # at most about one request per second
        try:
            r = await c.get(wikipedia._api(lang), params=params)
        except httpx.HTTPError:
            r = None
        if r is not None and r.status_code == 200:
            pages = r.json().get("query", {}).get("pages", [])
            page = pages[0] if pages else {}
            if not page or page.get("missing") or "disambiguation" in (page.get("pageprops") or {}):
                return None
            text = page.get("extract") or ""
            return wikipedia.WikiArticle(page["title"], page.get("fullurl", ""), lang,
                                         wikipedia.split_sections(page["title"], text)) if len(text) > 200 else None
        wait = float(r.headers.get("retry-after", 0) or 0) if r is not None else 0
        await asyncio.sleep(max(wait, 5 * (attempt + 1)))
    raise FetchFailed(f"{lang}:{topic}")


async def wiki_rows(c: httpx.AsyncClient, topic: str, sem: asyncio.Semaphore) -> list[dict]:
    rows: list[dict] = []
    async with sem:
        en = await article(c, topic, "en")
        simple = await article(c, topic, "simple")
        await asyncio.sleep(0.3)
    if simple:
        text = "\n".join(t for _, t in simple.sections)
        for p in passages(text)[:PER_TOPIC]:
            rows.append({"label": "easy", "topic": topic, "source": "simple.wikipedia", "url": simple.url,
                         "license": "CC BY-SA 4.0", "text": p})
    if en and en.sections:
        lead = en.sections[0][1]
        for p in passages(lead)[:2]:
            rows.append({"label": "moderate", "topic": topic, "source": "en.wikipedia lead", "url": en.url,
                         "license": "CC BY-SA 4.0", "text": p})
        technical = [t for h, t in en.sections[1:] if TECHNICAL.search(h)]
        found = [p for t in technical for p in passages(t)]
        for p in found[:PER_TOPIC]:
            rows.append({"label": "difficult", "topic": topic, "source": "en.wikipedia technical section",
                         "url": en.url, "license": "CC BY-SA 4.0", "text": p})
    return rows


async def arxiv_rows(c: httpx.AsyncClient, topic: str) -> list[dict]:
    name = re.sub(r"\s*\(.*?\)", "", topic)
    params = {"search_query": f'all:"{name}"', "start": 0, "max_results": 6, "sortBy": "relevance"}
    for attempt in range(3):
        try:
            r = await c.get(arxiv.API, params=params, timeout=40)
            if r.status_code == 200:
                break
        except httpx.HTTPError:
            pass
        await asyncio.sleep(10 * (attempt + 1))
    else:
        return []
    rows = []
    for paper in arxiv.parse(r.text):
        words = paper.summary.split()
        if len(words) >= MIN_WORDS:
            rows.append({"label": "advanced", "topic": topic, "source": "arXiv abstract", "url": paper.url,
                         "license": "CC0 1.0 (arXiv metadata)", "text": " ".join(words[:MAX_WORDS])})
        if len(rows) >= PER_TOPIC:
            break
    return rows


async def onestop(c: httpx.AsyncClient) -> int:
    """OneStopEnglish parquet via the Hugging Face datasets API (outside check only)."""
    r = await c.get("https://huggingface.co/api/datasets/iastate/onestop_english/parquet", timeout=40)
    r.raise_for_status()
    urls = [u for split in r.json().get("default", {}).values() for u in split]
    frames = []
    import io

    import pandas as pd

    for url in urls:
        data = await c.get(url, timeout=120, follow_redirects=True)
        data.raise_for_status()
        frames.append(pd.read_parquet(io.BytesIO(data.content)))
    df = pd.concat(frames, ignore_index=True)
    df.to_parquet(OUT / "onestop.parquet")
    return len(df)


async def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    started = time.time()
    rows: list[dict] = []
    # per-source caches, so an interrupted build resumes instead of asking the APIs again
    caches = {"wiki": OUT / "cache_wikipedia.jsonl", "arxiv": OUT / "cache_arxiv.jsonl"}
    done = {k: {json.loads(line)["topic"]: json.loads(line)["rows"] for line in open(v, encoding="utf-8")}
            if v.exists() else {} for k, v in caches.items()}

    def remember(kind: str, topic: str, found: list[dict]) -> None:
        done[kind][topic] = found
        with open(caches[kind], "a", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps({"topic": topic, "rows": found}, ensure_ascii=False) + "\n")

    async with httpx.AsyncClient(headers=UA, timeout=40, follow_redirects=True) as c:
        sem = asyncio.Semaphore(1)
        cached_only = "--from-cache" in sys.argv  # assemble from what was fetched; ask the APIs nothing new
        todo = [] if cached_only else [t for t in TOPIC_LIST if t not in done["wiki"]]
        for i, topic in enumerate(todo, 1):
            try:
                remember("wiki", topic, await wiki_rows(c, topic, sem))
            except FetchFailed as exc:
                print("not fetched (will retry next run):", exc, flush=True)
            if i % 10 == 0:
                n = sum(len(v) for v in done["wiki"].values())
                print(f"wikipedia {len(done['wiki'])}/{len(TOPIC_LIST)} topics, {n} passages", flush=True)
        for i, topic in enumerate([] if cached_only else [t for t in TOPIC_LIST if t not in done["arxiv"]], 1):
            remember("arxiv", topic, await arxiv_rows(c, topic))
            await asyncio.sleep(3.0)  # arXiv: no more than one request every 3 seconds
            if i % 25 == 0:
                print(f"arxiv {len(done['arxiv'])}/{len(TOPIC_LIST)} topics", flush=True)
        for kind in ("wiki", "arxiv"):
            for topic in TOPIC_LIST:
                rows.extend(done[kind].get(topic, []))
        try:
            n_onestop = await onestop(c) if not (OUT / "onestop.parquet").exists() else -1
        except Exception as exc:  # noqa: BLE001 — the outside check is optional
            print("OneStopEnglish not downloaded:", exc, flush=True)
            n_onestop = 0
    seen: set[str] = set()
    unique = [r for r in rows if not (r["text"][:200] in seen or seen.add(r["text"][:200]))]
    with open(OUT / "corpus.jsonl", "w", encoding="utf-8", newline="\n") as f:
        for r in unique:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    counts = {lab: sum(r["label"] == lab for r in unique) for lab in ("easy", "moderate", "difficult", "advanced")}
    card = {
        "built": time.strftime("%Y-%m-%d"),
        "topics": len(TOPIC_LIST),
        "topics_fetched": {"wikipedia": len(done["wiki"]), "arxiv": len(done["arxiv"])},
        "topics_with_rows": len({r["topic"] for r in unique}),
        "passages": len(unique),
        "per_label": counts,
        "words_per_passage": [MIN_WORDS, MAX_WORDS],
        "sources": {
            "easy": "Simple English Wikipedia (CC BY-SA 4.0)",
            "moderate": "English Wikipedia lead sections (CC BY-SA 4.0)",
            "difficult": "English Wikipedia technical body sections (CC BY-SA 4.0)",
            "advanced": "arXiv abstracts (metadata CC0 1.0)",
            "outside_check": f"OneStopEnglish, iastate/onestop_english (CC BY-SA 4.0), {n_onestop} texts",
        },
        "bytes": (OUT / "corpus.jsonl").stat().st_size,
        "seconds": round(time.time() - started),
    }
    (OUT / "data_card.json").write_text(json.dumps(card, indent=2), encoding="utf-8")
    print(json.dumps(card, indent=2), flush=True)


if __name__ == "__main__":
    asyncio.run(main())
