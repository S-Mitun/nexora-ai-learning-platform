"""Compare three ways to trace what a student knows (21R): BKT, gradient boosting and a small LSTM.

Question: given a student's earlier answers on a topic, will the next answer on it be right?

Data: ASSISTments 2009-10 skill builder, corrected file, real students answering real maths questions
(ml/data/assistments/skill_builder_data_corrected.csv, outside git, NOT downloaded by this script: ask the owner).
Only original problems (no scaffolding), each student's first try at a problem, one skill per answer (a problem with
several skills appears once per skill in the file: the first one is kept, otherwise its answer would leak into itself).

What is compared, on exactly the same answers:
  base_rate      the share right in training
  bkt_published  app/mastery/bkt.py with published parameters: what the app uses today
  bkt_fitted     the same model, four parameters fitted on the training students (coordinate search)
  xgboost        boosted trees on app/mastery/features.py (row)
  lstm           an LSTM over the earlier answers (features.steps) plus the next question

No peeking:
  * Students are split 70/15/15 (seed 42). A student is in one part only.
  * A problem's difficulty comes from training students only, and is rounded to the middle of its level, because in
    the app a question has just a level.
  * Everything is tuned and chosen on validation log-loss. The test students are scored once, at the end.
  * Trees and LSTM train for 5 or more rounds or epochs with the validation loss written down for each.
  * Their chances are calibrated on validation (isotonic) before the test.

Ships (app/mastery/model.py reads it): the better of xgboost and lstm, only if it beats BOTH BKT versions on the test
students in log-loss and AUC. Otherwise BKT stays, with fitted parameters only if those beat the published ones.

Run: python -I -X utf8 ml/mastery/train.py        (writes ml/mastery/report.json)
"""

from __future__ import annotations

import hashlib
import json
import math
import sys
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.mastery import bkt, features, model  # noqa: E402
from app.practice import irt  # noqa: E402

DATA = ROOT / "ml/data/assistments/skill_builder_data_corrected.csv"
REPORT = Path(__file__).with_name("report.json")
COLUMNS = ["order_id", "user_id", "problem_id", "correct", "original", "skill_id", "answer_type"]
SEED = 42
SPLIT = (0.70, 0.15, 0.15)
MIN_PER_STUDENT = 10
BLIND = {"choose_1": 0.25}  # the file does not say how many options there were: four is assumed
BKT_ROUNDS = 6
XGB_GRID = [{"max_depth": d, "eta": e, "min_child_weight": 20, "subsample": 0.8, "colsample_bytree": 0.8}
            for d in (3, 5) for e in (0.05, 0.1)]
XGB_ROUNDS, XGB_PATIENCE = 600, 30
HIDDEN, BATCH, LR = 32, 256, 2e-3
MIN_EPOCHS, MAX_EPOCHS, PATIENCE = 5, 25, 3


# ----------------------------------------------------------------- data
def clean(df: pd.DataFrame) -> pd.DataFrame:
    """Rows that are one real first answer to one question on one skill, in the order they were given."""
    df = df[(df["original"] == 1) & df["correct"].isin([0, 1]) & df["skill_id"].notna()]
    df = df.sort_values("order_id", kind="stable").drop_duplicates("order_id", keep="first")
    df = df.drop_duplicates(["user_id", "problem_id"], keep="first")
    df = df[df.groupby("user_id")["user_id"].transform("size") >= MIN_PER_STUDENT]
    return df.reset_index(drop=True)


def split_students(users: np.ndarray, seed: int = SEED) -> dict[str, set[Any]]:
    """train / val / test, by student."""
    order = np.random.default_rng(seed).permutation(np.unique(users))
    a = int(round(SPLIT[0] * len(order)))
    b = a + int(round(SPLIT[1] * len(order)))
    return {"train": set(order[:a].tolist()), "val": set(order[a:b].tolist()), "test": set(order[b:].tolist())}


def difficulties(train: pd.DataFrame) -> tuple[dict[Any, float], float]:
    """Problem to the middle difficulty of its level, from training answers only (smoothed). Unknown problems get the
    second value: the level of an average problem."""
    levels = sorted(float(b) for b in irt.params()["level_difficulty"].values())
    grouped = train.groupby("problem_id")["correct"].agg(["sum", "count"])
    share = (grouped["sum"] + 1) / (grouped["count"] + 2)
    raw = -np.log(share / (1 - share))

    def nearest(b: float) -> float:
        return min(levels, key=lambda lv: abs(lv - b))

    return {k: nearest(float(b)) for k, b in raw.items()}, nearest(float(raw.median()) if len(raw) else 0.0)


