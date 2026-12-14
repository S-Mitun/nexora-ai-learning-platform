"""Level classifier — reads a text and says whether it is written at Easy, Moderate, Difficult or Advanced level.

Nexora's own model (09R core rule), trained by `ml/level_classifier/train.py`:
* features = 24 readability/style measures (this file, shared by training and serving so they can never drift)
  + a 128-dimension text vector (TF-IDF of words and word pairs → truncated SVD), standardised;
* a small neural network (MLP 152 → 128 → 64 → 4, ReLU) trained with backpropagation, Adam and cross-entropy loss.

Serving needs no deep-learning library: the trained weights are exported to NumPy and the forward pass is done here.
Long texts are split into ~150-word passages (the training size) and their probabilities averaged.
Weights live outside git in LEVEL_MODEL_DIR; when they are missing, `get_level_model()` returns None and callers
skip the level check (and say so).
"""

from __future__ import annotations

import json
import logging
import math
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np

logger = logging.getLogger("nexora.ml")

LEVELS = ("easy", "moderate", "difficult", "advanced")
PASSAGE_WORDS = 150

_WORD = re.compile(r"[A-Za-z][A-Za-z'\-]*")
_SENT = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\[])")
_MATH = re.compile(r"[=<>+^∑∫√≤≥≈∈∀∃→×÷±∞∂∇]|[α-ωΑ-Ω]|\\[a-z]+|\b[OΘΩ]\(")
STOP = frozenset(
    "a about above after again against all am an and any are as at be because been before being below between "
    "both but by can could did do does doing down during each few for from further had has have having he her "
    "here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not "
    "now of off on once only or other our ours ourselves out over own same she should so some such than that the "
    "their theirs them themselves then there these they this those through to too under until up very was we "
    "were what when where which while who whom why will with you your yours yourself yourselves".split()
)
RESEARCH = frozenset(
    "propose proposed novel approach framework results experiments experimental demonstrate outperforms "
    "state-of-the-art empirical theorem lemma bound bounds prove proves proof show shows benchmark baseline "
    "baselines evaluate evaluation paper study method methods dataset datasets".split()
)
NOMINAL = re.compile(r"(tion|sion|ity|ism|ology|ment|ance|ence|ness)$")

FEATURE_NAMES = (
    "log_words", "words_per_sentence", "words_per_sentence_std", "chars_per_word", "syllables_per_word",
    "long_word_rate", "polysyllable_rate", "flesch_reading_ease", "fk_grade", "type_token_ratio", "stopword_rate",
    "digit_rate", "math_rate", "paren_rate", "commas_per_sentence", "we_rate", "you_rate", "research_word_rate",
    "capitalised_rate", "nominalisation_rate", "hyphen_rate", "colon_semicolon_rate", "question_rate", "et_al_rate",
)


def syllables(word: str) -> int:
    w = word.lower().strip("'-")
    if len(w) <= 3:
        return 1
    w = re.sub(r"(?:es|ed|e)$", "", w) or w
    return max(1, len(re.findall(r"[aeiouy]+", w)))


def readability(text: str) -> np.ndarray:
    """24 readability and style measures of a passage (order = FEATURE_NAMES)."""
    words = _WORD.findall(text)
    n = max(len(words), 1)
    sentences = [s for s in _SENT.split(text.strip()) if _WORD.search(s)] or [text]
    lengths = np.array([len(_WORD.findall(s)) for s in sentences], dtype=float)
    syl = [syllables(w) for w in words] or [1]
    wps = float(lengths.mean()) if len(lengths) else float(n)
    spw = float(np.mean(syl))
    lower = [w.lower() for w in words]
    first = lower[:150]
    capitalised = sum(1 for i, w in enumerate(words) if w[0].isupper() and i > 0 and not words[i - 1].endswith("."))
    chars = max(len(text), 1)
    return np.array(
        [
            math.log1p(n),
            wps,
            float(lengths.std()) if len(lengths) > 1 else 0.0,
            float(np.mean([len(w) for w in words])) if words else 0.0,
            spw,
            sum(len(w) >= 7 for w in words) / n,
            sum(s >= 3 for s in syl) / n,
            max(-50.0, min(120.0, 206.835 - 1.015 * wps - 84.6 * spw)) / 100,
            max(0.0, min(30.0, 0.39 * wps + 11.8 * spw - 15.59)) / 10,
            len(set(first)) / max(len(first), 1),
            sum(w in STOP for w in lower) / n,
            sum(c.isdigit() for c in text) / chars * 10,
            len(_MATH.findall(text)) / n,
            text.count("(") / n,
            text.count(",") / max(len(sentences), 1),
            sum(w in ("we", "our", "us") for w in lower) / n,
            sum(w in ("you", "your") for w in lower) / n,
            sum(w in RESEARCH for w in lower) / n,
            capitalised / n,
            sum(bool(NOMINAL.search(w)) for w in lower) / n,
            text.count("-") / n,
            (text.count(":") + text.count(";")) / n,
            text.count("?") / max(len(sentences), 1),
            len(re.findall(r"\bet al\b", text)) / n * 10,
        ],
        dtype=np.float32,
    )


