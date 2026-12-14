"""Do the coach's marks agree with a teacher's marks? (26R)

STATUS: NOT MEASURED. The plan asks for 40 answers graded by a human. They do not exist yet, so there is no
report.json here and the app tells students that marks are a guide. This script never makes up answers or grades: with
fewer than 40 real ones it stops and writes nothing.

The graded answers are students' work, so they stay outside git:
    <NEXORA_DATA_DIR>/answer_coach/graded_answers.jsonl      (format: ml/answer_coach/format.md)

Run from the repo root with the backend's python:
    python -X utf8 ml/answer_coach/eval.py --check     reads the file and lists what is wrong in it, no AI calls
    python -X utf8 ml/answer_coach/eval.py             marks every answer with the live marker, writes report.json

What is measured on the answers the marker could mark:
* within_1_mark, within_10_percent, exact: share of answers whose AI total is that close to the human total
* mean_abs_error (in marks and as a share of the marks) and bias (AI minus human: above 0 = too kind)
* weighted_kappa: agreement beyond chance on the share of marks in tenths, large gaps counted more (quadratic)
* point_agreement: share of key points with the same marks from both, for rows that give marks per point
* human_agreement: the same numbers between two teachers, when a second one graded the answer. The marker cannot be
  expected to agree with one teacher more than two teachers agree with each other.
95 % ranges come from 2000 resamples (seed 42).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import random
import sys
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

NEEDED = 40
REPORT = Path(__file__).with_name("report.json")
BOARDS = ("anna_university", "cbse", "other")
LEVELS = ("easy", "moderate", "difficult", "advanced")
LANGUAGES = ("en", "ta", "te")
Pair = tuple[int, int, int]  # marker, human, marks of the question


# ----------------------------------------------------------------- the file
def _grade_problems(grade: Any, marks: int, points: list[Any], who: str) -> list[str]:
    if not isinstance(grade, dict):
        return [f"{who}: missing"]
    out = []
    total = grade.get("total")
    if not isinstance(total, int) or isinstance(total, bool) or not 0 <= total <= marks:
        out.append(f"{who}.total must be a whole number from 0 to {marks}")
    if not str(grade.get("grader") or "").strip():
        out.append(f"{who}.grader: who graded it (a short code is enough)")
    each = grade.get("points")
    if each is not None and (not isinstance(each, list) or len(each) != len(points)
                             or not all(isinstance(x, int) and not isinstance(x, bool) for x in each)
                             or sum(each) != total):
        out.append(f"{who}.points must hold one whole number per key point and add up to the total")
    return out


def problems(row: Any) -> list[str]:
    """What is wrong with one graded answer ([] = usable)."""
    if not isinstance(row, dict):
        return ["not a JSON object"]
    out = [f"{k}: missing" for k in ("id", "subject", "question", "model_answer", "student_answer")
           if not str(row.get(k) or "").strip()]
    marks = row.get("marks")
    if not isinstance(marks, int) or isinstance(marks, bool) or not 1 <= marks <= 30:
        return [*out, "marks must be a whole number from 1 to 30"]
    for key, allowed in (("board", BOARDS), ("level", LEVELS), ("language", LANGUAGES)):
        if row.get(key) not in allowed:
            out.append(f"{key} must be one of {', '.join(allowed)}")
    points = row.get("key_points")
    if not isinstance(points, list) or not points or not all(
            isinstance(p, dict) and str(p.get("point") or "").strip() and isinstance(p.get("marks"), int)
            and p["marks"] >= 1 for p in points):
        return [*out, "key_points: a list of {point, marks, evidence}"]
    if sum(p["marks"] for p in points) != marks:
        out.append("the marks of the key points must add up to the marks of the question")
    out += _grade_problems(row.get("human"), marks, points, "human")
    if row.get("human_2") is not None:
        out += _grade_problems(row["human_2"], marks, points, "human_2")
    return out


def read(path: Path) -> tuple[list[dict[str, Any]], list[str]]:
    """(usable rows, messages about the others)."""
    rows, bad, seen = [], [], set()
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        try:
            row = json.loads(line)
        except ValueError:
            bad.append(f"line {n}: not JSON")
            continue
        wrong = problems(row)
        if not wrong and row["id"] in seen:
            wrong = ["this id is used twice"]
        if wrong:
            bad.append(f"line {n}: {'; '.join(wrong)}")
            continue
        seen.add(row["id"])
        rows.append(row)
    return rows, bad


# ----------------------------------------------------------------- agreement
def weighted_kappa(pairs: list[Pair], bins: int = 10) -> float | None:
    """Quadratic weighted kappa on the share of marks in tenths; None when everything falls in one bin."""
    if not pairs:
        return None
    a = [round(bins * x / m) for x, _, m in pairs]
    b = [round(bins * y / m) for _, y, m in pairs]
    n = len(pairs)
    seen = sum((x - y) ** 2 for x, y in zip(a, b, strict=True)) / n
    chance = sum((x - y) ** 2 for x in a for y in b) / (n * n)
    return None if chance == 0 else 1 - seen / chance


def agreement(pairs: list[Pair]) -> dict[str, float | None]:
    n = len(pairs)
    gaps = [x - y for x, y, _ in pairs]
    kappa = weighted_kappa(pairs)
    return {
        "exact": round(sum(g == 0 for g in gaps) / n, 4),
        "within_1_mark": round(sum(abs(g) <= 1 for g in gaps) / n, 4),
        "within_10_percent": round(sum(abs(g) <= 0.1 * m + 1e-9 for g, (_, _, m) in zip(gaps, pairs, strict=True)) / n,
                                   4),
        "mean_abs_error_marks": round(sum(abs(g) for g in gaps) / n, 4),
        "mean_abs_error_share": round(sum(abs(g) / m for g, (_, _, m) in zip(gaps, pairs, strict=True)) / n, 4),
        "bias_share": round(sum(g / m for g, (_, _, m) in zip(gaps, pairs, strict=True)) / n, 4),
        "weighted_kappa": None if kappa is None else round(kappa, 4),
    }


def ranges(pairs: list[Pair], rounds: int = 2000, seed: int = 42) -> dict[str, list[float]]:
    """95 % bootstrap range of each number."""
    rng = random.Random(seed)
    many: dict[str, list[float]] = defaultdict(list)
    for _ in range(rounds):
        for key, value in agreement([rng.choice(pairs) for _ in pairs]).items():
            if value is not None:
                many[key].append(value)
    out = {}
    for key, values in many.items():
        values.sort()
        out[key] = [values[int(0.025 * len(values))], values[min(len(values) - 1, int(0.975 * len(values)))]]
    return out


# ----------------------------------------------------------------- the run
async def mark_all(rows: list[dict[str, Any]], llm: Any) -> dict[str, dict[str, Any]]:
    """The live marker's result per answer; answers it could not mark are left out, never guessed."""
    from app.coach import marking

    out = {}
    for row in rows:  # one at a time: the free allowance is per minute
        task = {**row, "key_points": [{**p, "evidence": p.get("evidence") or p["point"], "source": "S1"}
                                      for p in row["key_points"]]}
        for attempt in range(4):
            got = await marking.mark(llm, task, row["student_answer"])
            if got is not None:
                out[row["id"]] = got
                break
            await asyncio.sleep(20 * (attempt + 1))
        print(f"{row['id']}: {out.get(row['id'], {}).get('score', 'not marked')} / {row['marks']}", flush=True)
    return out


