"""Train Nexora's practice ability model (15R): 2PL item response theory by gradient descent.

P(correct) = sigmoid(a_i * (theta_s - b_i)) — theta_s = student ability, b_i = question difficulty, a_i = how well the
question separates stronger from weaker students.

Data: ASSISTments 2009-10 skill-builder (corrected), real students answering real maths questions
(ml/data/assistments, git-ignored). Only original problems (not scaffolding hints), only each student's first try at
a question (order_id order). Questions with < 10 answers and students with < 10 answers are dropped.

Part A — does the model predict answers it has not seen? Responses are split 80/10/10 at random (seed 42).
  Models: global mean, per-question mean (Laplace smoothed), 1PL (Rasch, a = 1) and 2PL. MAP fitting with Adam,
  mini-batches of 4096, ≥ 5 and ≤ 80 epochs, validation log-loss each epoch, early stopping after 4 epochs without
  improvement (best epoch restored). Priors: theta ~ N(0, 1), b ~ N(0, 2²), log a ~ N(0, 0.5²).
  Test metrics: AUC, log-loss, Brier, expected calibration error (10 bins).

Part B — the serving path for a NEW student. Students are split 85/15; the model chosen on validation in A is
refitted on the 85 % (same epochs as its best). For each held-out student, in time order: their first k answers
(k = 5, 10, 20) give theta through the exact function Nexora runs (`backend/app/practice/irt.py: ability`), which
then predicts all their later answers.
Compared with theta = 0 (no personalisation) and the per-question mean.

Exports (what Nexora uses at run time, `backend/app/practice/irt_params.json`, committed — five numbers, no weights):
  level_difficulty = the difficulty at the 12.5/37.5/62.5/87.5 % points of the trained question difficulties
  (the middle of each quarter: Easy, Moderate, Difficult, Advanced), discrimination = median a.
Item parameters → <NEXORA_DATA_DIR>/models/irt (outside git). Report → ml/irt/report.json (committed).

Run: python -I -X utf8 ml/irt/train.py
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.core.config import settings  # noqa: E402
from app.practice import irt as serving  # noqa: E402

DATA = ROOT / "ml/data/assistments/skill_builder_data_corrected.csv"
OUT = settings.data_dir / "models/irt"
REPORT = Path(__file__).with_name("report.json")
PARAMS = ROOT / "backend/app/practice/irt_params.json"
SEED = 42
MIN_PER_ITEM = 10
MIN_PER_USER = 10
BATCH = 4096
MAX_EPOCHS = 80
MIN_EPOCHS = 5
PATIENCE = 4
LR = 0.01
PRIOR_SD = {"theta": 1.0, "b": 2.0, "log_a": 0.5}
FIRST_K = (5, 10, 20)
QUANTILES = ("0.05", "0.25", "0.5", "0.75", "0.95")


def load() -> pd.DataFrame:
    df = pd.read_csv(DATA, encoding="latin-1", low_memory=False,
                     usecols=["order_id", "user_id", "problem_id", "correct", "original"])
    df = df[df["original"] == 1].sort_values("order_id")
    df = df.drop_duplicates(["user_id", "problem_id"], keep="first")
    df = df[df["correct"].isin([0, 1])]
    for _ in range(3):  # filter until stable enough (both filters affect each other)
        df = df[df.groupby("problem_id")["problem_id"].transform("size") >= MIN_PER_ITEM]
        df = df[df.groupby("user_id")["user_id"].transform("size") >= MIN_PER_USER]
    return df.reset_index(drop=True)


def ece(y: np.ndarray, p: np.ndarray, bins: int = 10) -> float:
    edges = np.linspace(0, 1, bins + 1)
    idx = np.clip(np.digitize(p, edges[1:-1]), 0, bins - 1)
    total = 0.0
    for b in range(bins):
        m = idx == b
        if m.any():
            total += m.mean() * abs(y[m].mean() - p[m].mean())
    return float(total)


def metrics(y: np.ndarray, p: np.ndarray) -> dict[str, float]:
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return {"auc": round(float(roc_auc_score(y, p)), 4), "log_loss": round(float(log_loss(y, p)), 4),
            "brier": round(float(brier_score_loss(y, p)), 4), "ece": round(ece(y, p), 4)}


class IRT(torch.nn.Module):
    def __init__(self, n_users: int, n_items: int, two_pl: bool):
        super().__init__()
        self.theta = torch.nn.Parameter(torch.zeros(n_users))
        self.b = torch.nn.Parameter(torch.zeros(n_items))
        self.log_a = torch.nn.Parameter(torch.zeros(n_items), requires_grad=two_pl)
        self.two_pl = two_pl

    def forward(self, u: torch.Tensor, i: torch.Tensor) -> torch.Tensor:
        a = torch.exp(self.log_a[i]) if self.two_pl else torch.ones_like(self.b[i])
        return a * (self.theta[u] - self.b[i])

    def penalty(self) -> torch.Tensor:
        out = (self.theta ** 2).sum() / (2 * PRIOR_SD["theta"] ** 2) + (self.b ** 2).sum() / (2 * PRIOR_SD["b"] ** 2)
        if self.two_pl:
            out = out + (self.log_a ** 2).sum() / (2 * PRIOR_SD["log_a"] ** 2)
        return out


def fit(train: pd.DataFrame, val: pd.DataFrame | None, n_users: int, n_items: int, *, two_pl: bool,
        epochs: int | None = None) -> tuple[IRT, list[dict[str, float]], int]:
    """MAP by Adam over mini-batches; early stopping on validation log-loss (or a fixed number of epochs)."""
    torch.manual_seed(SEED)
    model = IRT(n_users, n_items, two_pl)
    opt = torch.optim.Adam([p for p in model.parameters() if p.requires_grad], lr=LR)
    u = torch.tensor(train["u"].to_numpy())
    i = torch.tensor(train["i"].to_numpy())
    y = torch.tensor(train["correct"].to_numpy(), dtype=torch.float32)
    n = len(y)
    bce = torch.nn.BCEWithLogitsLoss(reduction="sum")
    curve: list[dict[str, float]] = []
    best, best_state, best_epoch, waited = float("inf"), None, 0, 0
    gen = torch.Generator().manual_seed(SEED)
    for epoch in range(1, (epochs or MAX_EPOCHS) + 1):
        model.train()
        order = torch.randperm(n, generator=gen)
        total = 0.0
        for start in range(0, n, BATCH):
            idx = order[start:start + BATCH]
            opt.zero_grad()
            # the prior is spread over the batches of one epoch, so one epoch = one MAP objective
            loss = bce(model(u[idx], i[idx]), y[idx]) + model.penalty() * len(idx) / n
            loss.backward()
            opt.step()
            total += loss.item()
        row = {"epoch": epoch, "train_objective_per_answer": round(total / n, 5)}
        if val is not None:
            pv = predict(model, val)
            row["val_log_loss"] = round(float(log_loss(val["correct"], np.clip(pv, 1e-6, 1 - 1e-6))), 5)
            if row["val_log_loss"] < best - 1e-5:
                best, best_epoch, waited = row["val_log_loss"], epoch, 0
                best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
            else:
                waited += 1
        curve.append(row)
        if val is not None and epoch >= MIN_EPOCHS and waited >= PATIENCE:
            break
    if best_state is not None:
        model.load_state_dict(best_state)
    return model, curve, best_epoch or len(curve)


def predict(model: IRT, df: pd.DataFrame) -> np.ndarray:
    with torch.no_grad():
        z = model(torch.tensor(df["u"].to_numpy()), torch.tensor(df["i"].to_numpy()))
    return torch.sigmoid(z).numpy()


def item_mean(train: pd.DataFrame, n_items: int) -> np.ndarray:
    right = np.bincount(train["i"], weights=train["correct"], minlength=n_items)
    seen = np.bincount(train["i"], minlength=n_items)
    return (right + 1) / (seen + 2)


def main() -> None:
    t0 = time.time()
    rng = np.random.default_rng(SEED)
    df = load()
    users = {u: k for k, u in enumerate(df["user_id"].unique())}
    items = {p: k for k, p in enumerate(df["problem_id"].unique())}
    df["u"] = df["user_id"].map(users).astype(np.int64)
    df["i"] = df["problem_id"].map(items).astype(np.int64)
    n_users, n_items = len(users), len(items)
    print(f"{len(df)} answers, {n_users} students, {n_items} questions, {df['correct'].mean():.3f} right")

    # ---------------------------------------------------------------- Part A: unseen answers of known students
    split = rng.permutation(len(df))
    a, b = int(0.8 * len(df)), int(0.9 * len(df))
    train, val, test = df.iloc[split[:a]], df.iloc[split[a:b]], df.iloc[split[b:]]
    y = test["correct"].to_numpy()
    results = {"global_mean": metrics(y, np.full(len(test), train["correct"].mean())),
               "question_mean": metrics(y, item_mean(train, n_items)[test["i"]])}
    curves, best_epochs, models = {}, {}, {}
    for name, two_pl in (("irt_1pl", False), ("irt_2pl", True)):
        model, curve, best_epoch = fit(train, val, n_users, n_items, two_pl=two_pl)
        results[name] = metrics(y, predict(model, test))
        curves[name], best_epochs[name], models[name] = curve, best_epoch, model
        print(name, "best epoch", best_epoch, results[name])
    print("baselines", results["global_mean"], results["question_mean"])

    # the exported model is chosen on VALIDATION (never on test); it must beat both non-IRT baselines on test
    chosen = min(("irt_1pl", "irt_2pl"), key=lambda m: min(r["val_log_loss"] for r in curves[m]))
    print("chosen on validation:", chosen)
    two = models["irt_2pl"]
    b_items = two.b.detach().numpy()
    a_items = np.exp(two.log_a.detach().numpy())
    seen_items = np.bincount(train["i"], minlength=n_items) > 0
    b_seen, a_seen = b_items[seen_items], a_items[seen_items]
    level_b = {lv: round(float(np.quantile(b_seen, q)), 3)
               for lv, q in zip(serving.LEVELS, (0.125, 0.375, 0.625, 0.875), strict=True)}
    disc = round(float(np.median(a_seen)), 3)

    # ---------------------------------------------------------------- Part B: new students, serving code
    user_ids = rng.permutation(n_users)
    held = set(user_ids[: int(0.15 * n_users)].tolist())
    fit_df = df[~df["u"].isin(held)]
    new_df = df[df["u"].isin(held)].sort_values("order_id")
    model_b, _, _ = fit(fit_df, None, n_users, n_items, two_pl=chosen == "irt_2pl", epochs=best_epochs[chosen])
    bb = model_b.b.detach().numpy()
    ab = np.exp(model_b.log_a.detach().numpy())  # all 1 for the 1PL
    seen_b = np.bincount(fit_df["i"], minlength=n_items) > 0
    qmean_b = item_mean(fit_df, n_items)
    cold: dict[str, dict] = {}
    for k in FIRST_K:
        ys, p_personal, p_zero, p_mean, students = [], [], [], [], 0
        for _, rows in new_df.groupby("u"):
            rows = rows[seen_b[rows["i"].to_numpy()]]
            if len(rows) <= k:
                continue
            first, later = rows.iloc[:k], rows.iloc[k:]
            theta = serving.ability([(float(c), float(bb[i]), float(ab[i]))
                                     for c, i in zip(first["correct"], first["i"], strict=True)])
            li = later["i"].to_numpy()
            ys.append(later["correct"].to_numpy())
            p_personal.append(1 / (1 + np.exp(-ab[li] * (theta - bb[li]))))
            p_zero.append(1 / (1 + np.exp(-ab[li] * (0 - bb[li]))))
            p_mean.append(qmean_b[li])
            students += 1
        yy = np.concatenate(ys)
        cold[f"first_{k}"] = {"students": students, "later_answers": int(len(yy)),
                              "serving_ability": metrics(yy, np.concatenate(p_personal)),
                              "no_personalisation_theta_0": metrics(yy, np.concatenate(p_zero)),
                              "question_mean": metrics(yy, np.concatenate(p_mean))}
        print("new students, first", k, cold[f"first_{k}"]["serving_ability"], "vs theta=0",
              cold[f"first_{k}"]["no_personalisation_theta_0"])

    # suggested level check on held-out students: how often were they right at the level suggested to them?
    beats = all(results[chosen][k] < min(results["global_mean"][k], results["question_mean"][k])
                for k in ("log_loss", "brier")) and results[chosen]["auc"] > results["question_mean"]["auc"]
    OUT.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(OUT / "items_2pl.npz", problem_id=np.array(list(items)), b=b_items, a=a_items)
    if chosen == "irt_1pl":  # Rasch: one discrimination for every question
        one = models["irt_1pl"].b.detach().numpy()[seen_items]
        level_b = {lv: round(float(np.quantile(one, q)), 3)
                   for lv, q in zip(serving.LEVELS, (0.125, 0.375, 0.625, 0.875), strict=True)}
        disc = 1.0
    params = {"level_difficulty": level_b, "discrimination": disc, "model": chosen,
              "source": "ml/irt/train.py — IRT fitted by gradient descent on ASSISTments 2009-10 "
                        "(real student answers); level = middle of each quarter of the trained question "
                        "difficulties, discrimination = 1 for the 1PL (Rasch) or the median a for a 2PL",
              "trained": time.strftime("%Y-%m-%d")}
    report = {
        "model": "2PL item response theory (MAP, Adam, mini-batch)", "version": 1, "seed": SEED,
        "data": {"dataset": "ASSISTments 2009-10 skill builder (corrected)", "answers": int(len(df)),
                 "students": n_users, "questions": n_items, "share_right": round(float(df["correct"].mean()), 4),
                 "filters": f"original problems, first try, ≥{MIN_PER_ITEM} answers per question, "
                            f"≥{MIN_PER_USER} per student",
                 "split_a": "answers 80/10/10 at random",
                 "split_b": "students 85/15 (held-out students never seen in fitting)"},
        "hyperparameters": {"batch": BATCH, "lr": LR, "max_epochs": MAX_EPOCHS, "min_epochs": MIN_EPOCHS,
                            "patience": PATIENCE, "prior_sd": PRIOR_SD},
        "best_epoch": best_epochs, "chosen_on_validation": chosen, "learning_curve": curves,
        "test_unseen_answers": results,
        "beats_baselines": bool(beats),
        "new_students_serving_path": cold,
        "exported_params": params,
        "difficulty_spread_2pl": {q: round(float(np.quantile(b_seen, float(q))), 3) for q in QUANTILES},
        "discrimination_spread_2pl": {q: round(float(np.quantile(a_seen, float(q))), 3) for q in QUANTILES},
        "limitations": ["ASSISTments is school maths; difficulty spreads in other subjects may differ — Nexora's own "
                        "attempts will be used to refit once there are enough.",
                        "The exported numbers are priors for new questions; a question's own difficulty is not yet "
                        "re-estimated from Nexora answers (planned once there are enough answers per question)."],
        "seconds": round(time.time() - t0, 1),
    }
    REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    if beats:
        PARAMS.write_text(json.dumps(params, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
        print("wrote", PARAMS)
    else:
        print("2PL did not beat the baselines — irt_params.json NOT written")
    print("report", REPORT, f"{report['seconds']} s")


if __name__ == "__main__":
    main()