def passages(text: str, size: int = PASSAGE_WORDS) -> list[str]:
    """Split a long text into ~size-word passages on sentence boundaries (short texts stay whole)."""
    sentences = _SENT.split(re.sub(r"\s+", " ", text).strip())
    out, cur, count = [], [], 0
    for s in sentences:
        k = len(s.split())
        if cur and count + k > size:
            out.append(" ".join(cur))
            cur, count = [], 0
        cur.append(s)
        count += k
    if cur:
        tail = " ".join(cur)
        if out and count < size // 3:
            out[-1] = f"{out[-1]} {tail}"
        else:
            out.append(tail)
    return [p for p in out if len(p.split()) >= 12]


@dataclass
class LevelPrediction:
    label: str
    confidence: float
    probabilities: dict[str, float]
    passages: int

    def as_dict(self) -> dict[str, Any]:
        return {
            "label": self.label,
            "confidence": round(self.confidence, 3),
            "probabilities": {k: round(v, 3) for k, v in self.probabilities.items()},
            "passages": self.passages,
        }


class LevelModel:
    """Text vectoriser (scikit-learn, joblib) + standardiser + MLP weights (NumPy)."""

    def __init__(self, vectoriser: Any, weights: dict[str, np.ndarray], meta: dict[str, Any]) -> None:
        self.vectoriser = vectoriser
        self.mean, self.scale = weights["mean"], weights["scale"]
        self.layers = [(weights[f"W{i}"], weights[f"b{i}"]) for i in range(1, 1 + int(meta["layers"]))]
        # optional linear member: when validation showed that averaging the network with it helps
        self.linear = (weights["LR_W"], weights["LR_b"]) if "LR_W" in weights else None
        self.labels = tuple(meta["labels"])
        self.version = meta.get("version", "unknown")

    def features(self, texts: list[str]) -> np.ndarray:
        dense = np.vstack([readability(t) for t in texts])
        vec = np.asarray(self.vectoriser.transform(texts), dtype=np.float32)
        return (np.hstack([dense, vec]) - self.mean) / self.scale

    @staticmethod
    def _softmax(h: np.ndarray) -> np.ndarray:
        e = np.exp(h - h.max(axis=1, keepdims=True))
        return e / e.sum(axis=1, keepdims=True)

    def probabilities(self, texts: list[str]) -> np.ndarray:
        x = self.features(texts)
        h = x
        for i, (w, b) in enumerate(self.layers):
            h = h @ w + b
            if i < len(self.layers) - 1:
                h = np.maximum(h, 0.0)  # ReLU
        probs = self._softmax(h)
        if self.linear is not None:
            probs = (probs + self._softmax(x @ self.linear[0] + self.linear[1])) / 2
        return probs

    def predict(self, text: str) -> LevelPrediction | None:
        parts = passages(text)
        if not parts:
            return None
        probs = self.probabilities(parts[:40]).mean(axis=0)
        best = int(np.argmax(probs))
        return LevelPrediction(
            self.labels[best], float(probs[best]), {lab: float(p) for lab, p in zip(self.labels, probs)}, len(parts)
        )


def load(directory: str | Path) -> LevelModel | None:
    path = Path(directory)
    if not (path / "meta.json").exists():
        return None
    import joblib

    meta = json.loads((path / "meta.json").read_text(encoding="utf-8"))
    weights = dict(np.load(path / "mlp.npz"))
    return LevelModel(joblib.load(path / "vectoriser.joblib"), weights, meta)


