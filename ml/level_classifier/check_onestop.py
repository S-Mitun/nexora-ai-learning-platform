"""U4: old and new level model on OneStopEnglish (teacher-written levels, never used for training).

  python ml/level_classifier/check_onestop.py        about 15 minutes on a processor; the numbers are in report_v3.json
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

sys.path.insert(0, str(Path(__file__).resolve().parent))
import train_v3 as v3  # noqa: E402
from train import DATA  # noqa: E402

from app.ml.level import LEVELS, EnsembleLevelModel, TransformerLevelModel, load, passages  # noqa: E402

if __name__ == "__main__":
    df = pd.read_parquet(DATA / "onestop.parquet")
    pairs = [(passages(str(t))[:20], int(k)) for t, k in zip(df["text"], df["label"], strict=True)]
    pairs = [(parts, k) for parts, k in pairs if parts]
    y = np.array([k for _, k in pairs])
    v1 = load(v3.V1)
    old = TransformerLevelModel(v3.V2, v1)
    models = {"v2+v1": old, "v3": EnsembleLevelModel(v3.OUT, v1, old)}
    score = {n: np.array([m.probabilities(parts).mean(0) @ np.arange(len(LEVELS)) for parts, _ in pairs])
             for n, m in models.items()}
    for name, s in score.items():
        print(name, "rho", round(float(spearmanr(s, y)[0]), 4), [round(float(s[y == k].mean()), 3) for k in range(3)])
    rng = np.random.default_rng(42)
    gains = []
    for _ in range(2000):
        i = rng.integers(0, len(y), len(y))
        gains.append(spearmanr(score["v3"][i], y[i])[0] - spearmanr(score["v2+v1"][i], y[i])[0])
    print("gain, 95 %:", np.quantile(gains, [0.025, 0.975]).round(4).tolist())
