"""The small digit network trained by ml/visual_cnn/train.py, read from <NEXORA_DATA_DIR>/models/visual_cnn.

The server only hands over the weights and a few real test digits; the browser does all the sums. Without the files
the answer is an honest "missing", and files that do not fit together are "broken": never sent, never repaired.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.config import get_settings

logger = logging.getLogger("nexora.visuals.digits")
MAX_BYTES = 3_000_000
Weight = Annotated[float, Field(allow_inf_nan=False, ge=-1e4, le=1e4)]
Small = Annotated[int, Field(ge=1, le=4096)]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class Conv(_Strict):
    type: Literal["conv"]
    in_: Small = Field(alias="in")
    out: Small
    size: Annotated[int, Field(ge=1, le=11)]
    w: list[Weight]
    b: list[Weight]


class Relu(_Strict):
    type: Literal["relu"]


class Pool(_Strict):
    type: Literal["pool"]
    size: Annotated[int, Field(ge=2, le=8)]


class Flatten(_Strict):
    type: Literal["flatten"]


class Dense(_Strict):
    type: Literal["dense"]
    in_: Small = Field(alias="in")
    out: Small
    w: list[Weight]
    b: list[Weight]


class Card(_Strict):
    test_accuracy: float = Field(ge=0, le=1)
    test_digits: int = Field(ge=1)
    learned_from: int = Field(ge=1)
    epochs: int = Field(ge=1)
    data: str = Field(max_length=80)
    license: str = Field(max_length=80)
    source: str = Field(max_length=200, pattern=r"^https://")
    version: str = Field(max_length=40)


class Network(_Strict):
    format: Literal[1]
    height: Annotated[int, Field(ge=1, le=64)]
    width: Annotated[int, Field(ge=1, le=64)]
    mean: Weight
    std: Annotated[float, Field(gt=0, le=1e4)]
    classes: list[Annotated[str, Field(max_length=20)]] = Field(min_length=2, max_length=20)
    layers: list[Annotated[Conv | Relu | Pool | Flatten | Dense, Field(discriminator="type")]] = Field(max_length=20)
    card: Card

    @model_validator(mode="after")
    def _fits(self) -> Network:
        """Every layer takes what the one before gives, and the last one gives one number for each class."""
        c, h, w = 1, self.height, self.width
        for layer in self.layers:
            if isinstance(layer, Conv):
                h, w = h - layer.size + 1, w - layer.size + 1
                ok = layer.in_ == c and len(layer.w) == layer.out * c * layer.size**2 and len(layer.b) == layer.out
                c = layer.out
            elif isinstance(layer, Pool):
                h, w, ok = h // layer.size, w // layer.size, True
            elif isinstance(layer, Flatten):
                c, h, w, ok = 1, 1, c * h * w, True
            elif isinstance(layer, Dense):
                ok = c == h == 1 and layer.in_ == w and len(layer.w) == layer.in_ * layer.out \
                    and len(layer.b) == layer.out
                w = layer.out
            else:
                ok = True
            if not ok or h < 1 or w < 1:
                raise ValueError(f"layer {layer.type} does not fit")
        if (c, h, w) != (1, 1, len(self.classes)):
            raise ValueError("the last layer does not match the classes")
        return self


class Digit(_Strict):
    index: int = Field(ge=0)
    label: int = Field(ge=0, le=19)
    pixels: list[Annotated[int, Field(ge=0, le=255)]] = Field(max_length=4096)
    shares: list[float] = Field(max_length=20)


class Digits(_Strict):
    digits: list[Digit] = Field(min_length=1, max_length=30)


_kept: tuple[tuple[float, float], dict[str, Any]] | None = None


def folder() -> Path:
    return get_settings().data_dir / "models" / "visual_cnn"


def load(where: Path | None = None) -> dict[str, Any]:
    """{installed: true, model, card, digits} or {installed: false, reason: missing | broken}."""
    global _kept
    where = where or folder()
    paths = (where / "model.json", where / "digits.json")
    try:
        stamps = tuple(p.stat().st_mtime for p in paths)
    except OSError:
        return {"installed": False, "reason": "missing"}
    if _kept is not None and _kept[0] == stamps:
        return _kept[1]
    try:
        if any(p.stat().st_size > MAX_BYTES for p in paths):
            raise ValueError("file too large")
        model = Network.model_validate(json.loads(paths[0].read_text(encoding="utf-8")))
        digits = Digits.model_validate(json.loads(paths[1].read_text(encoding="utf-8"))).digits
        if any(len(d.pixels) != model.height * model.width or d.label >= len(model.classes) for d in digits):
            raise ValueError("a digit does not fit the network")
    except (OSError, ValueError) as exc:
        logger.warning("the digit network cannot be read: %s", str(exc)[:300])
        return {"installed": False, "reason": "broken"}
    answer = {"installed": True, "model": model.model_dump(by_alias=True, exclude={"card"}),
              "card": model.card.model_dump(),
              "digits": [d.model_dump(include={"index", "label", "pixels"}) for d in digits]}
    _kept = (stamps, answer)  # type: ignore[assignment]
    return answer