def LevelHead(encoder: Any, dense_dim: int, hidden: int, dropout: float, n_labels: int) -> Any:  # noqa: N802
    """v2 network: a transformer encoder, mean-pooled, joined with the readability measures, then a small head.
    Built lazily so importing this module never imports PyTorch."""
    import torch

    class _LevelHead(torch.nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.encoder = encoder
            size = encoder.config.hidden_size
            self.head = torch.nn.Sequential(
                torch.nn.Dropout(dropout), torch.nn.Linear(size + dense_dim, hidden), torch.nn.ReLU(),
                torch.nn.Dropout(dropout), torch.nn.Linear(hidden, n_labels),
            )

        def forward(self, input_ids: Any, attention_mask: Any, dense: Any) -> Any:
            out = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
            mask = attention_mask.unsqueeze(-1).float()
            pooled = (out * mask).sum(1) / mask.sum(1).clamp(min=1e-9)
            return self.head(torch.cat([pooled, dense], dim=-1))

    return _LevelHead()


class TransformerLevelModel(LevelModel):
    """v2: the fine-tuned transformer (optionally averaged with v1, when validation chose that)."""

    def __init__(self, directory: Path, v1: LevelModel | None) -> None:  # noqa: D107 — not calling super on purpose
        import torch
        from transformers import AutoConfig, AutoModel, AutoTokenizer

        meta = json.loads((directory / "meta.json").read_text(encoding="utf-8"))
        self.tokenizer = AutoTokenizer.from_pretrained(directory / "tokenizer")
        encoder = AutoModel.from_config(AutoConfig.from_pretrained(directory / "encoder_config"))
        dims = (int(meta["dense"]), int(meta["head"]), float(meta["dropout"]), len(meta["labels"]))
        self.net = LevelHead(encoder, *dims)
        self.net.load_state_dict(torch.load(directory / "model.pt", map_location="cpu", weights_only=True))
        self.net.eval()
        scaler = np.load(directory / "readability_scaler.npz")
        self.mean, self.scale = scaler["mean"], scaler["scale"]
        self.max_len = int(meta.get("max_len", 256))
        self.v1 = v1 if meta.get("shipped") == "v2+v1" else None
        self.labels = tuple(meta["labels"])
        self.version = f"v2-{meta.get('version', 'unknown')}" + ("+v1" if self.v1 else "")

    def probabilities(self, texts: list[str]) -> np.ndarray:
        import torch

        out = []
        for s in range(0, len(texts), 16):
            chunk = texts[s : s + 16]
            enc = self.tokenizer(chunk, truncation=True, max_length=self.max_len, padding=True, return_tensors="pt")
            dense = torch.tensor(((np.vstack([readability(t) for t in chunk]) - self.mean) / self.scale)
                                 .astype(np.float32))
            with torch.no_grad():
                out.append(torch.softmax(self.net(enc["input_ids"], enc["attention_mask"], dense), -1).numpy())
        probs = np.vstack(out)
        return (probs + self.v1.probabilities(texts)) / 2 if self.v1 is not None else probs


class EnsembleLevelModel(TransformerLevelModel):
    """v3 (U4, ml/level_classifier/train_v3.py): one or more networks of the same shape, averaged, optionally also with
    v1 or with the whole v2 model ("mixed_with"). Used only when its frozen test beat the champion (meta.json)."""

    def __init__(self, directory: Path, v1: LevelModel | None, v2: LevelModel | None = None) -> None:  # noqa: D107
        import torch
        from transformers import AutoConfig, AutoModel, AutoTokenizer

        meta = json.loads((directory / "meta.json").read_text(encoding="utf-8"))
        self.tokenizer = AutoTokenizer.from_pretrained(directory / "tokenizer")
        config = AutoConfig.from_pretrained(directory / "encoder_config")
        dims = (int(meta["dense"]), int(meta["head"]), float(meta["dropout"]), len(meta["labels"]))
        self.nets = []
        for n in range(int(meta["members"])):
            net = LevelHead(AutoModel.from_config(config), *dims)
            net.load_state_dict(torch.load(directory / f"model_{n}.pt", map_location="cpu", weights_only=True))
            self.nets.append(net.eval())
        scaler = np.load(directory / "readability_scaler.npz")
        self.mean, self.scale = scaler["mean"], scaler["scale"]
        self.max_len = int(meta.get("max_len", 256))
        partner = meta.get("mixed_with")
        self.v1 = {None: None, "v1": v1, "champion": v2}[partner]  # averaged in by the shared `probabilities`
        if partner and self.v1 is None:
            raise ValueError(f"this model was tested together with {partner}, which is missing")
        self.labels = tuple(meta["labels"])
        self.version = f"v3-{meta.get('version', 'unknown')}" + (f"+{partner}" if partner else "")

    def net(self, *inputs: Any) -> Any:
        """The members' average probabilities, as logits (so the shared `probabilities` gives them back)."""
        import torch

        p = torch.stack([torch.softmax(n(*inputs), -1) for n in self.nets]).mean(0)
        return torch.log(p.clamp_min(1e-9))


def is_champion(directory: Path) -> bool:
    meta = directory / "meta.json"
    return meta.exists() and bool(json.loads(meta.read_text(encoding="utf-8")).get("champion"))


@lru_cache(maxsize=1)
def get_level_model() -> LevelModel | None:
    """The best trained level model available: v3 when it beat v2 on the frozen test, else v2 (fine-tuned
    transformer) when its weights exist, else v1."""
    from app.core.config import get_settings

    settings = get_settings()
    v1 = None
    try:
        v1 = load(settings.LEVEL_MODEL_DIR)
    except Exception as exc:  # noqa: BLE001 — a broken model file must never break uploads or articles
        logger.warning("level model v1 could not be loaded: %s", exc)
    v2 = None
    v2_dir = Path(settings.LEVEL_MODEL_V2_DIR)
    if (v2_dir / "meta.json").exists():
        try:
            v2 = TransformerLevelModel(v2_dir, v1)
        except Exception as exc:  # noqa: BLE001 — fall back to v1
            logger.warning("level model v2 could not be loaded: %s", exc)
    v3_dir = Path(settings.LEVEL_MODEL_V3_DIR)
    if is_champion(v3_dir):
        try:
            return EnsembleLevelModel(v3_dir, v1, v2)
        except Exception as exc:  # noqa: BLE001 — fall back to v2
            logger.warning("level model v3 could not be loaded: %s", exc)
    return v2 or v1


def distance(a: str, b: str) -> int:
    """How many steps apart two levels are (Easy→Advanced = 3)."""
    return abs(LEVELS.index(a) - LEVELS.index(b))