@dataclass(frozen=True)
class Row:
    """Predict answer number `at` of one student on one skill from the answers before it."""

    answers: tuple[bkt.Answer, ...]  # the whole sequence: only answers[:at] may be looked at
    at: int
    overall: tuple[int, float]  # all earlier answers of the student, any skill: how many, share right

    @property
    def history(self) -> tuple[bkt.Answer, ...]:
        return self.answers[: self.at]

    @property
    def target(self) -> bkt.Answer:
        return replace(self.answers[self.at], score=0.0)  # the outcome is never passed on

    @property
    def right(self) -> float:
        return self.answers[self.at].score


def rows_of(df: pd.DataFrame, difficulty: dict[Any, float], unknown: float) -> list[Row]:
    """Every answer that has at least one earlier answer of the same student on the same skill."""
    out: list[Row] = []
    for _, mine in df.groupby("user_id", sort=False):
        per_skill: dict[Any, list[bkt.Answer]] = {}
        places: list[tuple[Any, int, tuple[int, float]]] = []
        done, good = 0, 0.0
        for problem, correct, skill, kind in zip(mine["problem_id"], mine["correct"], mine["skill_id"],
                                                 mine["answer_type"], strict=True):
            seen = per_skill.setdefault(skill, [])
            if seen:
                places.append((skill, len(seen), (done, good / done)))
            seen.append(bkt.Answer(float(correct), difficulty.get(problem, unknown), BLIND.get(str(kind), 0.0)))
            done, good = done + 1, good + float(correct)
        whole = {k: tuple(v) for k, v in per_skill.items()}
        out += [Row(whole[skill], at, overall) for skill, at, overall in places]
    return out


def outcomes(rows: list[Row]) -> np.ndarray:
    return np.array([r.right for r in rows], dtype=np.float32)


# ----------------------------------------------------------------- scores
def ece(y: np.ndarray, p: np.ndarray, bins: int = 10) -> tuple[float, list[dict[str, float]]]:
    """Expected calibration error and its table: when the model says 70 %, how many were right?"""
    idx = np.clip((p * bins).astype(int), 0, bins - 1)
    total, table = 0.0, []
    for b in range(bins):
        m = idx == b
        if m.any():
            total += m.mean() * abs(y[m].mean() - p[m].mean())
            table.append({"said": round(float(p[m].mean()), 3), "right": round(float(y[m].mean()), 3),
                          "answers": int(m.sum())})
    return float(total), table


def log_loss(y: np.ndarray, p: np.ndarray) -> float:
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return float(-(y * np.log(p) + (1 - y) * np.log(1 - p)).mean())


def metrics(y: np.ndarray, p: np.ndarray) -> dict[str, Any]:
    from sklearn.metrics import roc_auc_score

    error, table = ece(y, p)
    return {"auc": round(float(roc_auc_score(y, p)), 4), "log_loss": round(log_loss(y, p), 4),
            "brier": round(float(((p - y) ** 2).mean()), 4), "ece": round(error, 4), "calibration": table}


# ----------------------------------------------------------------- BKT
def bkt_chances(rows: list[Row], params: bkt.Params) -> np.ndarray:
    """The serving code, answer by answer. Sequences are traced once and shared by their rows."""
    traced: dict[int, list[float]] = {}
    out = np.empty(len(rows), dtype=np.float64)
    for i, r in enumerate(rows):
        key = id(r.answers)
        if key not in traced:
            traced[key] = bkt.trace(r.answers, params)
        out[i] = bkt.chance_right(traced[key][r.at - 1], r.target.difficulty, r.target.chance, params)
    return out


