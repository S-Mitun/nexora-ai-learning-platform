"""How many assistant answers an hour do the free AI services really give? Measured from `provider_usage` (U5 / R5).

    cd backend && python scripts/measure_answers.py [--hours 24] [--json]

One answer = one request of the assistant in which a writing model finished (its tokens are known). A saved answer that
was shown again used no AI and is not in the table. Read-only: it changes nothing and calls no AI service. It needs the
server key (backend/.env), because it looks at all students together; only numbers are printed, never who or what.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

COLUMNS = "id,batch_id,provider,model,purpose,calls,input_tokens,output_tokens,outcome,created_at"
NOT_WRITERS = ("guard", "whisper", "orpheus", "embedding")  # safety checks, speech and search models never answer


def summarise(rows: list[dict[str, Any]], hours: int) -> dict[str, Any]:
    """Answers per clock hour, the busiest hour, who wrote them, and how often a service was at its limit."""
    by_hour: Counter[str] = Counter()
    writers: Counter[str] = Counter()
    limited: Counter[str] = Counter()
    tokens: dict[str, int] = defaultdict(int)
    batches: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in rows:
        tokens[r["provider"]] += int(r.get("input_tokens") or 0) + int(r.get("output_tokens") or 0)
        if r["outcome"] == "limited":
            limited[f"{r['provider']} {r['model']}".strip()] += int(r.get("calls") or 1)
        if r["purpose"] == "assistant":
            batches[r["batch_id"]].append(r)
    for batch in batches.values():
        wrote = [r for r in batch if r["outcome"] == "ok" and int(r.get("output_tokens") or 0) > 0
                 and not any(word in r["model"] for word in NOT_WRITERS)]
        if not wrote:
            continue
        main_row = max(wrote, key=lambda r: int(r["output_tokens"]))  # the answer is the longest text of the request
        by_hour[str(main_row["created_at"])[:13]] += 1
        writers[f"{main_row['provider']} {main_row['model']}"] += 1
    answers = sum(by_hour.values())
    busiest = by_hour.most_common(1)[0] if by_hour else None
    return {
        "hours": hours, "answers": answers, "answers_per_hour": round(answers / hours, 2),
        "active_hours": len(by_hour),
        "answers_per_active_hour": round(answers / len(by_hour), 2) if by_hour else None,
        "busiest_hour": {"hour_utc": busiest[0], "answers": busiest[1]} if busiest else None,
        "written_by": dict(writers.most_common()), "limit_reached": dict(limited.most_common()),
        "tokens_by_provider": dict(tokens),
    }


async def main(args: argparse.Namespace) -> int:
    from app.core.config import get_settings
    from app.db.service_client import ServiceRest

    settings = get_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_SECRET_KEY:
        print("SUPABASE_URL and SUPABASE_SECRET_KEY are needed (backend/.env).")
        return 2
    db = ServiceRest(str(settings.SUPABASE_URL), settings.SUPABASE_SECRET_KEY.get_secret_value())
    since = (datetime.now(UTC) - timedelta(hours=args.hours)).isoformat()
    rows = await db.select_all("provider_usage", {"select": COLUMNS, "created_at": f"gte.{since}",
                                                  "order": "created_at.asc,id.asc"})
    out = summarise(rows, args.hours)
    if args.json:
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return 0
    if not out["answers"]:
        print(f"No assistant answers in the last {args.hours} hours ({len(rows)} usage rows).")
        return 0
    print(f"Answers in the last {args.hours} hours: {out['answers']} ({out['answers_per_hour']} an hour over the whole "
          f"time, {out['answers_per_active_hour']} in the {out['active_hours']} hours with questions)")
    print(f"Busiest hour (UTC): {out['busiest_hour']['hour_utc']}:00 with {out['busiest_hour']['answers']}")
    for title, part in (("Written by", out["written_by"]), ("Free limit reached", out["limit_reached"]),
                        ("Tokens", out["tokens_by_provider"])):
        print(f"{title}: " + (", ".join(f"{k} {v}" for k, v in part.items()) or "none"))
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hours", type=int, default=24)
    parser.add_argument("--json", action="store_true")
    raise SystemExit(asyncio.run(main(parser.parse_args())))
