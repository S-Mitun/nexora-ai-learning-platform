"""Level classifier v3 (U4): the same task and the same topic split as v2, tuned properly on a graphics card.

What is new against train_transformer.py (v2):
* The encoder is multilingual-e5-small (Nexora's search model, also Tamil and Telugu, so the same model can read those
  files). MiniLM-L6, the encoder of v2, is tried too when it is already on this computer: nothing is downloaded.
* The loss knows that the levels are ordered: calling an Easy text Moderate costs less than calling it Advanced
  (the target is spread a little to the neighbouring levels; how much is tuned).
* Optuna searches learning rates, dropout, head size, warm-up, weight decay and the spread on the validation split.
* The best setting is trained with three seeds; validation decides between one seed, their average, and the mix of
  either with v1 or with today's champion (v2+v1). The frozen test split is scored once, for the model that
  validation chose.
* Every run has 5 or more epochs, keeps the epoch with the lowest validation loss, and logs both losses.

A new champion must beat v2+v1 (test macro-F1 0.815) on the same 351 test passages.

Outputs: weights -> <NEXORA_DATA_DIR>/models/level_classifier_v3 (outside git), report_v3.json next to this file.
Run (GPU): PYTHONUTF8=1 python ml/level_classifier/train_v3.py [--trials 16]
"""

from __future__ import annotations

import argparse
import json
import os
import random
import sys
import time
from pathlib import Path

os.environ["USE_HUB_KERNELS"] = "NO"  # never fetch compiled code from the internet

import numpy as np
import optuna
import torch
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score, log_loss
from transformers import AutoModel, AutoTokenizer, get_linear_schedule_with_warmup

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).parent))
from train import DATA, SEED, split_by_topic  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.ml.level import LEVELS, LevelHead, TransformerLevelModel, load, readability  # noqa: E402

OUT = settings.data_dir / "models/level_classifier_v3"
V1 = settings.data_dir / "models/level_classifier"
V2 = settings.data_dir / "models/level_classifier_v2"
REPORT = Path(__file__).with_name("report_v3.json")
CHAMPION_F1 = 0.815
BASES = {"minilm": "sentence-transformers/all-MiniLM-L6-v2", "e5": "intfloat/multilingual-e5-small"}
MAX_LEN = 256
BATCH = 16
EPOCHS = 8
MIN_EPOCHS = 5
PATIENCE = 2


def on_disk(name: str) -> bool:
    from huggingface_hub import try_to_load_from_cache

    return isinstance(try_to_load_from_cache(name, "config.json"), str)


class Data:
    def __init__(self) -> None:
        rows = [json.loads(x) for x in (DATA / "corpus.jsonl").read_text(encoding="utf-8").splitlines() if x]
        parts = dict(zip(("tr", "va", "te"), split_by_topic(rows), strict=True))
        self.texts = {k: [r["text"] for r in v] for k, v in parts.items()}
        self.y = {k: np.array([LEVELS.index(r["label"]) for r in v]) for k, v in parts.items()}
        raw = {k: np.vstack([readability(t) for t in v]) for k, v in self.texts.items()}
        self.mean, self.scale = raw["tr"].mean(0), raw["tr"].std(0) + 1e-6
        self.dense = {k: ((v - self.mean) / self.scale).astype(np.float32) for k, v in raw.items()}
        self.tokens: dict[tuple[str, str], list] = {}

    def ids(self, base: str, split: str, tok) -> list:
        key = (base, split)
        if key not in self.tokens:
            self.tokens[key] = tok(self.texts[split], truncation=True, max_length=MAX_LEN)["input_ids"]
        return self.tokens[key]


def soft_targets(y: torch.Tensor, spread: float) -> torch.Tensor:
    """1 - spread on the true level, the rest on its neighbours."""
    n = len(LEVELS)
    out = torch.zeros(len(y), n)
    for i, level in enumerate(y.tolist()):
        near = [x for x in (level - 1, level + 1) if 0 <= x < n]
        out[i, level] = 1 - spread
        for x in near:
            out[i, x] = spread / len(near)
    return out