def fit_bkt(train: list[Row], val: list[Row], rounds: int = BKT_ROUNDS) -> tuple[bkt.Params, list[dict[str, float]]]:
    """Coordinate search: one parameter at a time, smaller steps every round, on training log-loss."""
    y, yv = outcomes(train), outcomes(val)
    best = bkt.Params(**bkt.PUBLISHED)
    loss = log_loss(y, bkt_chances(train, best))
    curve, best_val, best_round = [], math.inf, best
    for n in range(1, rounds + 1):
        step = 0.8 / n
        for name in bkt.PUBLISHED:
            now = getattr(best, name)
            for direction in (-2 * step, -step, step, 2 * step):
                value = 1 / (1 + math.exp(-(math.log(now / (1 - now)) + direction)))
                tried = replace(best, **{name: value})
                if not 0.005 < value < 0.95 or tried.slip + tried.guess >= 0.9:
                    continue
                got = log_loss(y, bkt_chances(train, tried))
                if got < loss:
                    loss, best = got, tried
        seen = log_loss(yv, bkt_chances(val, best))
        curve.append({"round": n, "train_log_loss": round(loss, 5), "val_log_loss": round(seen, 5)})
        if seen < best_val:
            best_val, best_round = seen, best
    return best_round, curve


# ----------------------------------------------------------------- boosted trees
def table(rows: list[Row]) -> np.ndarray:
    return np.array([features.row(r.history, r.target, r.overall) for r in rows], dtype=np.float32)


def fit_xgboost(train: list[Row], val: list[Row]) -> tuple[Any, list[dict[str, float]], dict[str, Any]]:
    import xgboost as xgb

    names = list(features.FEATURES)
    dtrain = xgb.DMatrix(table(train), label=outcomes(train), feature_names=names)
    dval = xgb.DMatrix(table(val), label=outcomes(val), feature_names=names)
    best: tuple[float, Any, list[float], dict[str, Any]] | None = None
    for grid in XGB_GRID:
        seen: dict[str, Any] = {}
        booster = xgb.train({"objective": "binary:logistic", "eval_metric": "logloss", "seed": SEED, **grid}, dtrain,
                            XGB_ROUNDS, evals=[(dtrain, "train"), (dval, "val")], early_stopping_rounds=XGB_PATIENCE,
                            evals_result=seen, verbose_eval=False)
        losses = seen["val"]["logloss"]
        if best is None or booster.best_score < best[0]:
            best = (booster.best_score, booster[: booster.best_iteration + 1], [seen["train"]["logloss"], losses],
                    {**grid, "rounds": booster.best_iteration + 1})
    assert best is not None
    curve = [{"round": i + 1, "train_log_loss": round(a, 5), "val_log_loss": round(b, 5)}
             for i, (a, b) in enumerate(zip(*best[2], strict=True)) if i < 10 or i % 10 == 9]
    return best[1], curve, best[3]


def xgb_chances(booster: Any, rows: list[Row]) -> np.ndarray:
    import xgboost as xgb

    return booster.predict(xgb.DMatrix(table(rows), feature_names=list(features.FEATURES))).astype(np.float64)


# ----------------------------------------------------------------- LSTM
def batches(rows: list[Row], size: int, order: np.ndarray | None = None) -> Iterator[tuple[Any, Any, Any, Any]]:
    """(steps padded with zeros, lengths, the next question and the overall share, outcome) as tensors. `steps` is
    worked out once per sequence: step i only depends on answers up to i."""
    import torch

    cache: dict[int, np.ndarray] = {}
    order = np.arange(len(rows)) if order is None else order
    for start in range(0, len(order), size):
        part = [rows[i] for i in order[start: start + size]]
        seqs = []
        for r in part:
            if id(r.answers) not in cache:
                cache[id(r.answers)] = np.asarray(features.steps(r.answers), dtype=np.float32)
            seqs.append(cache[id(r.answers)][: r.at][-model.MAX_STEPS:])
        lengths = np.array([len(s) for s in seqs])
        padded = np.zeros((len(part), lengths.max(), len(features.STEP)), dtype=np.float32)
        for i, s in enumerate(seqs):
            padded[i, : len(s)] = s
        extra = np.array([[r.target.difficulty, r.target.chance, math.log1p(r.overall[0]), r.overall[1]]
                          for r in part], dtype=np.float32)
        yield (torch.from_numpy(padded), torch.from_numpy(lengths), torch.from_numpy(extra),
               torch.from_numpy(outcomes(part)))


