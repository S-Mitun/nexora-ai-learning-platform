"""Train Nexora's mapping scorer: does a page teach a syllabus topic? (core rule — gradient boosting, ≥ 5 rounds).

Training data (no hand labels exist yet, so the structure of real texts labels itself):
* The 267 topics of the level corpus are kept in their natural order, where neighbours are related (BFS beside DFS,
  Quicksort beside Merge sort). Each run of 12 neighbouring topics is a "syllabus" — hard negatives on purpose.
* A simulated "material" mixes all passages of 6 of those 12 topics (Simple/English Wikipedia sections and arXiv
  abstracts, shuffled). Every (passage, syllabus topic) pair is labelled 1 when the passage comes from that topic's
  article, else 0. Three different materials are drawn per syllabus.
* Syllabi are split 70/15/15 **by topic window**, so test topics never appear in training.

Features: `backend/app/ml/mapping.py` (shared with serving). Model: XGBoost (binary log-loss, depth 4, learning rate
0.05, ≥ 5 and up to 600 boosting rounds, early stopping after 30 rounds without validation improvement), then isotonic
calibration on the validation split. The page threshold is chosen on validation for precision ≥ 0.90 ("only
appropriate links"); topic detection (is the topic in this material at all?) is measured too.
Baselines: meaning similarity alone, keyword coverage alone, BM25 alone (each with its own best validation threshold).

Outputs: model → MAPPING_MODEL_DIR (outside git); `ml/mapping_scorer/report.json` (committed).
Run: PYTHONUTF8=1 python -I ml/mapping_scorer/train.py
"""

from __future__ import annotations

import json
import random
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.core.config import settings  # noqa: E402
from app.ml.mapping import FEATURES, clean_topic, embed, pair_features  # noqa: E402

DATA = settings.data_dir / "datasets/level_corpus"
OUT = settings.data_dir / "models/mapping_scorer"
REPORT = Path(__file__).with_name("report.json")
SEED = 42
SYLLABUS_SIZES = (12, 20, 30, 44)  # real syllabi have 20-50 topics; every size is simulated
DOC_STYLES = ("book", "book", "slides", "slides")  # simulated materials per syllabus
# Subject areas of the corpus topics (index where each run starts) — used as the topic's context, as a syllabus would.
DOMAINS = [(0, "Data structures and algorithms"), (24, "Computer science"), (58, "Artificial intelligence"),
           (94, "Software engineering and security"), (105, "Mathematics"), (147, "Physics and electrical engineering"),
           (193, "Chemistry"), (212, "Biology"), (235, "Economics and environment"), (242, "Computer science")]
HP = {"max_depth": 4, "eta": 0.05, "subsample": 0.8, "colsample_bytree": 0.8, "min_child_weight": 2,
      "max_rounds": 800, "early_stopping": 30, "min_rounds": 5}


def topic_name(title: str) -> str:
    import re

    return re.sub(r"\s*\(.*?\)", "", title).strip()


def domain(index: int) -> str:
    return [name for start, name in DOMAINS if start <= index][-1]


def slide_pages(text: str, rng: random.Random) -> list[str]:
    """Cut a prose passage into 1-4 short slide-like fragments (5-40 words), as lecture slides are."""
    import re

    sentences = [s for s in re.split(r"(?<=[.!?])\s+", text) if s.strip()]
    out, i = [], 0
    while i < len(sentences) and len(out) < 4:
        k = rng.choice((1, 1, 2, 2, 3))
        words = " ".join(sentences[i : i + k]).split()[: rng.randint(8, 40)]
        i += k
        if len(words) >= 5:
            out.append(" ".join(words))
    return out


