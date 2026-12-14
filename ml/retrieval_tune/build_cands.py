"""Search lists for every language and split with one embedding model (see data.py).

Run: PYTHONUTF8=1 python ml/retrieval_tune/build_cands.py [--model PATH_OR_NAME --tag e5]
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import data  # noqa: E402

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="intfloat/multilingual-e5-small")
    ap.add_argument("--tag", default="e5")
    ap.add_argument("--splits", default="dev,test")
    ap.add_argument("--fresh", action="store_true")
    a = ap.parse_args()
    enc = data.encoder(a.model)
    for split in a.splits.split(","):
        for lang in data.LANGS:
            t = time.time()
            out = data.build(lang, split, model_name=a.model, tag=a.tag, model=enc, fresh=a.fresh)
            print(f"{a.tag} {lang} {split}: {len(out['items'])} questions, {len(out['passages'])} passages, "
                  f"{time.time() - t:.0f} s", flush=True)