def lstm_chances(net: Any, rows: list[Row]) -> np.ndarray:
    import torch

    net.eval()
    with torch.no_grad():
        return np.concatenate([torch.sigmoid(net(s, n, e)).numpy() for s, n, e, _ in batches(rows, 1024)]).astype(
            np.float64)


def fit_lstm(train: list[Row], val: list[Row], *, epochs: int = MAX_EPOCHS) -> tuple[Any, list[dict[str, float]], int]:
    import torch

    torch.manual_seed(SEED)
    rng = np.random.default_rng(SEED)
    net = model.lstm(HIDDEN)
    opt = torch.optim.Adam(net.parameters(), lr=LR, weight_decay=1e-5)
    bce = torch.nn.BCEWithLogitsLoss()
    yv = outcomes(val)
    curve: list[dict[str, float]] = []
    best, state, best_epoch = math.inf, None, 0
    for epoch in range(1, epochs + 1):
        net.train()
        total = 0.0
        for s, n, e, y in batches(train, BATCH, rng.permutation(len(train))):
            opt.zero_grad()
            loss = bce(net(s, n, e), y)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
            opt.step()
            total += loss.item() * len(y)
        seen = log_loss(yv, lstm_chances(net, val))
        curve.append({"epoch": epoch, "train_log_loss": round(total / len(train), 5), "val_log_loss": round(seen, 5)})
        print("lstm", curve[-1], flush=True)
        if seen < best - 1e-5:
            best, best_epoch = seen, epoch
            state = {k: v.detach().clone() for k, v in net.state_dict().items()}
        elif epoch >= MIN_EPOCHS and epoch - best_epoch >= PATIENCE:
            break
    if state is not None:
        net.load_state_dict(state)
    return net, curve, best_epoch


# ----------------------------------------------------------------- calibration and choice
def calibrate(y: np.ndarray, p: np.ndarray) -> dict[str, list[float]]:
    """Isotonic regression as a list of points, so serving needs no scikit-learn object."""
    from sklearn.isotonic import IsotonicRegression

    iso = IsotonicRegression(y_min=0.01, y_max=0.99, out_of_bounds="clip").fit(p, y)
    return {"x": [round(float(v), 6) for v in iso.X_thresholds_], "y": [round(float(v), 6) for v in iso.y_thresholds_]}


def apply(cal: dict[str, list[float]], p: np.ndarray) -> np.ndarray:
    return np.interp(p, cal["x"], cal["y"])


def beats(a: dict[str, Any], b: dict[str, Any]) -> bool:
    return a["log_loss"] < b["log_loss"] and a["auc"] > b["auc"]


