"""Train Nexora's level classifier (Easy / Moderate / Difficult / Advanced) — 09R core rule.

Pipeline
1. Corpus `<NEXORA_DATA_DIR>/datasets/level_corpus/corpus.jsonl` (build_corpus.py). Split **by topic** 70/15/15, so the
   test topics were never seen in training (the model must judge level, not recognise subjects).
2. Features: 24 readability/style measures (`backend/app/ml/level.py`, shared with serving)
   + TF-IDF (words and word pairs) → truncated SVD (128 dims), fitted on the training split only; standardised.
3. Model: MLP 152 → hidden layer(s) → 4 (ReLU, dropout), class-weighted cross-entropy loss, Adam (lr 1e-3, weight
   decay), mini-batches of 64; backpropagation every batch. Up to 80 epochs, at least 5; early stopping when the
   validation loss has not improved for 8 epochs; the best epoch's weights are kept. Four sizes/regularisation
   settings (GRID) are trained and the one with the lowest validation loss is kept — all four are reported.
4. Test on the held-out topics against three baselines: majority class, a readability formula (Flesch–Kincaid grade with
   thresholds fitted on training data) and logistic regression on the same features.
5. Outside check on OneStopEnglish (same news texts at 3 reading levels, never used for training): the predicted level
   should rise from Elementary → Intermediate → Advanced (Spearman correlation).

Outputs: weights → LEVEL_MODEL_DIR (outside git); `ml/level_classifier/report.json` (committed).
Run: PYTHONUTF8=1 python -I ml/level_classifier/train.py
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
from app.ml.level import FEATURE_NAMES, LEVELS, passages, readability  # noqa: E402

DATA = settings.data_dir / "datasets/level_corpus"
MODEL_DIR = settings.data_dir / "models/level_classifier"
REPORT = Path(__file__).with_name("report.json")
SEED = 42
HP = {"lr": 1e-3, "batch": 64, "max_epochs": 80, "min_epochs": 5, "patience": 8, "svd_dims": 128,
      "tfidf_max_features": 30000}
# Small search over network size and regularisation, chosen by validation loss (all runs are reported).
GRID = [
    {"hidden": [128, 64], "dropout": 0.2, "weight_decay": 1e-4},
    {"hidden": [64, 32], "dropout": 0.3, "weight_decay": 1e-3},
    {"hidden": [256], "dropout": 0.4, "weight_decay": 1e-3},
    {"hidden": [64], "dropout": 0.5, "weight_decay": 3e-3},
]


def split_by_topic(rows: list[dict]) -> tuple[list[dict], list[dict], list[dict]]:
    topics = sorted({r["topic"] for r in rows})
    random.Random(SEED).shuffle(topics)
    n = len(topics)
    train_t, val_t = set(topics[: int(n * 0.7)]), set(topics[int(n * 0.7) : int(n * 0.85)])
    tr = [r for r in rows if r["topic"] in train_t]
    va = [r for r in rows if r["topic"] in val_t]
    te = [r for r in rows if r["topic"] not in train_t and r["topic"] not in val_t]
    return tr, va, te


def main() -> None:
    import joblib
    import torch
    from scipy.stats import spearmanr
    from sklearn.decomposition import TruncatedSVD
    from sklearn.dummy import DummyClassifier
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
    from sklearn.pipeline import make_pipeline

    started = time.time()
    random.seed(SEED)
    np.random.seed(SEED)
    torch.manual_seed(SEED)

    rows = [json.loads(line) for line in (DATA / "corpus.jsonl").read_text(encoding="utf-8").splitlines() if line]
    card = json.loads((DATA / "data_card.json").read_text(encoding="utf-8"))
    tr, va, te = split_by_topic(rows)
    parts = {"tr": tr, "va": va, "te": te}
    y = {name: np.array([LEVELS.index(r["label"]) for r in part]) for name, part in parts.items()}
    texts = {"tr": [r["text"] for r in tr], "va": [r["text"] for r in va], "te": [r["text"] for r in te]}
    print({k: len(v) for k, v in texts.items()}, flush=True)

    vectoriser = make_pipeline(
        TfidfVectorizer(ngram_range=(1, 2), min_df=2, max_features=HP["tfidf_max_features"], sublinear_tf=True),
        TruncatedSVD(HP["svd_dims"], random_state=SEED),
    )
    vectoriser.fit(texts["tr"])

    def feats(t: list[str]) -> np.ndarray:
        return np.hstack([np.vstack([readability(x) for x in t]), vectoriser.transform(t)]).astype(np.float32)

    X = {k: feats(v) for k, v in texts.items()}
    mean, scale = X["tr"].mean(axis=0), X["tr"].std(axis=0) + 1e-6
    Xs = {k: (v - mean) / scale for k, v in X.items()}

    # ---------------------------------------------------------------- MLP (PyTorch, backpropagation + Adam)
    counts = np.bincount(y["tr"], minlength=len(LEVELS))
    weights = torch.tensor(len(y["tr"]) / (len(LEVELS) * np.maximum(counts, 1)), dtype=torch.float32)
    loss_fn = torch.nn.CrossEntropyLoss(weight=weights)
    xt, yt = torch.tensor(Xs["tr"]), torch.tensor(y["tr"])
    xv, yv = torch.tensor(Xs["va"]), torch.tensor(y["va"])

    def train_mlp(cfg: dict) -> tuple[torch.nn.Module, list[dict], list[int]]:
        torch.manual_seed(SEED)
        dims = [Xs["tr"].shape[1], *cfg["hidden"], len(LEVELS)]
        layers: list[torch.nn.Module] = []
        for i in range(len(dims) - 1):
            layers.append(torch.nn.Linear(dims[i], dims[i + 1]))
            if i < len(dims) - 2:
                layers += [torch.nn.ReLU(), torch.nn.Dropout(cfg["dropout"])]
        net = torch.nn.Sequential(*layers)
        opt = torch.optim.Adam(net.parameters(), lr=HP["lr"], weight_decay=cfg["weight_decay"])
        history, best, best_state, waited = [], float("inf"), None, 0
        for epoch in range(1, HP["max_epochs"] + 1):
            net.train()
            order = torch.randperm(len(xt))
            total = 0.0
            for start in range(0, len(xt), HP["batch"]):
                idx = order[start : start + HP["batch"]]
                opt.zero_grad()
                loss = loss_fn(net(xt[idx]), yt[idx])
                loss.backward()  # backpropagation: gradients of the loss w.r.t. every weight and bias
                opt.step()  # Adam: gradient-descent step with per-weight adaptive learning rates
                total += float(loss) * len(idx)
            net.eval()
            with torch.no_grad():
                logits = net(xv)
                val_loss = float(loss_fn(logits, yv))
                pred = logits.argmax(1).numpy()
            history.append({"epoch": epoch, "train_loss": round(total / len(xt), 4), "val_loss": round(val_loss, 4),
                            "val_accuracy": round(accuracy_score(y["va"], pred), 4),
                            "val_macro_f1": round(f1_score(y["va"], pred, average="macro"), 4)})
            if val_loss < best - 1e-4:
                best, waited = val_loss, 0
                best_state = {k: v.clone() for k, v in net.state_dict().items()}
            else:
                waited += 1
                if epoch >= HP["min_epochs"] and waited >= HP["patience"]:
                    break
        net.load_state_dict(best_state)
        return net, history, dims

    # Size and regularisation are chosen on the validation split (the test split is used once, at the end).
    search = []
    best_run = None
    for cfg in GRID:
        net_c, hist_c, dims_c = train_mlp(cfg)
        best_epoch_c = min(hist_c, key=lambda h: h["val_loss"])
        search.append({**cfg, "epochs_run": len(hist_c), "best_epoch": best_epoch_c["epoch"],
                       "val_loss": best_epoch_c["val_loss"], "val_macro_f1": best_epoch_c["val_macro_f1"]})
        print(search[-1], flush=True)
        if best_run is None or best_epoch_c["val_loss"] < best_run[3]:
            best_run = (net_c, hist_c, dims_c, best_epoch_c["val_loss"], cfg)
    net, history, dims, _, chosen = best_run
    best_epoch = min(history, key=lambda h: h["val_loss"])["epoch"]

    # ---------------------------------------------------------------- probabilities of the candidate models
    from sklearn.metrics import log_loss

    W = {k: v.detach().numpy() for k, v in net.state_dict().items()}
    lin = [k[: -len(".weight")] for k in W if k.endswith(".weight")]

    def softmax(h: np.ndarray) -> np.ndarray:
        e = np.exp(h - h.max(1, keepdims=True))
        return e / e.sum(1, keepdims=True)

    def mlp_probs(h: np.ndarray) -> np.ndarray:
        for i, name in enumerate(lin):
            h = h @ W[f"{name}.weight"].T + W[f"{name}.bias"]
            if i < len(lin) - 1:
                h = np.maximum(h, 0)
        return softmax(h)

    lr_model = LogisticRegression(max_iter=2000, class_weight="balanced").fit(Xs["tr"], y["tr"])

    def lr_probs(h: np.ndarray) -> np.ndarray:
        return softmax(h @ lr_model.coef_.T + lr_model.intercept_)

    candidates = {"mlp": mlp_probs, "mlp+logreg": lambda h: (mlp_probs(h) + lr_probs(h)) / 2}
    # The network is always part of what ships; validation (never test) decides whether averaging it with the
    # linear model helps.
    selection = {}
    for name, fn in candidates.items():
        pv = fn(Xs["va"])
        selection[name] = {"val_log_loss": round(float(log_loss(y["va"], pv, labels=list(range(len(LEVELS))))), 4),
                           "val_macro_f1": round(f1_score(y["va"], pv.argmax(1), average="macro"), 4)}
    shipped = min(selection, key=lambda k: selection[k]["val_log_loss"])
    predict = candidates[shipped]
    test_pred = predict(Xs["te"]).argmax(1)

    def scores(pred: np.ndarray) -> dict:
        return {"accuracy": round(accuracy_score(y["te"], pred), 4),
                "macro_f1": round(f1_score(y["te"], pred, average="macro"), 4)}

    # ---------------------------------------------------------------- baselines
    majority = DummyClassifier(strategy="most_frequent").fit(Xs["tr"], y["tr"]).predict(Xs["te"])
    fk = FEATURE_NAMES.index("fk_grade")
    grade_tr, grade_te = X["tr"][:, fk], X["te"][:, fk]
    cuts = [float(np.median(grade_tr[(y["tr"] == a) | (y["tr"] == a + 1)])) for a in range(len(LEVELS) - 1)]
    cuts = sorted(cuts)
    formula = np.searchsorted(cuts, grade_te)
    test = scores(test_pred)
    baselines = {"majority_class": scores(majority), "readability_formula_fk_grade": scores(formula),
                 "logistic_regression_same_features": scores(lr_probs(Xs["te"]).argmax(1)),
                 "mlp_alone": scores(mlp_probs(Xs["te"]).argmax(1))}

    # ---------------------------------------------------------------- outside check: OneStopEnglish
    onestop: dict = {"available": False}
    path = DATA / "onestop.parquet"
    if path.exists():
        import pandas as pd

        df = pd.read_parquet(path)
        exp, lab = [], []
        for text, level in zip(df["text"], df["label"]):
            parts = passages(str(text))
            if parts:
                p = predict((feats(parts[:20]) - mean) / scale).mean(0)
                exp.append(float(p @ np.arange(len(LEVELS))))
                lab.append(int(level))
        exp_a, lab_a = np.array(exp), np.array(lab)
        rho = spearmanr(exp_a, lab_a)
        reading_levels = ["elementary", "intermediate", "advanced"]
        onestop = {"available": True, "texts": len(exp), "spearman_rho": round(float(rho.statistic), 4),
                   "p_value": float(rho.pvalue),
                   "mean_predicted_level_0_to_3": {name: round(float(exp_a[lab_a == i].mean()), 3)
                                                   for i, name in enumerate(reading_levels)}}

    ships = test["macro_f1"] > max(baselines["majority_class"]["macro_f1"],
                                   baselines["readability_formula_fk_grade"]["macro_f1"])
    report = {
        "model": "level_classifier", "version": time.strftime("%Y%m%d"), "seed": SEED, "hyperparameters": HP,
        "architecture": f"MLP {' → '.join(map(str, dims))} (ReLU, dropout {chosen['dropout']}, "
                        f"weight decay {chosen['weight_decay']}), softmax",
        "hyperparameter_search": {"chosen_by": "lowest validation loss", "runs": search},
        "shipped": shipped,
        "ensemble_selection": {"chosen_by": "lowest validation log-loss", "candidates": selection},
        "training": "class-weighted cross-entropy, backpropagation, Adam; early stopping on validation loss",
        "features": {"readability": list(FEATURE_NAMES), "text_vector": f"TF-IDF 1-2 grams → SVD {HP['svd_dims']}"},
        "data_card": card,
        "split": {"by": "topic", "train": len(tr), "validation": len(va), "test": len(te),
                  "test_topics": sorted({r["topic"] for r in te})},
        "epochs_run": len(history), "best_epoch": best_epoch, "history": history,
        "test": {**test, "per_class": classification_report(y["te"], test_pred, target_names=list(LEVELS),
                                                            output_dict=True, zero_division=0),
                 "confusion_matrix": {"labels": list(LEVELS), "rows_true_cols_pred":
                                      confusion_matrix(y["te"], test_pred).tolist()}},
        "baselines": baselines, "beats_baselines": bool(ships), "target_macro_f1": 0.75,
        "meets_target": test["macro_f1"] >= 0.75, "outside_check_onestop_english": onestop,
        "seconds": round(time.time() - started),
    }
    REPORT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({k: report[k] for k in ("shipped", "ensemble_selection", "test", "baselines", "beats_baselines",
                                             "outside_check_onestop_english")}, indent=1, default=str)[:3000])

    if ships:
        MODEL_DIR.mkdir(parents=True, exist_ok=True)
        export = {"mean": mean.astype(np.float32), "scale": scale.astype(np.float32)}
        for i, name in enumerate(lin, 1):
            export[f"W{i}"] = W[f"{name}.weight"].T.astype(np.float32)  # (in, out) for h @ W
            export[f"b{i}"] = W[f"{name}.bias"].astype(np.float32)
        if shipped == "mlp+logreg":
            export["LR_W"] = lr_model.coef_.T.astype(np.float32)
            export["LR_b"] = lr_model.intercept_.astype(np.float32)
        np.savez(MODEL_DIR / "mlp.npz", **export)
        joblib.dump(vectoriser, MODEL_DIR / "vectoriser.joblib")
        (MODEL_DIR / "meta.json").write_text(json.dumps({
            "labels": list(LEVELS), "layers": len(lin), "version": report["version"], "shipped": shipped,
            "test_macro_f1": test["macro_f1"], "features": len(FEATURE_NAMES) + HP["svd_dims"]}, indent=2),
            encoding="utf-8")
        print("saved model to", MODEL_DIR)
    else:
        print("NOT saved: the model does not beat the baselines")


if __name__ == "__main__":
    main()
