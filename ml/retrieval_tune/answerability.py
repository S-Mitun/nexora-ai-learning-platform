"""U3 (M17): train and test Nexora's own "can these passages answer it?" model.

For every question there are two situations (data.py): the answer's paragraph is in the library (label 1) or it has
been removed (label 0). IndicQA also has questions whose paragraph is in the library but does not hold the answer;
they are reported on their own ("unanswerable flagged") because the text looks right and only the detail is missing.

Compared on the frozen test split, per language:
  12R gate      best meaning score + 0.15 x word coverage, one threshold for all languages (champion)
  12R tuned     the same gate with its weight and threshold tuned per language on dev
  model         logistic regression on 9 search numbers (app/rag/answerable.py), trained on train, its strength of
                regularisation, whether it also learns from unanswerable questions, and its thresholds chosen on dev

Run: PYTHONUTF8=1 python ml/retrieval_tune/answerability.py dev | test [--tag e5]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.preprocessing import StandardScaler

sys.path.insert(0, str(Path(__file__).resolve().parent))
import data  # noqa: E402
from ranking import CHAMPION, Overlap, Params, ranking  # noqa: E402

from app.rag import answerable  # noqa: E402
from app.rag import retrieve as rag  # noqa: E402

REPORT = Path(__file__).with_name("report.json")
MODEL_FILE = data.ROOT / "backend/app/rag/answerable.json"
SPACE = {"e5": "local:intfloat/multilingual-e5-small:384"}
SHOWN = 8  # passages the assistant gets


def tuned(lang: str) -> Params:
    t = rag.TUNING[lang]
    return Params(rrf_k=t.rrf_k, candidates=t.candidates, w_meaning=t.w_meaning, w_words=t.w_words,
                  mmr_lambda=t.mmr_lambda)


def rows(cands: dict, p: Params) -> dict[str, np.ndarray]:
    """Feature rows of each situation; the last two columns are what the 12R gate sees (best meaning, coverage)."""
    overlap = Overlap(cands["passages"])
    out: dict[str, list] = {"present": [], "absent": [], "unanswerable": []}

    def row(lists: dict, terms: list[str]) -> list[float]:
        order = ranking(lists, p, overlap)[:SHOWN]
        agree = bool(lists["words"]) and lists["words"][0][0] == lists["meaning"][0][0]
        scores = [s for _, s in lists["meaning"][: p.candidates]]
        values = answerable.features(scores, [cands["passages"][i] for i in order], terms, agree)
        return [*values, scores[0], values[answerable.FEATURES.index("coverage")]]

    for it in cands["items"]:
        out["present"].append(row(it["present"], it["terms"]))
        out["absent"].append(row(it["absent"], it["terms"]))
    for it in cands["unanswerable"]:
        out["unanswerable"].append(row(it["present"], it["terms"]))
    return {k: np.asarray(v, dtype=np.float64).reshape(-1, len(answerable.FEATURES) + 2) for k, v in out.items()}


def balanced(present: np.ndarray, absent: np.ndarray, threshold: float) -> float:
    return float(((present >= threshold).mean() + (absent < threshold).mean()) / 2)


def best_threshold(present: np.ndarray, absent: np.ndarray) -> float:
    grid = np.unique(np.quantile(np.concatenate([present, absent]), np.linspace(0.01, 0.99, 197)))
    return float(max(grid, key=lambda t: balanced(present, absent, t)))


def strong_threshold(present: np.ndarray, absent: np.ndarray, some: float) -> float:
    """Lowest value above `some` where at least 95 % of the questions above it are answerable."""
    for t in np.unique(np.concatenate([present, absent])):
        if t >= some:
            p, a = int((present >= t).sum()), int((absent >= t).sum())
            if p >= 20 and p / (p + a) >= 0.95:
                return float(t)
    return float(max(present.max(), absent.max()))


def gate(x: np.ndarray, weight: float) -> np.ndarray:
    return x[:, -2] + weight * x[:, -1]


def scores(present: np.ndarray, absent: np.ndarray, un: np.ndarray, t: float) -> dict:
    y = np.r_[np.ones(len(present)), np.zeros(len(absent))]
    return {"balanced_accuracy": round(balanced(present, absent, t), 4),
            "answerable_kept": round(float((present >= t).mean()), 4),
            "missing_caught": round(float((absent < t).mean()), 4),
            "auc": round(float(roc_auc_score(y, np.r_[present, absent])), 4),
            "unanswerable_flagged": round(float((un < t).mean()), 4) if len(un) else None}


def fit(lang: str, tag: str) -> dict:
    p = tuned(lang)
    train = rows(data.build(lang, "train", model_name="", tag=tag), p)
    dev = rows(data.build(lang, "dev", model_name="", tag=tag), p)
    k = len(answerable.FEATURES)
    best: dict = {}
    for with_un in ((False, True) if len(train["unanswerable"]) else (False,)):
        parts = [train["present"], train["absent"]] + ([train["unanswerable"]] if with_un else [])
        x = np.concatenate(parts)[:, :k]
        y = np.r_[np.ones(len(train["present"])), np.zeros(len(x) - len(train["present"]))]
        scaler = StandardScaler().fit(x)
        for c in (0.01, 0.03, 0.1, 0.3, 1.0, 3.0):
            m = LogisticRegression(C=c, class_weight="balanced", max_iter=2000).fit(scaler.transform(x), y)
            prob = {s: m.predict_proba(scaler.transform(dev[s][:, :k]))[:, 1] if len(dev[s]) else np.zeros(0)
                    for s in dev}
            t = best_threshold(prob["present"], prob["absent"])
            value = balanced(prob["present"], prob["absent"], t)
            if len(prob["unanswerable"]):  # a small say for the harder questions; the main job comes first
                value += 0.1 * float((prob["unanswerable"] < t).mean())
            if not best or value > best["value"] + 1e-9:
                best = {"value": value, "C": c, "with_unanswerable": with_un, "some": t,
                        "strong": strong_threshold(prob["present"], prob["absent"], t),
                        "weights": m.coef_[0].tolist(), "bias": float(m.intercept_[0]),
                        "mean": scaler.mean_.tolist(), "scale": scaler.scale_.tolist(),
                        "dev": scores(prob["present"], prob["absent"], prob["unanswerable"], t),
                        "dev_brier": round(float(brier_score_loss(
                            np.r_[np.ones(len(prob["present"])), np.zeros(len(prob["absent"]))],
                            np.r_[prob["present"], prob["absent"]])), 4)}
    tuned_gate = max((balanced(gate(dev["present"], w), gate(dev["absent"], w),
                                best_threshold(gate(dev["present"], w), gate(dev["absent"], w))), w)
                      for w in (0.0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.6))[1]
    best["gate"] = {"weight": tuned_gate,
                    "some": best_threshold(gate(dev["present"], tuned_gate), gate(dev["absent"], tuned_gate))}
    old = rag.EVIDENCE[SPACE["e5"]]
    best["dev_12R"] = scores(gate(dev["present"], old["coverage_weight"]), gate(dev["absent"], old["coverage_weight"]),
                             gate(dev["unanswerable"], old["coverage_weight"]), old["some"])
    best["train_rows"] = {s: len(v) for s, v in train.items()}
    return best


def test(lang: str, tag: str, m: dict) -> dict:
    cands = data.build(lang, "test", model_name="", tag=tag)
    x = rows(cands, tuned(lang))
    was = rows(data.build(lang, "test", model_name="", tag="e5"), CHAMPION)
    old = rag.EVIDENCE[SPACE["e5"]]
    k = len(answerable.FEATURES)

    def prob(a: np.ndarray) -> np.ndarray:
        z = ((a[:, :k] - np.asarray(m["mean"])) / np.asarray(m["scale"])) @ np.asarray(m["weights"]) + m["bias"]
        return 1 / (1 + np.exp(-z))

    p = {s: prob(v) for s, v in x.items()}
    y = np.r_[np.ones(len(p["present"])), np.zeros(len(p["absent"]))]
    strong = np.r_[p["present"], p["absent"]] >= m["strong"]
    return {"12R gate": scores(*(gate(was[s], old["coverage_weight"]) for s in ("present", "absent", "unanswerable")),
                               old["some"]),
            "12R tuned": scores(*(gate(x[s], m["gate"]["weight"]) for s in ("present", "absent", "unanswerable")),
                                m["gate"]["some"]),
            "model": scores(p["present"], p["absent"], p["unanswerable"], m["some"]),
            "model_brier": round(float(brier_score_loss(y, np.r_[p["present"], p["absent"]])), 4),
            "strong": {"share_answerable": round(float(y[strong].mean()), 4) if strong.any() else None,
                       "questions": int(strong.sum())},
            "questions": {s: len(v) for s, v in x.items()}, "fingerprint": cands["fingerprint"]}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("step", choices=("dev", "test"))
    ap.add_argument("--tag", default="e5")
    a = ap.parse_args()
    draft = data.WORK / f"answerable.{a.tag}.json"
    if a.step == "dev":
        fitted = {lang: fit(lang, a.tag) for lang in data.LANGS}
        draft.write_text(json.dumps(fitted, indent=1), encoding="utf-8")
        for lang, m in fitted.items():
            print(lang, "12R", json.dumps(m["dev_12R"]))
            print("   model", json.dumps(m["dev"]), "C", m["C"], "unanswerable in training", m["with_unanswerable"],
                  "some", round(m["some"], 3), "strong", round(m["strong"], 3), "gate", m["gate"])
            print("   weights", dict(zip(answerable.FEATURES, np.round(m["weights"], 2).tolist(), strict=True)))
    else:
        fitted = json.loads(draft.read_text(encoding="utf-8"))
        report = json.loads(REPORT.read_text(encoding="utf-8"))
        key = f"answerability.{a.tag}"
        if key in report:
            raise SystemExit("already scored on the frozen test split")
        report[key] = {lang: {"dev": m["dev"], "dev_12R": m["dev_12R"], "C": m["C"],
                              "with_unanswerable": m["with_unanswerable"], "train_rows": m["train_rows"],
                              "test": test(lang, a.tag, m)} for lang, m in fitted.items()}
        for lang in fitted:
            print(lang, json.dumps(report[key][lang]["test"], indent=1))
        REPORT.write_bytes((json.dumps(report, indent=2, ensure_ascii=False) + "\n").encode())
        MODEL_FILE.write_bytes((json.dumps({
            "about": "Answerability model per question language, written by ml/retrieval_tune/answerability.py "
                     "(numbers: ml/retrieval_tune/report.json).", "space": SPACE.get(a.tag, a.tag),
            "features": list(answerable.FEATURES),
            "languages": {lang: {f: ([round(v, 6) for v in m[f]] if isinstance(m[f], list) else round(m[f], 6))
                                 for f in ("weights", "bias", "mean", "scale", "some", "strong")}
                          for lang, m in fitted.items()}}, indent=1) + "\n").encode())
        print("wrote", MODEL_FILE)