def choose(val_loss: dict[str, float], test: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Which model ships, and why. The candidate is picked on validation; the test only says yes or no."""
    candidate = min(("xgboost", "lstm"), key=lambda k: val_loss[k])
    if beats(test[candidate], test["bkt_published"]) and beats(test[candidate], test["bkt_fitted"]):
        return {"ships": candidate, "why": f"{candidate} beat both BKT versions on the test students"}
    if beats(test["bkt_fitted"], test["bkt_published"]):
        return {"ships": "bkt_fitted", "why": f"{candidate} did not beat BKT; the fitted parameters beat the "
                                              "published ones"}
    return {"ships": "bkt_published", "why": f"{candidate} did not beat BKT, and fitting did not help"}


def export(choice: str, params: bkt.Params, booster: Any, net: Any, cal: dict[str, Any], source: str) -> list[str]:
    if choice == "bkt_published":
        return []
    if choice == "bkt_fitted":
        data = {k: round(getattr(params, k), 4) for k in bkt.PUBLISHED}
        bkt.PARAMS_FILE.write_text(json.dumps({**data, "source": source}, indent=2) + "\n", encoding="utf-8",
                                   newline="\n")
        return [bkt.PARAMS_FILE.name]
    folder = model.directory()
    folder.mkdir(parents=True, exist_ok=True)
    if choice == "xgboost":
        booster.save_model(str(folder / "model.json"))
    else:
        import torch

        torch.save(net.state_dict(), folder / "model.pt")
    (folder / "meta.json").write_text(json.dumps({
        "kind": choice, "hidden": HIDDEN, "features": list(features.FEATURES), "steps": list(features.STEP),
        "calibration": cal[choice], "source": source}, indent=2) + "\n", encoding="utf-8", newline="\n")
    return [str(folder)]


def main() -> int:
    if not DATA.exists():
        print(f"Data file missing: {DATA}\nAsk the owner for the corrected ASSISTments 2009-10 skill builder file. "
              "Nothing was trained and no report was written.")
        return 2
    t0 = time.time()
    df = clean(pd.read_csv(DATA, encoding="latin-1", low_memory=False, usecols=COLUMNS))
    parts = split_students(df["user_id"].to_numpy())
    train_df = df[df["user_id"].isin(parts["train"])]
    difficulty, unknown = difficulties(train_df)
    rows = {name: rows_of(df[df["user_id"].isin(users)], difficulty, unknown) for name, users in parts.items()}
    y = {name: outcomes(r) for name, r in rows.items()}
    print({k: (len(parts[k]), len(v)) for k, v in rows.items()}, flush=True)

    fitted, bkt_curve = fit_bkt(rows["train"], rows["val"])
    print("bkt", fitted, bkt_curve[-1], flush=True)
    booster, xgb_curve, xgb_params = fit_xgboost(rows["train"], rows["val"])
    print("xgboost", xgb_params, xgb_curve[-1], flush=True)
    net, lstm_curve, lstm_epoch = fit_lstm(rows["train"], rows["val"])
    chances: dict[str, Callable[[list[Row]], np.ndarray]] = {
        "bkt_published": lambda r: bkt_chances(r, bkt.Params(**bkt.PUBLISHED)),
        "bkt_fitted": lambda r: bkt_chances(r, fitted),
        "xgboost": lambda r: xgb_chances(booster, r),
        "lstm": lambda r: lstm_chances(net, r)}
    on_val = {k: f(rows["val"]) for k, f in chances.items()}
    val_loss = {k: round(log_loss(y["val"], p), 5) for k, p in on_val.items()}
    cal = {k: calibrate(y["val"], on_val[k]) for k in ("xgboost", "lstm")}

    # the frozen test students, once
    test = {"base_rate": {"log_loss": round(log_loss(y["test"], np.full(len(y["test"]), y["train"].mean())), 4),
                          "auc": 0.5}}
    for name, f in chances.items():
        p = f(rows["test"])
        test[name] = metrics(y["test"], apply(cal[name], p) if name in cal else p)
        print(name, {k: v for k, v in test[name].items() if k != "calibration"}, flush=True)
    decision = choose(val_loss, test)
    source = (f"{decision['ships']} trained by ml/mastery/train.py on ASSISTments 2009-10 "
              f"({len(parts['train'])} students), {time.strftime('%Y-%m-%d')}")
    written = export(decision["ships"], fitted, booster, net, cal, source)
    report = {
        "task": "will the student's next answer on a skill be right?", "version": 1, "seed": SEED,
        "data": {"dataset": "ASSISTments 2009-10 skill builder (corrected)",
                 "sha256": hashlib.sha256(DATA.read_bytes()).hexdigest(), "answers": int(len(df)),
                 "share_right": round(float(df["correct"].mean()), 4), "skills": int(df["skill_id"].nunique()),
                 "split": "by student, 70/15/15",
                 "students": {k: len(v) for k, v in parts.items()}, "predicted": {k: len(v) for k, v in rows.items()}},
        "features": list(features.FEATURES), "lstm_steps": list(features.STEP),
        "parameters": {"bkt_published": bkt.PUBLISHED,
                       "bkt_fitted": {k: round(getattr(fitted, k), 4) for k in bkt.PUBLISHED},
                       "xgboost": xgb_params,
                       "lstm": {"hidden": HIDDEN, "batch": BATCH, "lr": LR, "best_epoch": lstm_epoch}},
        "learning_curves": {"bkt_fitted": bkt_curve, "xgboost": xgb_curve, "lstm": lstm_curve},
        "validation_log_loss": val_loss, "test": test, "decision": decision, "written": written,
        "limitations": ["School maths answered in the USA in 2009 and 2010: other subjects and students may differ.",
                        "The file has no dates, so forgetting between sessions is not modelled here; in the app FSRS "
                        "covers it for topics with cards.",
                        "The number of options of a choice question is not in the file: four is assumed."],
        "seconds": round(time.time() - t0, 1)}
    REPORT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(decision, "report", REPORT)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
