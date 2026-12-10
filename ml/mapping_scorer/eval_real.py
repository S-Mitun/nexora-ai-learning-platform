"""Evaluate the mapping scorer on REAL materials labelled slide by slide (data dir: datasets/mapping_eval/*.json).

The real sets stay outside git (they contain the student's own slides); only the metrics are committed
(`ml/mapping_scorer/eval_real.json`). They are never used for training — only to measure, honestly, how the trained
model behaves on real slides, which are shorter and more fragmentary than the training passages.

Run: PYTHONUTF8=1 python -I ml/mapping_scorer/eval_real.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.core.config import settings  # noqa: E402
from app.ml.mapping import MappingScorer, pair_features  # noqa: E402

EVAL_DIR = settings.data_dir / "datasets/mapping_eval"
MODEL = settings.data_dir / "models/mapping_scorer"
OUT = Path(__file__).with_name("eval_real.json")


def evaluate(scorer: MappingScorer, data: dict) -> dict:
    page_nos = [int(k) for k in data["pages"]]
    texts = [data["pages"][str(n)] for n in page_nos]
    topics = data["topics"]
    contexts = [data.get("subject", "")] * len(topics)
    probs = scorer.probabilities(pair_features(topics, texts, contexts=contexts).features)
    gold = {(t, p) for t, g in data["gold"].items() for p in g["pages"]}
    predicted = {(t, page_nos[i]) for j, t in enumerate(topics) for i in range(len(page_nos))
                 if probs[i, j] >= scorer.page_threshold and probs[:, j].max() >= scorer.topic_threshold}
    tp = len(gold & predicted)
    found_topics = {t for t, _ in predicted}
    gold_topics = set(data["gold"])
    per_topic = {}
    for j, t in enumerate(topics):
        if t in gold_topics or t in found_topics:
            top = np.argsort(-probs[:, j])[:5]
            per_topic[t] = {"gold_pages": data["gold"].get(t, {}).get("pages", []),
                            "found_pages": sorted(p for tt, p in predicted if tt == t),
                            "best": [[page_nos[i], round(float(probs[i, j]), 3)] for i in top]}
    return {
        "pages": len(page_nos), "topics": len(topics),
        "page_links": {"gold": len(gold), "found": len(predicted), "correct": tp,
                       "precision": round(tp / max(len(predicted), 1), 3), "recall": round(tp / max(len(gold), 1), 3)},
        "topic_links": {"gold": sorted(gold_topics), "found": sorted(found_topics),
                        "precision": round(len(found_topics & gold_topics) / max(len(found_topics), 1), 3),
                        "recall": round(len(found_topics & gold_topics) / max(len(gold_topics), 1), 3)},
        "per_topic": per_topic,
    }


def score_links(gold_map: dict, links: list[tuple[str, list[int]]]) -> dict:
    gold = {(t, p) for t, g in gold_map.items() for p in g["pages"]}
    predicted = {(t, p) for t, pages in links for p in pages}
    tp = len(gold & predicted)
    found_topics, gold_topics = {t for t, _ in links}, set(gold_map)
    return {
        "page_links": {"gold": len(gold), "found": len(predicted), "correct": tp,
                       "precision": round(tp / max(len(predicted), 1), 3), "recall": round(tp / max(len(gold), 1), 3)},
        "topic_links": {"found": sorted(found_topics),
                        "precision": round(len(found_topics & gold_topics) / max(len(found_topics), 1), 3),
                        "recall": round(len(found_topics & gold_topics) / max(len(gold_topics), 1), 3)},
    }


def evaluate_full(data: dict) -> dict:
    """The whole suggestion pipeline (scorer + section reading + check), as the app runs it — calls Groq."""
    import asyncio

    from app.linking.suggest import propose

    titles = data.get("unit_titles", {})
    topics = [{"id": t, "title": t, "unit_label": f"Unit {data['units'][t]}: {titles.get(str(data['units'][t]), '')}"}
              for t in data["topics"]]
    pages = [(int(k), v) for k, v in data["pages"].items()]
    found = asyncio.run(propose(data["material_title"], data["kind"], pages, topics, data.get("subject", "")))
    result = score_links(data["gold"], [(p.topic_id, p.pages) for p in found])
    result["links"] = [{"topic": p.topic_id, "pages": p.pages, "strength": p.strength, "found_by": p.found_by}
                       for p in found]
    return result


def main() -> None:
    scorer = MappingScorer(MODEL)
    full = "--full" in sys.argv
    results = {}
    for path in sorted(EVAL_DIR.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        results[path.stem] = {"scorer_only": evaluate(scorer, data)}
        if full:
            results[path.stem]["full_pipeline"] = evaluate_full(data)
    report = {"model_version": scorer.version, "page_threshold": scorer.page_threshold,
              "topic_threshold": scorer.topic_threshold, "sets": results,
              "note": "scorer_only = the trained model alone; full_pipeline = scorer + section reading by a language "
                      "model + the strict check, exactly as suggestions are made in the app"}
    OUT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n")
    for name, r in results.items():
        for mode, res in r.items():
            print(name, mode, "pages", res["page_links"], "| topics P/R", res["topic_links"]["precision"],
                  res["topic_links"]["recall"], res["topic_links"]["found"])
            for link in res.get("links", []):
                print("   ", link)


if __name__ == "__main__":
    main()
