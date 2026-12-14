"""The process that does the algebra (25R): one JSON line in, one JSON line out. Started and stopped by `runner`.

Algebra can run away (a simplification that never ends), and a thread cannot be stopped, so it runs in a process of its
own that the runner can end. It holds no keys and no student data beyond the lines of one step.
"""

from __future__ import annotations

import json
import sys


def main() -> None:
    from app.checker import steps  # SymPy is loaded here, once

    print(json.dumps({"ready": True}), flush=True)
    for line in sys.stdin:
        try:
            out = steps.run(json.loads(line))
        except Exception as exc:  # noqa: BLE001 - whatever breaks inside the algebra is "could not verify"
            out = {"result": "unsure", "reason": "error", "detail": type(exc).__name__}
        print(json.dumps(out), flush=True)


if __name__ == "__main__":
    main()
