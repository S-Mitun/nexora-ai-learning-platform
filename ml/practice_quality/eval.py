"""Does Nexora's question checker keep good questions and stop broken ones? (15R, measured on SciQ)

SciQ (Welbl et al. 2017, CC BY-NC 3.0 — used here for non-commercial evaluation only, nothing from it is committed
except these counts): 13 679 crowd-written science questions, each with one right answer, three wrong ones and the
passage that supports it. That is exactly the shape of a question Nexora's generator writes from a student's material,
so it tests `backend/app/practice/questions.py: clean` — the deterministic gate every generated question passes before
a student sees it (a second model's blind solve check runs after it; that needs a live model and is not measured here).

Cases, built from every SciQ item whose passage contains the right answer (validation + test splits):
* genuine      — the real question, real options, real key, evidence = the passage sentence that carries the answer.
                 The checker should ACCEPT it.
* wrong_key    — the same, but the key points to a wrong option (the evidence is still real). Should be REJECTED.
* fake_quote   — the real question, but the evidence is a sentence from a different item's passage. REJECTED.
* wrong_source — the real question and evidence, but it cites a different passage. REJECTED.
* give_away    — the right option is padded to be much longer than the others (a classic test-writing flaw). REJECTED.

Run: D:/anaconda/envs/nexora-ai/python.exe -I -X utf8 ml/practice_quality/eval.py
"""

from __future__ import annotations

import json
import random
import re
import sys
import time
from collections import Counter
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.practice import questions as qs  # noqa: E402

DATA = ROOT / "ml/data/sciq"
REPORT = Path(__file__).with_name("report.json")
SEED = 42
PADDING = " which is described in detail in the passage as the answer that fits best here"


def sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.split()) >= 4]


def evidence_for(answer: str, support: str) -> str | None:
    """The passage sentence that carries the right answer (most of its words), if any."""
    best = max(sentences(support), key=lambda s: qs.coverage(answer, s), default=None)
    return best if best and qs.coverage(answer, best) >= 0.5 else None


def verdict(raw: dict, sources: dict[str, str]) -> tuple[bool, str]:
    try:
        qs.clean(raw, level="moderate", sources=sources, seed="eval")
        return True, "accepted"
    except qs.Rejected as exc:
        return False, str(exc)


def main() -> None:
    t0 = time.time()
    rng = random.Random(SEED)
    df = pd.concat([pd.read_parquet(DATA / f"{split}.parquet") for split in ("validation", "test")], ignore_index=True)
    items = []
    for row in df.itertuples(index=False):
        support = str(row.support or "")
        answer = str(row.correct_answer).strip()
        evidence = evidence_for(answer, support) if support else None
        if evidence:
            items.append({"stem": str(row.question).strip(), "answer": answer, "support": support, "evidence": evidence,
                          "wrong": [str(row.distractor1), str(row.distractor2), str(row.distractor3)]})
    names = ("genuine", "wrong_key", "fake_quote", "wrong_source", "give_away")
    cases: dict[str, Counter] = {k: Counter() for k in names}
    for n, it in enumerate(items):
        other = items[(n + 1 + rng.randrange(len(items) - 1)) % len(items)]
        options = [it["answer"], *it["wrong"]]
        base = {"type": "single", "stem": it["stem"], "options": options, "correct": [0], "source": "S1",
                "evidence": it["evidence"]}
        runs = {
            "genuine": (base, {"S1": it["support"]}),
            "wrong_key": ({**base, "correct": [1 + rng.randrange(3)]}, {"S1": it["support"]}),
            "fake_quote": ({**base, "evidence": sentences(other["support"])[0]}, {"S1": it["support"]}),
            "wrong_source": (base, {"S1": other["support"]}),
            "give_away": ({**base, "options": [it["answer"] + PADDING, *it["wrong"]]}, {"S1": it["support"]}),
        }
        for name, (raw, sources) in runs.items():
            ok, why = verdict(raw, sources)
            cases[name]["accepted" if ok else "rejected"] += 1
            if not ok:
                cases[name][f"reason: {why}"] += 1
    summary = {}
    for name, c in cases.items():
        total = c["accepted"] + c["rejected"]
        want = "accepted" if name == "genuine" else "rejected"
        summary[name] = {"items": total, "expected": want, "rate": round(c[want] / total, 4),
                         "reasons": {k[8:]: v for k, v in c.most_common() if k.startswith("reason: ")}}
        print(f"{name:13s} {want} {summary[name]['rate']:.3f}  ({total})")
    broken = ("wrong_key", "fake_quote", "wrong_source", "give_away")
    report = {
        "what": "Deterministic question checker (questions.clean) on SciQ single-answer questions",
        "data": {"dataset": "SciQ (allenai/sciq) validation + test, CC BY-NC 3.0, non-commercial evaluation",
                 "items_total": int(len(df)), "items_with_answer_in_passage": len(items), "seed": SEED},
        "results": summary,
        "good_kept": summary["genuine"]["rate"],
        "broken_stopped": round(sum(summary[b]["rate"] * summary[b]["items"] for b in broken)
                                / sum(summary[b]["items"] for b in broken), 4),
        "notes": ["A wrong key slips through when the quoted sentence mentions the wrong option as well as the right "
                  "one, so word matching cannot tell which is meant; Nexora's blind solve check by a second model "
                  "(not measured here) is the next gate for those.",
                  "The few genuine items dropped repeat an option word for word, mention 'the passage', or use "
                  "'all of the above' — flaws the checker is meant to stop."],
        "seconds": round(time.time() - t0, 1),
    }
    REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print("good kept", report["good_kept"], "broken stopped", report["broken_stopped"], "->", REPORT)


if __name__ == "__main__":
    main()
