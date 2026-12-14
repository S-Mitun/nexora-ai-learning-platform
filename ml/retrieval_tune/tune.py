"""U3: tune the search settings per question language (Optuna, dev split only).

  python ml/retrieval_tune/tune.py dev            search on dev, writes <data>/datasets/u3_retrieval/chosen.json
  python ml/retrieval_tune/tune.py test           ONE frozen-test comparison: today's settings against the tuned ones
  (add --tag e5ft for another embedding model, --rerank to let the tuner use saved reranker scores)

Dev uses 5 folds of questions: a setting's value is its mean MRR@10 minus half the spread between folds, so settings
that only suit a few questions are not chosen. A language keeps today's settings if the tuned ones do not win on test.
"""

from __future__ import annotations

import argparse
import json
import pickle
import sys
import time
from pathlib import Path

import numpy as np
import optuna

sys.path.insert(0, str(Path(__file__).resolve().parent))
import data  # noqa: E402
from ranking import CHAMPION, Overlap, Params, check_same_as_app, metrics, paired_bootstrap, ranks  # noqa: E402

REPORT = Path(__file__).with_name("report.json")
TRIALS = 200
FOLDS = 5


def rerank_scores(tag: str, lang: str, split: str, cands: dict) -> list[dict[int, float]] | None:
    path = data.WORK / f"rerank.{tag}.{lang}.{split}.pkl"
    if not path.is_file():
        return None
    saved = pickle.loads(path.read_bytes())  # written by rerank.py
    assert saved["fingerprint"] == cands["fingerprint"], "reranker scores belong to other data"
    return saved["scores"]


def value(found: list[int | None]) -> float:
    rr = np.asarray([1 / r if r else 0.0 for r in found])
    folds = [rr[i::FOLDS].mean() for i in range(FOLDS)]
    return float(np.mean(folds) - 0.5 * np.std(folds))


def search(cands: dict, overlap: Overlap, rerank: list | None, trials: int, seed: int) -> tuple[Params, float]:
    def objective(trial: optuna.Trial) -> float:
        p = Params(rrf_k=trial.suggest_int("rrf_k", 1, 100, log=True),
                   candidates=trial.suggest_int("candidates", 20, 60, step=10),
                   w_words=trial.suggest_float("w_words", 0.2, 3.0, log=True),
                   mmr_lambda=trial.suggest_float("mmr_lambda", 0.7, 1.0),
                   rerank_depth=trial.suggest_int("rerank_depth", 5, 30, step=5) if rerank else 0,
                   rerank_weight=trial.suggest_float("rerank_weight", 0.0, 1.0) if rerank else 0.0)
        return value(ranks(cands, p, overlap, rerank))

    study = optuna.create_study(direction="maximize", sampler=optuna.samplers.TPESampler(seed=seed))
    start = {"rrf_k": 60, "candidates": 30, "w_words": 1.0, "mmr_lambda": 0.9}
    study.enqueue_trial({**start, **({"rerank_depth": 10, "rerank_weight": 0.5} if rerank else {})})
    study.optimize(objective, n_trials=trials)
    b = study.best_params
    return Params(rrf_k=b["rrf_k"], candidates=b["candidates"], w_words=round(b["w_words"], 3),
                  mmr_lambda=round(b["mmr_lambda"], 3), rerank_depth=b.get("rerank_depth", 0),
                  rerank_weight=round(b.get("rerank_weight", 0.0), 3)), study.best_value


def chosen_path() -> Path:
    return data.WORK / "chosen.json"


def run_dev(tag: str, use_rerank: bool, trials: int) -> None:
    saved = json.loads(chosen_path().read_text(encoding="utf-8")) if chosen_path().is_file() else {}
    name = f"{tag}{'+rerank' if use_rerank else ''}"
    for lang in data.LANGS:
        t = time.time()
        cands = data.build(lang, "dev", model_name="", tag=tag)
        overlap = Overlap(cands["passages"])
        rer = rerank_scores(tag, lang, "dev", cands) if use_rerank else None
        if use_rerank and rer is None:
            raise SystemExit(f"no reranker scores for {tag} {lang} dev: run rerank.py first")
        best, score = search(cands, overlap, rer, trials, seed=data.SEED)
        n = min(60, len(cands["items"]))
        same = {"champion": check_same_as_app(cands, CHAMPION, overlap, n),
                "tuned": check_same_as_app(cands, best, overlap, n) if not use_rerank else None}
        assert same["champion"] == n and same["tuned"] in (n, None), f"the fast copy differs from the app: {same}"
        saved.setdefault(name, {})[lang] = {
            "params": best.as_dict(), "dev": metrics(ranks(cands, best, overlap, rer)),
            "dev_champion": metrics(ranks(cands, CHAMPION, overlap)), "trials": trials,
            "robust_value": round(score, 4), "fingerprint": cands["fingerprint"]}
        s = saved[name][lang]
        print(f"{name} {lang}: dev MRR {s['dev_champion']['mrr']} -> {s['dev']['mrr']}  {best}  "
              f"({time.time() - t:.0f} s)", flush=True)
        chosen_path().write_text(json.dumps(saved, indent=1), encoding="utf-8")


def run_test(tag: str, use_rerank: bool) -> None:
    name = f"{tag}{'+rerank' if use_rerank else ''}"
    chosen = json.loads(chosen_path().read_text(encoding="utf-8"))[name]
    report = json.loads(REPORT.read_text(encoding="utf-8")) if REPORT.is_file() else {"stage": "U3", "test_runs": {}}
    if name in report["test_runs"]:
        raise SystemExit(f"{name} was already scored on the frozen test split: one run per candidate")
    out = {}
    for lang in data.LANGS:
        base = data.build(lang, "test", model_name="", tag="e5")  # today's search always runs on today's model
        cands = data.build(lang, "test", model_name="", tag=tag)
        assert base["fingerprint"] == cands["fingerprint"]
        rer = rerank_scores(tag, lang, "test", cands) if use_rerank else None
        overlap = Overlap(cands["passages"])
        p = Params(**chosen[lang]["params"])
        before, after = ranks(base, CHAMPION, overlap), ranks(cands, p, overlap, rer)
        gain = paired_bootstrap(before, after)
        out[lang] = {"params": p.as_dict(), "dev": chosen[lang]["dev"], "dev_champion": chosen[lang]["dev_champion"],
                     "champion": metrics(before), "candidate": metrics(after), "gain": gain,
                     "wins": gain["mrr_gain"] > 0, "fingerprint": cands["fingerprint"]}
        print(f"{name} {lang}: test MRR {out[lang]['champion']['mrr']} -> {out[lang]['candidate']['mrr']}  {gain}")
    report["test_runs"][name] = out
    REPORT.write_bytes((json.dumps(report, indent=2, ensure_ascii=False) + "\n").encode())


if __name__ == "__main__":
    optuna.logging.set_verbosity(optuna.logging.WARNING)
    ap = argparse.ArgumentParser()
    ap.add_argument("step", choices=("dev", "test"))
    ap.add_argument("--tag", default="e5")
    ap.add_argument("--rerank", action="store_true")
    ap.add_argument("--trials", type=int, default=TRIALS)
    a = ap.parse_args()
    if a.step == "dev":
        run_dev(a.tag, a.rerank, a.trials)
    else:
        run_test(a.tag, a.rerank)