def main() -> None:
    import joblib
    import xgboost as xgb
    from sklearn.isotonic import IsotonicRegression
    from sklearn.metrics import average_precision_score, f1_score, precision_score, recall_score, roc_auc_score

    sys.path.insert(0, str(ROOT / "ml" / "level_classifier"))
    from build_corpus import TOPIC_LIST

    started = time.time()
    rng = random.Random(SEED)
    rows = [json.loads(line) for line in (DATA / "corpus.jsonl").read_text(encoding="utf-8").splitlines() if line]
    by_topic: dict[str, list[dict]] = {}
    for r in rows:
        by_topic.setdefault(r["topic"], []).append(r)
    topics = [t for t in TOPIC_LIST if len(by_topic.get(t, [])) >= 3]

    names = {t: topic_name(t) for t in topics}
    index_of = {t: TOPIC_LIST.index(t) for t in topics}

    windows, i = [], 0
    while i + 12 <= len(topics):  # contiguous runs of related topics, of realistic syllabus sizes
        size = rng.choice(SYLLABUS_SIZES)
        windows.append(topics[i : i + size])
        i += size
    rng.shuffle(windows)
    n = len(windows)
    split = {"tr": windows[: int(n * 0.7)], "va": windows[int(n * 0.7) : int(n * 0.85)], "te": windows[int(n * 0.85):]}

    # 1) simulated materials: each topic's pages stay TOGETHER (as in real books and decks), topics in random order;
    #    "book" pages are whole passages, "slides" are short fragments, sometimes after a section-title slide.
    def materials(ws: list[list[str]]) -> list[tuple[int, int, list[str], list[str], list[str]]]:
        out = []
        for w_i, window in enumerate(ws):
            for d, style in enumerate(DOC_STYLES):
                present = rng.sample(window, min(len(window) // 2, rng.randint(3, 10)))
                pages, labels = [], []
                for t in present:
                    block = by_topic[t][:]
                    rng.shuffle(block)
                    if style == "slides" and rng.random() < 0.35:
                        header = clean_topic(names[t])
                        pages.append(header.upper() if rng.random() < 0.5 else header)
                        labels.append(t)
                    for r in block:
                        pieces = [r["text"]] if style == "book" else slide_pages(r["text"], rng)
                        pages.extend(pieces)
                        labels.extend([t] * len(pieces))
                out.append((w_i, d, window, pages, labels))
        return out

    docs = {k: materials(v) for k, v in split.items()}

    # 2) embed every distinct page text once (MiniLM, offline), cached on disk between runs
    cache_path = DATA / "embeddings_minilm_pages.npz"
    cached: dict[str, np.ndarray] = {}
    if cache_path.exists():
        z = np.load(cache_path, allow_pickle=True)
        cached = dict(zip(z["texts"].tolist(), z["vectors"]))
    wanted = sorted({p for part in docs.values() for *_, pages, _ in part for p in pages} - set(cached))
    if wanted:
        for text, vec in zip(wanted, embed(wanted)):
            cached[text] = vec
        np.savez(cache_path, texts=np.array(list(cached), dtype=object), vectors=np.vstack(list(cached.values())))
    clean_names = {t: clean_topic(names[t]) for t in topics}
    topic_vec = dict(zip(topics, embed([clean_names[t] for t in topics])))
    ctx_vec = dict(zip(topics, embed([f"{clean_names[t]} — {domain(index_of[t])}" for t in topics])))

    # 3) features for every (page, syllabus topic) pair
    def build(part: list) -> tuple[np.ndarray, np.ndarray, list[tuple[int, int, int]]]:
        X, Y, groups = [], [], []
        for w_i, d, window, pages, labels in part:
            scored = pair_features(
                [names[t] for t in window], pages,
                topic_embeddings=np.vstack([topic_vec[t] for t in window]),
                context_embeddings=np.vstack([ctx_vec[t] for t in window]),
                chunk_embeddings=[cached[p][None, :] for p in pages],
            )
            f = scored.features
            for p, lab in enumerate(labels):
                for j, t in enumerate(window):
                    X.append(f[p, j])
                    Y.append(int(lab == t))
                    groups.append((w_i, d, j))
        return np.array(X, dtype=np.float32), np.array(Y), groups

    data = {k: build(v) for k, v in docs.items()}
    print({k: (len(v[1]), int(v[1].sum())) for k, v in data.items()}, flush=True)

    (Xtr, ytr, _), (Xva, yva, gva), (Xte, yte, gte) = data["tr"], data["va"], data["te"]
    pos_weight = float((ytr == 0).sum() / max((ytr == 1).sum(), 1))
    dtr = xgb.DMatrix(Xtr, label=ytr, feature_names=list(FEATURES))
    dva = xgb.DMatrix(Xva, label=yva, feature_names=list(FEATURES))
    params = {"objective": "binary:logistic", "eval_metric": "logloss", "max_depth": HP["max_depth"], "eta": HP["eta"],
              "subsample": HP["subsample"], "colsample_bytree": HP["colsample_bytree"],
              "min_child_weight": HP["min_child_weight"], "scale_pos_weight": pos_weight, "seed": SEED}
    evals: dict = {}
    booster = xgb.train(params, dtr, num_boost_round=HP["max_rounds"], evals=[(dtr, "train"), (dva, "validation")],
                        early_stopping_rounds=HP["early_stopping"], evals_result=evals, verbose_eval=False)
    rounds = booster.best_iteration + 1
    assert rounds >= HP["min_rounds"], "fewer than 5 boosting rounds"
    booster = booster[:rounds]  # keep exactly the rounds chosen on validation (serving uses the whole saved model)
    curve = [{"round": i + 1, "train_logloss": round(a, 4), "validation_logloss": round(b, 4)}
             for i, (a, b) in enumerate(zip(evals["train"]["logloss"], evals["validation"]["logloss"]))]

    raw_va = booster.predict(dva)
    raw_te = booster.predict(xgb.DMatrix(Xte, feature_names=list(FEATURES)))
    iso = IsotonicRegression(out_of_bounds="clip").fit(raw_va, yva)
    p_va, p_te = iso.predict(raw_va), iso.predict(raw_te)

    def pick_threshold(scores: np.ndarray, labels: np.ndarray, precision_target: float = 0.9) -> float:
        best_t, best_f1 = 0.5, -1.0
        for t in np.unique(np.round(scores, 3)):
            pred = scores >= t
            if pred.sum() == 0:
                continue
            prec = precision_score(labels, pred, zero_division=0)
            f1 = f1_score(labels, pred, zero_division=0)
            if prec >= precision_target and f1 > best_f1:
                best_t, best_f1 = float(t), f1
        if best_f1 < 0:  # target not reachable: best F1
            best_t = max(np.unique(np.round(scores, 3)), key=lambda t: f1_score(labels, scores >= t, zero_division=0))
        return float(best_t)

    def metrics(scores: np.ndarray, labels: np.ndarray, t: float) -> dict:
        pred = scores >= t
        return {"auc": round(roc_auc_score(labels, scores), 4), "average_precision": round(average_precision_score(
            labels, scores), 4), "precision": round(precision_score(labels, pred, zero_division=0), 4),
            "recall": round(recall_score(labels, pred, zero_division=0), 4),
            "f1": round(f1_score(labels, pred, zero_division=0), 4), "threshold": round(t, 3)}

    threshold = pick_threshold(p_va, yva)
    model_test = metrics(p_te, yte, threshold)

    def topic_detection(scores: np.ndarray, labels: np.ndarray, groups: list, t: float) -> dict:
        best: dict = {}
        truth: dict = {}
        for s, y_, g in zip(scores, labels, groups):
            best[g] = max(best.get(g, 0.0), float(s))
            truth[g] = max(truth.get(g, 0), int(y_))
        keys = list(best)
        pred = np.array([best[k] >= t for k in keys])
        lab = np.array([truth[k] for k in keys])
        return {"topics_judged": len(keys), "precision": round(precision_score(lab, pred, zero_division=0), 4),
                "recall": round(recall_score(lab, pred, zero_division=0), 4),
                "f1": round(f1_score(lab, pred, zero_division=0), 4)}

    # Topic decision ("is this topic in the material at all?") gets its own, stricter threshold: a topic is suggested
    # only when its best page reaches it. Chosen on validation for >= 90% precision, best F1.
    def best_per_topic(scores: np.ndarray, labels: np.ndarray, groups: list) -> tuple[np.ndarray, np.ndarray]:
        best: dict = {}
        truth: dict = {}
        for s_, y_, g in zip(scores, labels, groups):
            best[g] = max(best.get(g, 0.0), float(s_))
            truth[g] = max(truth.get(g, 0), int(y_))
        return np.array(list(best.values())), np.array([truth[k] for k in best])

    tv_scores, tv_labels = best_per_topic(p_va, yva, gva)
    # The scorer is the high-recall first stage: a language model then checks every candidate topic and drops the
    # ones the pages only mention. So the topic cut-off keeps >= 95% of the real topics (best precision at that).
    def recall_threshold(scores: np.ndarray, labels: np.ndarray, target: float = 0.95) -> float:
        best_t, best_p = float(scores.min()), -1.0
        for t_ in np.unique(np.round(scores, 3)):
            pred = scores >= t_
            if recall_score(labels, pred, zero_division=0) >= target:
                prec = precision_score(labels, pred, zero_division=0)
                if prec > best_p:
                    best_t, best_p = float(t_), prec
        return best_t

    topic_threshold = recall_threshold(tv_scores, tv_labels)

    baselines = {}
    for name in ("cos_max", "coverage", "bm25"):
        k = FEATURES.index(name)
        t = pick_threshold(Xva[:, k], yva)
        baselines[name] = metrics(Xte[:, k], yte, t)
    importance = booster.get_score(importance_type="gain")
    total_gain = sum(importance.values()) or 1.0

    report = {
        "model": "mapping_scorer", "version": time.strftime("%Y%m%d"), "seed": SEED, "hyperparameters": HP,
        "features": list(FEATURES), "embedding_model": "sentence-transformers/all-MiniLM-L6-v2",
        "data": {"topics": len(topics), "syllabi": len(windows), "materials_per_syllabus": list(DOC_STYLES),
                 "topics_per_syllabus": list(SYLLABUS_SIZES), "topics_present_per_material": "3-10",
                 "simulation": "each topic's pages kept together; book pages = passages; slides = 5-40-word "
                               "fragments, 35% with a section-title slide; topic context = subject area",
                 "pairs": {k: {"pairs": len(v[1]), "positives": int(v[1].sum())} for k, v in data.items()},
                 "split": "by topic window (test topics never seen in training)"},
        "boosting_rounds": rounds, "learning_curve": curve, "calibration": "isotonic on validation",
        "page_threshold": round(threshold, 3),
        "threshold_rule": "page: precision >= 0.90 on validation, best F1; "
                          "topic: recall >= 0.95 (a language model checks every candidate)",
        "test_pages": model_test,
        "topic_threshold": round(topic_threshold, 3),
        "test_topic_detection_at_page_threshold": topic_detection(p_te, yte, gte, threshold),
        "test_topic_detection": topic_detection(p_te, yte, gte, topic_threshold),
        "baselines_test_pages": baselines,
        "feature_importance_gain_share": {k: round(v / total_gain, 3) for k, v in sorted(
            importance.items(), key=lambda kv: -kv[1])},
        "seconds": round(time.time() - started),
    }
    REPORT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({k: report[k] for k in ("boosting_rounds", "page_threshold", "topic_threshold", "test_pages",
                                             "test_topic_detection", "test_topic_detection_at_page_threshold",
                                             "baselines_test_pages", "feature_importance_gain_share")}, indent=1))

    OUT.mkdir(parents=True, exist_ok=True)
    booster.save_model(str(OUT / "model.json"))
    joblib.dump(iso, OUT / "calibrator.joblib")
    (OUT / "meta.json").write_text(json.dumps({"version": report["version"], "features": list(FEATURES),
                                               "rounds": rounds, "page_threshold": report["page_threshold"],
                                               "topic_threshold": report["topic_threshold"],
                                               "test_f1": model_test["f1"]}, indent=2), encoding="utf-8")
    print("saved", OUT)


if __name__ == "__main__":
    main()
