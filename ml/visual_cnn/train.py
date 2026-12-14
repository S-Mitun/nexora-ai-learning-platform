"""18R: train the small convolutional network shown layer by layer in Labs, Explore ("How a network reads a digit").

Data: MNIST, 70,000 handwritten digits (Hugging Face `ylecun/mnist`, MIT licence), two parquet files:
  <NEXORA_DATA_DIR>/datasets/mnist/train-00000-of-00001.parquet   15,561,616 bytes
  <NEXORA_DATA_DIR>/datasets/mnist/test-00000-of-00001.parquet     2,595,890 bytes
Their SHA-256 is checked. Nothing is downloaded unless the script is started with --download (about 18 MB).

Split: the 60,000 training digits are cut into 54,000 to learn from and 6,000 for validation (seed 42, the same share of
each digit). The 10,000 test digits are used once, after training.

Network (5,258 weights, small enough to draw): convolution 8 filters 3 x 3, ReLU, pooling 2, convolution 16 filters
3 x 3, ReLU, pooling 2, flatten (400), last layer 10. Cross entropy, Adam, at least 5 and at most 12 epochs, early
stopping on validation loss (2 epochs without improvement), the best epoch is kept.
Baseline it has to beat: one linear layer on the pixels (softmax regression), trained and chosen the same way.

Writes (weights stay outside git):
  <NEXORA_DATA_DIR>/models/visual_cnn/model.json    the layers and their weights, read by the browser
  <NEXORA_DATA_DIR>/models/visual_cnn/digits.json   the first test digit of each class and the first two it gets wrong,
                                                    with the shares PyTorch gives (to check the browser's own sums)
  ml/visual_cnn/report.json                         loss per epoch, test accuracy, baseline, data card (committed)

Run (from the repo root): backend/.venv/Scripts/python.exe -X utf8 ml/visual_cnn/train.py [--download]
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import io
import json
import sys
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow.parquet as pq
import torch
from PIL import Image
from torch import nn

ROOT = Path(__file__).resolve().parents[2]
REPO = "ylecun/mnist"
FILES = {  # sizes and sums as published by Hugging Face (read 2026-12-14)
    "train-00000-of-00001.parquet": "f2c01285a9f89399335b00ee4e8d499dc4e46db5e39c74903ce5618d895eb3bf",
    "test-00000-of-00001.parquet": "d49fcf556ce25b002b302e318ce4a11098bbfe5d4499c3f35d7c72297c52374b",
}
SEED = 42
BATCH = 128
LR = 1e-3
MIN_EPOCHS = 5
MAX_EPOCHS = 12
PATIENCE = 2
MEAN, STD = 0.1307, 0.3081  # of the MNIST training pixels
DECIMALS = 5


def data_dir() -> Path:
    sys.path.insert(0, str(ROOT / "backend"))
    from app.core.config import settings  # the same folder the backend reads

    return settings.data_dir


def fetch(folder: Path) -> None:
    from huggingface_hub import hf_hub_download

    folder.mkdir(parents=True, exist_ok=True)
    for name in FILES:
        if not (folder / name).exists():
            got = hf_hub_download(REPO, f"mnist/{name}", repo_type="dataset")
            (folder / name).write_bytes(Path(got).read_bytes())
            print("downloaded", folder / name)


def read(path: Path, check: bool) -> tuple[np.ndarray, np.ndarray]:
    """(digits as uint8 n x 28 x 28, labels)."""
    if not path.exists():
        raise SystemExit(f"Missing {path}\nStart the script with --download, or put the file there (see its top).")
    if check and hashlib.sha256(path.read_bytes()).hexdigest() != FILES[path.name]:
        raise SystemExit(f"{path} is not the published file (SHA-256 differs).")
    table = pq.read_table(path, columns=["image", "label"])
    pictures = [np.asarray(Image.open(io.BytesIO(r["bytes"])).convert("L"), dtype=np.uint8)
                for r in table.column("image").to_pylist()]
    return np.stack(pictures), np.asarray(table.column("label").to_pylist(), dtype=np.int64)


def split(labels: np.ndarray, share: float = 0.1) -> tuple[np.ndarray, np.ndarray]:
    """Rows to learn from and rows for validation, the same share of every digit."""
    rng = np.random.default_rng(SEED)
    valid = np.concatenate([rng.permutation(np.flatnonzero(labels == c))[: round((labels == c).sum() * share)]
                            for c in np.unique(labels)])
    keep = np.ones(len(labels), dtype=bool)
    keep[valid] = False
    return np.flatnonzero(keep), np.sort(valid)


def build(kind: str) -> nn.Sequential:
    if kind == "baseline":
        return nn.Sequential(nn.Flatten(), nn.Linear(28 * 28, 10))
    return nn.Sequential(nn.Conv2d(1, 8, 3), nn.ReLU(), nn.MaxPool2d(2),
                         nn.Conv2d(8, 16, 3), nn.ReLU(), nn.MaxPool2d(2),
                         nn.Flatten(), nn.Linear(16 * 5 * 5, 10))


def tensor(pictures: np.ndarray, device: str) -> torch.Tensor:
    return ((torch.from_numpy(pictures).float() / 255 - MEAN) / STD).unsqueeze(1).to(device)


@torch.no_grad()
def scores(model: nn.Module, x: torch.Tensor) -> torch.Tensor:
    model.eval()
    return torch.cat([model(x[i:i + 2000]) for i in range(0, len(x), 2000)])


def fit(kind: str, x: torch.Tensor, y: torch.Tensor, vx: torch.Tensor, vy: torch.Tensor,
        max_epochs: int) -> tuple[nn.Sequential, list[dict[str, Any]], int]:
    torch.manual_seed(SEED)
    model = build(kind).to(x.device)
    adam = torch.optim.Adam(model.parameters(), lr=LR)
    loss_of = nn.CrossEntropyLoss()
    curve: list[dict[str, Any]] = []
    best = (float("inf"), 0, copy.deepcopy(model.state_dict()))
    for epoch in range(1, max_epochs + 1):
        started = time.time()
        model.train()
        order = torch.randperm(len(x), device=x.device)
        total = 0.0
        for i in range(0, len(x), BATCH):
            pick = order[i:i + BATCH]
            loss = loss_of(model(x[pick]), y[pick])
            adam.zero_grad()
            loss.backward()
            adam.step()
            total += loss.item() * len(pick)
        out = scores(model, vx)
        row = {"epoch": epoch, "train_loss": round(total / len(x), 5), "val_loss": round(loss_of(out, vy).item(), 5),
               "val_accuracy": round((out.argmax(1) == vy).float().mean().item(), 5),
               "seconds": round(time.time() - started, 1)}
        curve.append(row)
        print(kind, row)
        if row["val_loss"] < best[0]:
            best = (row["val_loss"], epoch, copy.deepcopy(model.state_dict()))
        elif epoch >= MIN_EPOCHS and epoch - best[1] >= PATIENCE:
            break
    model.load_state_dict(best[2])
    return model, curve, best[1]


def numbers(t: torch.Tensor) -> list[float]:
    return [round(float(v), DECIMALS) for v in t.detach().cpu().flatten()]


def export(model: nn.Sequential) -> dict[str, Any]:
    """The layers as plain numbers, in the order the browser reads them (features/visuals/engine/cnn.ts)."""
    layers: list[dict[str, Any]] = []
    for part in model:
        if isinstance(part, nn.Conv2d):
            layers.append({"type": "conv", "in": part.in_channels, "out": part.out_channels,
                           "size": part.kernel_size[0], "w": numbers(part.weight), "b": numbers(part.bias)})
        elif isinstance(part, nn.ReLU):
            layers.append({"type": "relu"})
        elif isinstance(part, nn.MaxPool2d):
            layers.append({"type": "pool", "size": 2})
        elif isinstance(part, nn.Flatten):
            layers.append({"type": "flatten"})
        else:
            layers.append({"type": "dense", "in": part.in_features, "out": part.out_features,
                           "w": numbers(part.weight), "b": numbers(part.bias)})
    return {"format": 1, "height": 28, "width": 28, "mean": MEAN, "std": STD,
            "classes": [str(d) for d in range(10)], "layers": layers}


def rounded(model: nn.Sequential) -> nn.Sequential:
    """The network with the rounded weights of the export: what is measured is what is shown."""
    out = copy.deepcopy(model)
    with torch.no_grad():
        for p in out.parameters():
            p.copy_((p * 10**DECIMALS).round() / 10**DECIMALS)
    return out


def main() -> None:
    ask = argparse.ArgumentParser()
    ask.add_argument("--download", action="store_true", help="fetch the two MNIST files first (about 18 MB)")
    ask.add_argument("--data", type=Path, help="folder with the two parquet files")
    ask.add_argument("--out", type=Path, help="folder for model.json and digits.json")
    ask.add_argument("--report", type=Path, default=Path(__file__).with_name("report.json"))
    ask.add_argument("--epochs", type=int, default=MAX_EPOCHS)
    ask.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    ask.add_argument("--trial", action="store_true", help="try the script on other data: no checksum, not for use")
    args = ask.parse_args()
    if args.epochs < MIN_EPOCHS:
        raise SystemExit(f"Own models learn for at least {MIN_EPOCHS} epochs.")
    data = args.data or data_dir() / "datasets/mnist"
    out = args.out or data_dir() / "models/visual_cnn"
    if args.download:
        fetch(data)
    pictures, labels = read(data / "train-00000-of-00001.parquet", not args.trial)
    test_pictures, test_labels = read(data / "test-00000-of-00001.parquet", not args.trial)
    learn, valid = split(labels)
    device = args.device
    print(f"{len(learn)} to learn from, {len(valid)} validation, {len(test_labels)} test, on {device}")
    x, y = tensor(pictures[learn], device), torch.from_numpy(labels[learn]).to(device)
    vx, vy = tensor(pictures[valid], device), torch.from_numpy(labels[valid]).to(device)

    plain, plain_curve, plain_best = fit("baseline", x, y, vx, vy, args.epochs)
    model, curve, best = fit("cnn", x, y, vx, vy, args.epochs)
    model = rounded(model)

    tx = tensor(test_pictures, device)
    ty = torch.from_numpy(test_labels).to(device)
    said = scores(model, tx)
    plain_said = scores(plain, tx)
    accuracy = (said.argmax(1) == ty).float().mean().item()
    plain_accuracy = (plain_said.argmax(1) == ty).float().mean().item()
    loss = nn.CrossEntropyLoss()(said, ty).item()
    guess = said.argmax(1).cpu().numpy()
    beats = accuracy > plain_accuracy

    shares = torch.softmax(said, 1).cpu().numpy()
    chosen = [int(np.flatnonzero(test_labels == d)[0]) for d in range(10) if (test_labels == d).any()]
    chosen += [int(i) for i in np.flatnonzero(guess != test_labels) if int(i) not in chosen][:2]
    digits = [{"index": i, "label": int(test_labels[i]), "pixels": test_pictures[i].flatten().tolist(),
               "shares": [round(float(p), 6) for p in shares[i]]} for i in chosen]

    report = {
        "model": "small convolutional network (2 convolutions, 2 poolings, 1 linear layer)",
        "version": datetime.now(UTC).strftime("%Y%m%d"), "seed": SEED,
        "weights": sum(p.numel() for p in model.parameters()),
        "data": {"dataset": "MNIST", "source": f"https://huggingface.co/datasets/{REPO}", "license": "MIT",
                 "files_sha256": FILES, "learn": len(learn), "validation": len(valid), "test": len(test_labels)},
        "hyperparameters": {"batch": BATCH, "lr": LR, "min_epochs": MIN_EPOCHS, "max_epochs": args.epochs,
                            "patience": PATIENCE, "optimizer": "Adam", "loss": "cross entropy"},
        "device": device, "best_epoch": best, "learning_curve": curve,
        "test": {"accuracy": round(accuracy, 4), "loss": round(loss, 5), "wrong": int((guess != test_labels).sum()),
                 "accuracy_per_digit": {str(d): round(float((guess[test_labels == d] == d).mean()), 4)
                                        for d in range(10) if (test_labels == d).any()}},
        "baseline": {"name": "softmax regression on the pixels", "best_epoch": plain_best,
                     "test_accuracy": round(plain_accuracy, 4), "learning_curve": plain_curve},
        "beats_baseline": beats,
        "shown_digits": "the first test digit of each class, then the first two the network gets wrong",
    }
    if args.trial:
        report["trial"] = "made from other data to try the script: not a result"
    args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"test accuracy {accuracy:.4f}, baseline {plain_accuracy:.4f}, report {args.report}")
    if not beats:
        raise SystemExit("The network does not beat the baseline, so it is not installed.")
    out.mkdir(parents=True, exist_ok=True)
    card = {"test_accuracy": report["test"]["accuracy"], "test_digits": len(test_labels), "learned_from": len(learn),
            "epochs": best, "data": "MNIST", "license": "MIT", "source": report["data"]["source"],
            "version": report["version"]}
    (out / "model.json").write_text(json.dumps({**export(model), "card": card}, separators=(",", ":")),
                                    encoding="utf-8", newline="\n")
    (out / "digits.json").write_text(json.dumps({"digits": digits}, separators=(",", ":")), encoding="utf-8",
                                     newline="\n")
    print(f"installed in {out} ({(out / 'model.json').stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
