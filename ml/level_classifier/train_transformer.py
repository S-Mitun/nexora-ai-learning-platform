"""Level classifier v2 — fine-tune a small transformer end to end (09R core rule: "train deeper").

Model: sentence-transformers/all-MiniLM-L6-v2 (6 transformer layers, ~22M weights; already on disk in the Hugging Face
cache — run offline) → mean-pooled sentence vector (384) + the 24 readability measures from `app/ml/level.py`
(standardised) → dropout → 128 ReLU → 4 levels.
Training: every weight, including the transformer's, is updated by backpropagation; class-weighted cross-entropy;
AdamW (2e-5 for the transformer, 1e-3 for the head) with linear warm-up/decay; 5–10 epochs with early stopping on
validation loss (patience 2) keeping the best epoch. Same topic split (seed 42) as train.py, so the results compare.
Validation then decides what ships: v2 alone, or v2 averaged with v1 (train.py's model).

Outputs: weights → <NEXORA_DATA_DIR>/models/level_classifier_v2 (outside git), `report_v2.json` next to this file.
Run: PYTHONUTF8=1 HF_HUB_OFFLINE=1 python -I ml/level_classifier/train_transformer.py
"""

from __future__ import annotations

import json
import os
import random
import sys
import time
from pathlib import Path

import numpy as np

os.environ.setdefault("HF_HUB_OFFLINE", "1")  # the base model is already on disk: never download
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).parent))
from train import DATA, SEED, split_by_topic  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.ml.level import LEVELS, load, passages, readability  # noqa: E402

BASE = "sentence-transformers/all-MiniLM-L6-v2"
OUT = settings.data_dir / "models/level_classifier_v2"
V1 = settings.data_dir / "models/level_classifier"
REPORT = Path(__file__).with_name("report_v2.json")
HP = {"max_len": 256, "batch": 16, "lr_encoder": 2e-5, "lr_head": 1e-3, "weight_decay": 0.01, "warmup": 0.1,
      "max_epochs": 10, "min_epochs": 5, "patience": 2, "dropout": 0.2, "head": 128}


