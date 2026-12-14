"""U4: tune the question checker's word-matching thresholds (backend/app/practice/questions.py).

A single-choice question with a wrong key is the mistake the checker misses most (15R: 25 % got through). Three
thresholds decide it: how much of the key must be in the source (SOURCE_SUPPORT), when the key counts as missing from
the quoted evidence (KEY_IN_EVIDENCE) and when another option counts as found there (OTHER_IN_EVIDENCE).

Tuned on SciQ validation, checked once on SciQ test. Rule: good questions kept may not fall below the 15R share on
validation. To avoid tuning to SciQ's habit of repeating the answer word for word, a second set of good questions is
used too: the same questions with the evidence replaced by a neighbouring sentence of the same passage that holds no
option (as when a model quotes the sentence before the answer). Those must be kept as often as before.

Run: PYTHONUTF8=1 python ml/practice_quality/tune.py
"""

from __future__ import annotations

import itertools
import json
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from eval import SEED, evidence_for, sentences  # noqa: E402

from app.practice import questions as qs  # noqa: E402

REPORT = Path(__file__).with_name("tune_report.json")
FILES = {"validation": "data/validation-00000-of-00001.parquet", "test": "data/test-00000-of-00001.parquet"}
NAMES = ("SOURCE_SUPPORT", "KEY_IN_EVIDENCE", "OTHER_IN_EVIDENCE")


def cases(split: str) -> dict[str, list[tuple[dict, dict]]]:
    import pyarrow.parquet as pq
    from huggingface_hub import hf_hub_download

    rng = random.Random(SEED)
    out: dict[str, list] = {"good": [], "good, evidence beside the answer": [], "wrong key": []}
    for r in pq.read_table(hf_hub_download("allenai/sciq", FILES[split], repo_type="dataset")).to_pylist():
        support, answer = str(r["support"] or ""), str(r["correct_answer"]).strip()
        evidence = evidence_for(answer, support) if support else None
        if not evidence:
            continue
        options = [answer, *(str(r[f"distractor{i}"]) for i in (1, 2, 3))]
        base = {"type": "single", "stem": str(r["question"]).strip(), "options": options, "correct": [0],
                "source": "S1", "evidence": evidence}
        source = {"S1": support}
        out["good"].append((base, source))
        out["wrong key"].append(({**base, "correct": [1 + rng.randrange(3)]}, source))
        beside = [s for s in sentences(support) if s != evidence and not any(qs.coverage(o, s) for o in options)]
        if beside:
            out["good, evidence beside the answer"].append(({**base, "evidence": beside[0]}, source))
    return out


def rates(data: dict[str, list[tuple[dict, dict]]], values: tuple[float, ...]) -> dict[str, float]:
    for name, v in zip(NAMES, values, strict=True):
        setattr(qs, name, v)
    out = {}
    for name, rows in data.items():
        passed = 0
        for raw, sources in rows:
            try:
                qs.clean(raw, level="moderate", sources=sources, seed="eval")
                passed += 1
            except qs.Rejected:
                pass
        share = passed / len(rows)
        out[name] = round(1 - share if name == "wrong key" else share, 4)
    return out


def main() -> None:
    today = tuple(getattr(qs, n) for n in NAMES)
    valid = cases("validation")
    before = rates(valid, today)
    best = (before["wrong key"], today, before)
    tried = 0
    for values in itertools.product((0.5, 0.6, 0.7, 0.8, 1.0), (0.3, 0.5, 0.67, 1.0), (0.3, 0.5, 0.67, 0.8, 1.0)):
        r = rates(valid, values)
        tried += 1
        if all(r[k] >= before[k] for k in r if k.startswith("good")) and r["wrong key"] > best[0] + 1e-9:
            best = (r["wrong key"], values, r)
    test = cases("test")
    report = {"stage": "U4", "data": "SciQ (allenai/sciq, CC BY-NC 3.0), tuned on validation, test scored once",
              "questions": {"validation": {k: len(v) for k, v in valid.items()},
                            "test": {k: len(v) for k, v in test.items()}},
              "settings_tried": tried, "before": dict(zip(NAMES, today, strict=True)),
              "chosen": dict(zip(NAMES, best[1], strict=True)),
              "validation": {"before": before, "chosen": best[2]},
              "test": {"before": rates(test, today), "chosen": rates(test, best[1])},
              "meaning": "good: share kept. wrong key: share stopped (a second model's blind solve check follows)."}
    REPORT.write_bytes((json.dumps(report, indent=2) + "\n").encode())
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