def report(rows: list[dict[str, Any]], marked: dict[str, dict[str, Any]], model: str) -> dict[str, Any]:
    done = [r for r in rows if r["id"] in marked]
    pairs = [(marked[r["id"]]["score"], r["human"]["total"], r["marks"]) for r in done]
    per_point = [(p["awarded"], h) for r in done if r["human"].get("points")
                 for p, h in zip(marked[r["id"]]["points"], r["human"]["points"], strict=True)]
    two = [(r["human"]["total"], r["human_2"]["total"], r["marks"]) for r in rows if r.get("human_2")]
    groups = {}
    for key in ("board", "language", "level"):
        for value in sorted({r[key] for r in done}):
            mine = [p for p, r in zip(pairs, done, strict=True) if r[key] == value]
            groups[f"{key}:{value}"] = {"answers": len(mine), **agreement(mine)}
    return {
        "what": "agreement of the answer coach's marks with human marks", "run_at": datetime.now(UTC).isoformat(),
        "model": model, "answers": len(rows), "marked": len(done), "not_marked": len(rows) - len(done),
        "agreement": agreement(pairs), "range_95": ranges(pairs),
        "point_agreement": {"points": len(per_point),
                            "same_marks": round(sum(a == b for a, b in per_point) / len(per_point), 4)}
        if per_point else None,
        "human_agreement": {"answers": len(two), **agreement(two)} if two else None, "groups": groups,
    }


def main() -> int:
    from app.core.config import get_settings
    from app.providers.registry import get_practice_llm

    parser = argparse.ArgumentParser(description="Agreement of the answer coach with human marks")
    parser.add_argument("--check", action="store_true", help="only check the file")
    parser.add_argument("--file", type=Path, help="another graded_answers.jsonl")
    args = parser.parse_args()
    path = args.file or Path(get_settings().NEXORA_DATA_DIR) / "answer_coach" / "graded_answers.jsonl"
    if not path.exists():
        print(f"NOT MEASURED: no graded answers yet. Put {NEEDED} or more in {path} (see format.md)")
        return 2
    rows, bad = read(path)
    for line in bad:
        print(line)
    print(f"{len(rows)} usable answers, {len(bad)} with problems, {NEEDED} needed.")
    if args.check:
        return 1 if bad else 0
    if len(rows) < NEEDED:
        print("NOT MEASURED: too few graded answers. Nothing was written.")
        return 2
    llm = get_practice_llm()
    if llm is None:
        print("NOT MEASURED: no AI key is set up on this computer.")
        return 2
    marked = asyncio.run(mark_all(rows, llm))
    if len(marked) < NEEDED:
        print(f"NOT MEASURED: the AI marked only {len(marked)} answers. Run again later. Nothing was written.")
        return 2
    result = report(rows, marked, getattr(llm, "model", "practice chain"))
    REPORT.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(result["agreement"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
