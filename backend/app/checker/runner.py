"""Runs the step checker with a time limit (25R): a helper process that is ended when a step takes too long."""

from __future__ import annotations

import json
import logging
import os
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

logger = logging.getLogger("nexora.checker")

BACKEND = Path(__file__).resolve().parents[2]
STEP_SECONDS = 6.0  # for one step
TOTAL_SECONDS = 25.0  # for a whole derivation
START_SECONDS = 60.0  # loading SymPy on a busy computer
IDLE_SECONDS = 300.0  # the helper stops after this, to give its memory back
MODULE = "app.checker.worker"


class Busy(RuntimeError):
    """Other students' work is in front, or the helper could not start."""


class Runner:
    def __init__(self, module: str = MODULE) -> None:
        self.module = module
        self.lock = threading.Lock()
        self.process: subprocess.Popen[str] | None = None
        self.idle: threading.Timer | None = None

    def _start(self) -> subprocess.Popen[str]:
        if self.process is not None and self.process.poll() is None:
            return self.process
        # only what a Python process needs to start: no keys from the server's environment
        env = {k: v for k, v in os.environ.items() if k.upper() in ("SYSTEMROOT", "PATH", "TEMP", "TMP", "HOME",
                                                                    "LANG", "LD_LIBRARY_PATH")}
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        self.process = subprocess.Popen(
            [sys.executable, "-X", "utf8", "-m", self.module], cwd=BACKEND, env=env, text=True, encoding="utf-8",
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=flags)
        if not (self._read(START_SECONDS) or {}).get("ready"):
            self.stop()
            raise Busy("the algebra helper did not start")
        return self.process

    def _read(self, seconds: float) -> dict[str, Any] | None:
        """One reply, or None when it took too long (the process is ended)."""
        process = self.process
        assert process is not None and process.stdout is not None
        limit = threading.Timer(seconds, process.kill)
        limit.start()
        try:
            line = process.stdout.readline()
        finally:
            limit.cancel()
        try:
            return json.loads(line) if line else None
        except ValueError:
            return None

    def stop(self) -> None:
        process, self.process = self.process, None
        if process is None:
            return
        process.kill()
        for pipe in (process.stdin, process.stdout):
            try:
                if pipe:
                    pipe.close()
            except OSError:
                pass
        process.wait(timeout=10)

    def _stop_when_idle(self) -> None:
        if self.lock.acquire(blocking=False):
            try:
                self.stop()
            finally:
                self.lock.release()

    def ask(self, job: dict[str, Any], seconds: float) -> dict[str, Any]:
        """The result of one step; {"result": "unsure", "reason": "time"} when the time ran out."""
        process = self._start()
        assert process.stdin is not None
        try:
            process.stdin.write(json.dumps(job) + "\n")
            process.stdin.flush()
            got = self._read(seconds)
        except OSError:
            got = None
        if got is None:
            self.stop()
            return {"result": "unsure", "reason": "time"}
        return got

    def derivation(self, count: int, job: dict[str, Any], *, step: float = STEP_SECONDS,
                   total: float = TOTAL_SECONDS) -> list[dict[str, Any]]:
        """Every line after the first, one by one. After a line that fails (or is rounded) the next lines are checked
        against that line, so one slip is not reported again and again."""
        if not self.lock.acquire(timeout=20):
            raise Busy("the checker is busy")
        try:
            if self.idle:
                self.idle.cancel()
            end = None
            since, out = 0, [{"result": "start"}]
            for i in range(1, count):
                self._start()
                end = end or time.monotonic() + total  # the loading time is not the student's
                left = end - time.monotonic()
                got = self.ask({**job, "index": i, "since": since}, min(step, left)) if left > 0.2 \
                    else {"result": "unsure", "reason": "time"}
                if got["result"] == "fails" or got.get("note") == "rounded":
                    since = i
                out.append(got)
            return out
        finally:
            self.idle = threading.Timer(IDLE_SECONDS, self._stop_when_idle)
            self.idle.daemon = True
            self.idle.start()
            self.lock.release()


runner = Runner()


def check_lines(texts: list[str], givens: list[str], assume: dict[str, str], words: dict[str, str]) -> dict[str, Any]:
    """{lines: [{no, text, read, result, ...}], names, all_follow} for one derivation."""
    from app.checker import maths, steps

    lines = steps.read_lines(texts, words)[: steps.MAX_LINES]
    given = steps.read_lines(givens, words)
    if not lines:
        return {"lines": [], "givens": [], "names": [], "all_follow": False}

    def seen(line: steps.Line) -> str | None:
        if line.error:
            return None
        if not line.sides:
            return ("= " if line.claim else "") + maths.show(line.claim[1] if line.claim else line.value)
        sign = " ≈ " if line.approx else " = "
        if line.claim:
            return f"={sign[1:] if line.approx else ' '}{maths.show(line.claim[1])}".replace("=≈", "≈")
        return " or ".join(f"{maths.show(a)}{sign}{maths.show(b)}" for a, b in line.sides)

    if any(not ln.error for ln in lines[1:]):
        results = runner.derivation(len(lines), {"lines": texts, "givens": givens, "assume": assume, "words": words})
    else:
        results = [{"result": "start"}, *({"result": "unsure", "reason": "unreadable"} for _ in lines[1:])]
    out: list[dict[str, Any]] = []
    told: list[dict[str, str]] = []
    for line, got in zip(lines, results, strict=True):
        if line.error:
            got = {"result": "unsure", "reason": "unreadable", "code": line.error[0], "detail": line.error[1]}
        above = {c["text"] for c in told if c["kind"] == "positive"}
        fresh = [c for c in got.get("conditions", []) if c not in told and c["text"] not in above]  # told once
        told += fresh
        row = {"no": line.no, "text": line.text, "read": seen(line), **got, "conditions": fresh}
        if out and out[-1]["no"] == line.no:  # a = b = c typed on one line: one result for the line
            row = _joined(out.pop(), row)
        out.append(row)
    checked = [r for r in out if r["result"] != "start"]
    return {
        "lines": out, "names": steps.step_names([*given, *lines]),
        "givens": [{"no": g.no, "text": g.text, "read": seen(g), "code": g.error[0] if g.error else None
                    if g.sides else "not_equation", "detail": g.error[1] if g.error else None} for g in given],
        "all_follow": bool(checked) and all(r["result"] == "follows" for r in checked),
    }


_WORST = {"fails": 0, "unsure": 1, "follows": 2, "start": 3}


def _joined(a: dict[str, Any], b: dict[str, Any]) -> dict[str, Any]:
    worst = a if _WORST[a["result"]] <= _WORST[b["result"]] else b
    return {**worst, "read": f"{a['read']} {b['read']}" if a["read"] and b["read"] else None,
            "conditions": a["conditions"] + b["conditions"]}