def train_one(d: Data, hp: dict, seed: int, *, trial: optuna.Trial | None = None) -> dict:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    name = BASES[hp["base"]]
    tok = AutoTokenizer.from_pretrained(name)
    encoder = AutoModel.from_pretrained(name, dtype=torch.float32)
    model = LevelHead(encoder, d.dense["tr"].shape[1], hp["head"], hp["dropout"], len(LEVELS)).to("cuda")
    ids = {s: d.ids(hp["base"], s, tok) for s in ("tr", "va", "te")}
    counts = np.bincount(d.y["tr"], minlength=len(LEVELS))
    weight = torch.tensor(len(d.y["tr"]) / (len(LEVELS) * counts), dtype=torch.float32, device="cuda")

    def batch(split: str, rows: np.ndarray):
        enc = tok.pad({"input_ids": [ids[split][i] for i in rows]}, return_tensors="pt").to("cuda")
        return enc["input_ids"], enc["attention_mask"], torch.tensor(d.dense[split][rows], device="cuda")

    def predict(split: str) -> np.ndarray:
        model.eval()
        out = []
        with torch.inference_mode(), torch.autocast("cuda", dtype=torch.bfloat16):
            for s in range(0, len(ids[split]), 64):
                rows = np.arange(s, min(s + 64, len(ids[split])))
                out.append(torch.softmax(model(*batch(split, rows)).float(), -1).cpu().numpy())
        return np.vstack(out)

    opt = torch.optim.AdamW([{"params": model.encoder.parameters(), "lr": hp["lr_encoder"]},
                             {"params": model.head.parameters(), "lr": hp["lr_head"]}], weight_decay=hp["decay"])
    steps = EPOCHS * ((len(ids["tr"]) + BATCH - 1) // BATCH)
    sched = get_linear_schedule_with_warmup(opt, int(steps * hp["warmup"]), steps)
    history, best, state, waited = [], float("inf"), None, 0
    for epoch in range(1, EPOCHS + 1):
        model.train()
        order = np.random.permutation(len(ids["tr"]))
        total = 0.0
        for s in range(0, len(order), BATCH):
            rows = order[s: s + BATCH]
            y = torch.tensor(d.y["tr"][rows])
            with torch.autocast("cuda", dtype=torch.bfloat16):
                logits = model(*batch("tr", rows))
            logp = torch.log_softmax(logits.float(), -1)
            each = -(soft_targets(y, hp["spread"]).to("cuda") * logp).sum(-1)
            w = weight[y.to("cuda")]
            loss = (each * w).sum() / w.sum()
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            total += float(loss) * len(rows)
        pv = predict("va")
        val = float(log_loss(d.y["va"], pv, labels=list(range(len(LEVELS)))))
        history.append({"epoch": epoch, "train_loss": round(total / len(order), 4), "val_loss": round(val, 4),
                        "val_macro_f1": round(f1_score(d.y["va"], pv.argmax(1), average="macro"), 4)})
        if trial is not None:
            trial.report(val, epoch)
            if epoch >= MIN_EPOCHS and trial.should_prune():
                break
        if val < best - 1e-4:
            best, waited = val, 0
            state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        else:
            waited += 1
            if epoch >= MIN_EPOCHS and waited >= PATIENCE:
                break
    model.load_state_dict(state)
    return {"val_loss": best, "history": history, "va": predict("va"), "model": model, "tok": tok,
            "encoder": encoder, "predict": predict}


def main(trials: int) -> None:
    started = time.time()
    d = Data()
    bases = [b for b, name in BASES.items() if on_disk(name)]
    print({k: len(v) for k, v in d.texts.items()}, "encoders on disk:", bases, flush=True)

    def objective(trial: optuna.Trial) -> float:
        hp = {"base": trial.suggest_categorical("base", bases),
              "lr_encoder": trial.suggest_float("lr_encoder", 1e-5, 1e-4, log=True),
              "lr_head": trial.suggest_float("lr_head", 3e-4, 3e-3, log=True),
              "dropout": trial.suggest_float("dropout", 0.1, 0.4),
              "head": trial.suggest_categorical("head", [128, 256]),
              "warmup": trial.suggest_float("warmup", 0.05, 0.2), "decay": trial.suggest_float("decay", 0.0, 0.1),
              "spread": trial.suggest_float("spread", 0.0, 0.2)}
        r = train_one(d, hp, SEED, trial=trial)
        f1 = max(h["val_macro_f1"] for h in r["history"])
        print(f"trial {trial.number}: val loss {r['val_loss']:.4f}, macro-F1 {f1}, {len(r['history'])} epochs, "
              f"{ {k: round(v, 5) if isinstance(v, float) else v for k, v in hp.items()} }", flush=True)
        return r["val_loss"]

    study = optuna.create_study(direction="minimize", sampler=optuna.samplers.TPESampler(seed=SEED),
                                pruner=optuna.pruners.MedianPruner(n_startup_trials=5))
    study.enqueue_trial({"base": bases[0], "lr_encoder": 2e-5, "lr_head": 1e-3, "dropout": 0.2, "head": 128,
                         "warmup": 0.1, "decay": 0.01, "spread": 0.0})  # v2's settings
    # the best settings of a first search that was cut off after 4 trials (validation loss 0.2960): a starting point
    study.enqueue_trial({"base": bases[0], "lr_encoder": 4e-5, "lr_head": 1.53e-3, "dropout": 0.106, "head": 128,
                         "warmup": 0.082, "decay": 0.018, "spread": 0.037})
    study.optimize(objective, n_trials=trials)
    hp = study.best_params
    print("best settings", hp, round(study.best_value, 4), flush=True)

    runs = [train_one(d, hp, s) for s in (SEED, SEED + 1, SEED + 2)]
    v1 = load(V1)
    others = {"v1": v1, "champion": TransformerLevelModel(V2, v1)}
    val = {f"seed {i}": r["va"] for i, r in enumerate(runs)}
    val["average"] = np.mean([r["va"] for r in runs], axis=0)
    own = list(val)
    for name, model in others.items():
        p_other = model.probabilities(d.texts["va"])
        for k in own:
            val[f"{k} + {name}"] = (val[k] + p_other) / 2
    labels = list(range(len(LEVELS)))
    table = {k: {"val_log_loss": round(float(log_loss(d.y["va"], p, labels=labels)), 4),
                 "val_macro_f1": round(f1_score(d.y["va"], p.argmax(1), average="macro"), 4)} for k, p in val.items()}
    chosen = min(table, key=lambda k: table[k]["val_log_loss"])
    print(json.dumps(table, indent=1), "chosen:", chosen, flush=True)

    base, _, partner = chosen.partition(" + ")
    used = [0, 1, 2] if base == "average" else [int(base.split()[1])]
    p = np.mean([runs[i]["predict"]("te") for i in used], axis=0)
    if partner:
        p = (p + others[partner].probabilities(d.texts["te"])) / 2
    y = d.y["te"]
    test = {"accuracy": round(accuracy_score(y, p.argmax(1)), 4),
            "macro_f1": round(f1_score(y, p.argmax(1), average="macro"), 4),
            "log_loss": round(float(log_loss(y, p, labels=labels)), 4),
            "per_class": {k: round(v["f1-score"], 4) for k, v in classification_report(
                y, p.argmax(1), target_names=list(LEVELS), output_dict=True, zero_division=0).items() if k in LEVELS},
            "confusion_matrix": confusion_matrix(y, p.argmax(1)).tolist()}
    rng = np.random.default_rng(SEED)
    boot = []
    for _ in range(2000):
        i = rng.integers(0, len(y), len(y))
        boot.append(f1_score(y[i], p[i].argmax(1), average="macro", labels=labels, zero_division=0))
    test["macro_f1_95"] = [round(float(q), 4) for q in np.quantile(boot, [0.025, 0.975])]
    wins = test["macro_f1"] > CHAMPION_F1
    print("frozen test:", json.dumps(test), "beats the champion:", wins, flush=True)

    report = {"model": "level_classifier_v3", "version": time.strftime("%Y%m%d"), "stage": "U4",
              "data": {k: len(v) for k, v in d.texts.items()}, "split": "by topic, seed 42 (same as v1 and v2)",
              "search": {"trials": trials, "best_settings": hp, "best_val_loss": round(study.best_value, 4),
                         "all": [{"value": round(t.value, 4) if t.value is not None else None, "state": t.state.name,
                                  **t.params} for t in study.trials]},
              "base_model": BASES[hp["base"]], "runs": [r["history"] for r in runs], "selection": table,
              "chosen": chosen, "seeds_used": used, "test": test,
              "champion": {"name": "v2+v1", "test_macro_f1": CHAMPION_F1}, "beats_champion": bool(wins),
              "seconds": round(time.time() - started), "device": torch.cuda.get_device_name(0)}
    REPORT.write_bytes((json.dumps(report, indent=1) + "\n").encode())
    OUT.mkdir(parents=True, exist_ok=True)
    for n, i in enumerate(used):
        torch.save({k: v.cpu() for k, v in runs[i]["model"].state_dict().items()}, OUT / f"model_{n}.pt")
    runs[used[0]]["tok"].save_pretrained(OUT / "tokenizer")
    runs[used[0]]["encoder"].config.save_pretrained(OUT / "encoder_config")
    np.savez(OUT / "readability_scaler.npz", mean=d.mean.astype(np.float32), scale=d.scale.astype(np.float32))
    (OUT / "meta.json").write_text(json.dumps({
        "labels": list(LEVELS), "version": report["version"], "members": len(used),
        "mixed_with": partner or None, "max_len": MAX_LEN, "head": hp["head"], "dropout": hp["dropout"],
        "dense": int(len(d.mean)), "test_macro_f1": test["macro_f1"], "champion": bool(wins)}, indent=2),
        encoding="utf-8")
    print("saved", OUT, f"{time.time() - started:.0f} s")


if __name__ == "__main__":
    optuna.logging.set_verbosity(optuna.logging.WARNING)
    ap = argparse.ArgumentParser()
    ap.add_argument("--trials", type=int, default=16)
    main(ap.parse_args().trials)