def main() -> None:
    import torch
    from scipy.stats import spearmanr
    from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score, log_loss
    from transformers import AutoModel, AutoTokenizer, get_linear_schedule_with_warmup

    from app.ml.level import LevelHead

    started = time.time()
    random.seed(SEED)
    np.random.seed(SEED)
    torch.manual_seed(SEED)
    torch.set_num_threads(max(1, (os.cpu_count() or 4) - 1))

    rows = [json.loads(line) for line in (DATA / "corpus.jsonl").read_text(encoding="utf-8").splitlines() if line]
    tr, va, te = split_by_topic(rows)
    parts = {"tr": tr, "va": va, "te": te}
    texts = {k: [r["text"] for r in v] for k, v in parts.items()}
    y = {k: np.array([LEVELS.index(r["label"]) for r in v]) for k, v in parts.items()}
    dense = {k: np.vstack([readability(t) for t in v]) for k, v in texts.items()}
    mean, scale = dense["tr"].mean(0), dense["tr"].std(0) + 1e-6
    dense = {k: ((v - mean) / scale).astype(np.float32) for k, v in dense.items()}
    print({k: len(v) for k, v in texts.items()}, flush=True)

    tok = AutoTokenizer.from_pretrained(BASE)
    encoder = AutoModel.from_pretrained(BASE)
    model = LevelHead(encoder, len(mean), HP["head"], HP["dropout"], len(LEVELS))

    def batches(split: str, shuffle: bool):
        idx = np.arange(len(texts[split]))
        if shuffle:
            np.random.shuffle(idx)
        for s in range(0, len(idx), HP["batch"]):
            b = idx[s : s + HP["batch"]]
            enc = tok([texts[split][i] for i in b], truncation=True, max_length=HP["max_len"], padding=True,
                      return_tensors="pt")
            yield enc, torch.tensor(dense[split][b]), torch.tensor(y[split][b])

    def predict(split: str) -> np.ndarray:
        model.eval()
        out = []
        with torch.no_grad():
            for enc, d, _ in batches(split, False):
                out.append(torch.softmax(model(enc["input_ids"], enc["attention_mask"], d), -1).numpy())
        return np.vstack(out)

    counts = np.bincount(y["tr"], minlength=len(LEVELS))
    loss_fn = torch.nn.CrossEntropyLoss(weight=torch.tensor(len(y["tr"]) / (len(LEVELS) * counts), dtype=torch.float32))
    opt = torch.optim.AdamW(
        [{"params": model.encoder.parameters(), "lr": HP["lr_encoder"]},
         {"params": model.head.parameters(), "lr": HP["lr_head"]}],
        weight_decay=HP["weight_decay"],
    )
    steps = HP["max_epochs"] * ((len(texts["tr"]) + HP["batch"] - 1) // HP["batch"])
    sched = get_linear_schedule_with_warmup(opt, int(steps * HP["warmup"]), steps)

    history, best, best_state, waited = [], float("inf"), None, 0
    for epoch in range(1, HP["max_epochs"] + 1):
        model.train()
        total, n = 0.0, 0
        t0 = time.time()
        for enc, d, yy in batches("tr", True):
            opt.zero_grad()
            loss = loss_fn(model(enc["input_ids"], enc["attention_mask"], d), yy)
            loss.backward()  # backpropagation through the head AND all six transformer layers
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            total += float(loss) * len(yy)
            n += len(yy)
        pv = predict("va")
        val_loss = float(loss_fn(torch.log(torch.tensor(pv) + 1e-9), torch.tensor(y["va"])))
        history.append({"epoch": epoch, "train_loss": round(total / n, 4), "val_loss": round(val_loss, 4),
                        "val_macro_f1": round(f1_score(y["va"], pv.argmax(1), average="macro"), 4),
                        "seconds": round(time.time() - t0)})
        print(history[-1], flush=True)
        if val_loss < best - 1e-4:
            best, waited = val_loss, 0
            best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
        else:
            waited += 1
            if epoch >= HP["min_epochs"] and waited >= HP["patience"]:
                break
    model.load_state_dict(best_state)
    best_epoch = min(history, key=lambda h: h["val_loss"])["epoch"]

    # ---------------------------------------------------------------- what ships: v2 alone or v2 + v1, by validation
    p2 = {s: predict(s) for s in ("va", "te")}
    v1 = load(V1)
    p1 = {s: v1.probabilities(texts[s]) for s in ("va", "te")} if v1 else None
    candidates = {"v2": p2}
    if p1:
        candidates["v2+v1"] = {s: (p2[s] + p1[s]) / 2 for s in ("va", "te")}
        candidates["v1 (baseline)"] = p1
    selection = {k: {"val_log_loss": round(float(log_loss(y["va"], v["va"], labels=list(range(len(LEVELS))))), 4),
                     "val_macro_f1": round(f1_score(y["va"], v["va"].argmax(1), average="macro"), 4),
                     "test_accuracy": round(accuracy_score(y["te"], v["te"].argmax(1)), 4),
                     "test_macro_f1": round(f1_score(y["te"], v["te"].argmax(1), average="macro"), 4)}
                 for k, v in candidates.items()}
    choices = [k for k in candidates if k != "v1 (baseline)"]
    shipped = min(choices, key=lambda k: selection[k]["val_log_loss"])
    test_pred = candidates[shipped]["te"].argmax(1)

    # ---------------------------------------------------------------- outside check: OneStopEnglish
    onestop: dict = {"available": False}
    path = DATA / "onestop.parquet"
    if path.exists():
        import pandas as pd

        df = pd.read_parquet(path)
        exp, lab = [], []
        model.eval()
        for text, level in zip(df["text"], df["label"]):
            chunks = passages(str(text))[:12]
            if not chunks:
                continue
            enc = tok(chunks, truncation=True, max_length=HP["max_len"], padding=True, return_tensors="pt")
            d = torch.tensor(((np.vstack([readability(c) for c in chunks]) - mean) / scale).astype(np.float32))
            with torch.no_grad():
                p = torch.softmax(model(enc["input_ids"], enc["attention_mask"], d), -1).numpy()
            if shipped == "v2+v1" and v1:
                p = (p + v1.probabilities(chunks)) / 2
            exp.append(float(p.mean(0) @ np.arange(len(LEVELS))))
            lab.append(int(level))
        exp_a, lab_a = np.array(exp), np.array(lab)
        rho = spearmanr(exp_a, lab_a)
        onestop = {"available": True, "texts": len(exp), "spearman_rho": round(float(rho.statistic), 4),
                   "mean_predicted_level_0_to_3": {n: round(float(exp_a[lab_a == i].mean()), 3)
                                                   for i, n in enumerate(["elementary", "intermediate", "advanced"])}}

    report = {
        "model": "level_classifier_v2", "version": time.strftime("%Y%m%d"), "seed": SEED, "base_model": BASE,
        "hyperparameters": HP, "shipped": shipped,
        "architecture": "MiniLM-L6 (fine-tuned) mean pooling ⊕ 24 readability measures → dropout → 128 ReLU → 4",
        "training": "class-weighted cross-entropy, backpropagation through all transformer layers, AdamW + linear "
                    "warm-up/decay, gradient clipping 1.0, early stopping on validation loss",
        "split": {"by": "topic", "train": len(tr), "validation": len(va), "test": len(te)},
        "epochs_run": len(history), "best_epoch": best_epoch, "history": history,
        "selection": {"chosen_by": "lowest validation log-loss", "candidates": selection},
        "test": {"accuracy": selection[shipped]["test_accuracy"], "macro_f1": selection[shipped]["test_macro_f1"],
                 "per_class": classification_report(y["te"], test_pred, target_names=list(LEVELS), output_dict=True,
                                                    zero_division=0),
                 "confusion_matrix": confusion_matrix(y["te"], test_pred).tolist()},
        "outside_check_onestop_english": onestop, "seconds": round(time.time() - started),
    }
    REPORT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({k: report[k] for k in ("shipped", "selection", "outside_check_onestop_english", "epochs_run",
                                             "best_epoch")}, indent=1))

    OUT.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), OUT / "model.pt")
    tok.save_pretrained(OUT / "tokenizer")
    encoder.config.save_pretrained(OUT / "encoder_config")
    np.savez(OUT / "readability_scaler.npz", mean=mean.astype(np.float32), scale=scale.astype(np.float32))
    (OUT / "meta.json").write_text(json.dumps({
        "labels": list(LEVELS), "version": report["version"], "shipped": shipped, "max_len": HP["max_len"],
        "head": HP["head"], "dropout": HP["dropout"], "dense": int(len(mean)),
        "test_macro_f1": report["test"]["macro_f1"]}, indent=2), encoding="utf-8")
    print("saved", OUT)


if __name__ == "__main__":
    main()
