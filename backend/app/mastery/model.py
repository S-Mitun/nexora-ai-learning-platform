"""Which model scores a topic (21R): Bayesian knowledge tracing, unless training shipped something better.

ml/mastery/train.py compares BKT, gradient boosting and a small LSTM on held-out students. Only when one of them beats
BKT on the frozen test it writes `meta.json` and its weights to MASTERY_DIR (outside git). Without that folder, and
whenever it cannot be loaded, BKT is used. The result always names its source.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Sequence
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.mastery import bkt, features

logger = logging.getLogger("nexora.mastery")
MAX_STEPS = 50  # the LSTM reads the newest answers only


def directory() -> Path:
    from app.core.config import get_settings

    return get_settings().data_dir / "models" / "mastery"


class Shipped:
    """A trained next-answer model with its calibration (pairs of points, read by linear interpolation)."""

    def __init__(self, folder: Path) -> None:
        self.meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
        if self.meta["features"] != list(features.FEATURES) or self.meta["steps"] != list(features.STEP):
            raise ValueError("the model was trained on other features")
        self.kind = self.meta["kind"]
        self.source = str(self.meta["source"])
        if self.kind == "xgboost":
            import xgboost as xgb

            self.booster = xgb.Booster()
            self.booster.load_model(str(folder / "model.json"))
        elif self.kind == "lstm":
            import torch

            self.net = lstm(int(self.meta["hidden"]))
            self.net.load_state_dict(torch.load(folder / "model.pt", map_location="cpu", weights_only=True))
            self.net.eval()
        else:
            raise ValueError(f"unknown model {self.kind}")

    def next_right(self, history: Sequence[bkt.Answer], target: bkt.Answer, overall: tuple[int, float]) -> float:
        import numpy as np

        if self.kind == "xgboost":
            import xgboost as xgb

            x = np.asarray([features.row(history, target, overall)], dtype=np.float32)
            raw = float(self.booster.predict(xgb.DMatrix(x, feature_names=list(features.FEATURES)))[0])
        else:
            import torch

            with torch.no_grad():
                seq = torch.tensor([features.steps(history)[-MAX_STEPS:]], dtype=torch.float32)
                extra = torch.tensor([[target.difficulty, target.chance, *features.row(history, target, overall)[-2:]]],
                                     dtype=torch.float32)
                raw = float(torch.sigmoid(self.net(seq, torch.tensor([seq.shape[1]]), extra))[0])
        cal = self.meta.get("calibration")
        return float(np.interp(raw, cal["x"], cal["y"])) if cal else raw


def lstm(hidden: int) -> Any:
    """The network of the comparison: an LSTM over the earlier answers, then one layer that also sees the question."""
    import torch
    from torch import nn

    class Net(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.rnn = nn.LSTM(len(features.STEP), hidden, batch_first=True)
            self.out = nn.Sequential(nn.Linear(hidden + 4, hidden), nn.ReLU(), nn.Linear(hidden, 1))

        def forward(self, seq: Any, lengths: Any, extra: Any) -> Any:
            packed = nn.utils.rnn.pack_padded_sequence(seq, lengths.cpu(), batch_first=True, enforce_sorted=False)
            _, (state, _) = self.rnn(packed)
            return self.out(torch.cat([state[-1], extra], dim=1)).squeeze(1)

    return Net()


@lru_cache(maxsize=1)
def shipped() -> Shipped | None:
    folder = directory()
    if not (folder / "meta.json").exists():
        return None
    try:
        return Shipped(folder)
    except Exception as exc:  # noqa: BLE001 (a broken model file never breaks the Progress page)
        logger.warning("mastery model not loaded, using BKT: %s", exc)
        return None


def known(history: Sequence[bkt.Answer], overall: tuple[int, float] | None = None) -> tuple[float, str]:
    """(P(known) from 0 to 1, where the number comes from). `history` must not be empty."""
    trained = shipped()
    if trained is not None:
        middle = bkt.Answer(0.0, bkt.middle_difficulty(), 0.0)  # "would they get a new Moderate question right?"
        share = sum(a.score for a in history) / len(history)
        try:
            right = trained.next_right(history, middle, overall or (len(history), share))
            return bkt.known_from_chance(right, middle.difficulty, middle.chance), trained.source
        except Exception as exc:  # noqa: BLE001
            logger.warning("mastery model failed, using BKT: %s", exc)
    return bkt.trace(history)[-1], bkt.params().source
