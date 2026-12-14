"""Runs the student's Python one line at a time and notes what changed (Nexora Labs, 17R).

This file runs inside Pyodide, in a Web Worker in the student's own browser. It only ever runs text the student typed.
It is tested with the real Pyodide in src/tests/labs-code.test.ts.
"""

import ast
import io
import json
import reprlib
import sys

NAME = "<student>"
MAX_OUTPUT = 20_000

_short = reprlib.Repr()
_short.maxstring = _short.maxother = _short.maxlong = 80
_short.maxlist = _short.maxtuple = _short.maxset = _short.maxdict = _short.maxdeque = 12


class _Enough(BaseException):
    """Too many steps: stop the program, keep what was seen. Not an Exception, so `except Exception` cannot eat it."""


class _Output(io.StringIO):
    def write(self, text):
        if self.tell() + len(text) > MAX_OUTPUT:
            raise _Enough("output")
        return super().write(text)


def _show(value):
    if callable(value) and hasattr(value, "__name__"):
        return f"{'class' if isinstance(value, type) else 'function'} {value.__name__}"
    try:
        return _short.repr(value)
    except _Enough:
        raise
    except Exception as exc:  # a broken __repr__ in the student's own class
        return f"({type(exc).__name__} in __repr__)"


def _names(frame, hidden):
    module = type(sys)
    return [[k, _show(v)] for k, v in frame.f_locals.items()
            if not k.startswith("__") and not isinstance(v, module) and k not in hidden][:40]


def trace(source, typed_input="", max_steps=1000):
    """The program's steps as JSON: {steps, output, error, stopped}. Each step is the moment BEFORE its line runs, or a
    function giving back its value."""
    steps = []
    out = _Output()
    lines = iter(typed_input.split("\n")) if typed_input else iter(())

    def read(prompt=""):
        out.write(str(prompt))
        try:
            text = next(lines)
        except StopIteration:
            raise EOFError("input() needs another line. Type it in the input box.") from None
        out.write(text + "\n")
        return text

    def note(frame, event, value=None):
        if len(steps) >= max_steps:
            raise _Enough("steps")
        stack, at = [], frame
        while at is not None:
            if at.f_code.co_filename == NAME:
                stack.append("main" if at.f_code.co_name == "<module>" else at.f_code.co_name)
            at = at.f_back
        step = {"line": frame.f_lineno, "event": event, "names": _names(frame, ("input",)), "stack": stack[::-1],
                "printed": out.tell()}
        if event == "return":
            step["value"] = _show(value)
        steps.append(step)

    def watch(frame, event, arg):
        if frame.f_code.co_filename != NAME:
            return None
        if event == "line":
            note(frame, "line")
        elif event == "return" and frame.f_code.co_name != "<module>":
            note(frame, "return", arg)
        elif event == "return":
            note(frame, "end")
        return watch

    error, stopped = None, None
    old = sys.stdout, sys.stderr
    sys.stdout = sys.stderr = out
    try:
        code = compile(ast.parse(source, NAME), NAME, "exec")
        sys.settrace(watch)
        try:
            exec(code, {"__name__": "__main__", "input": read})  # noqa: S102 - the student's own code, in their browser
        finally:
            sys.settrace(None)
    except _Enough as exc:
        stopped = str(exc)
    except SystemExit:
        pass
    except BaseException as exc:
        line = getattr(exc, "lineno", None)
        at = exc.__traceback__
        while at is not None:
            if at.tb_frame.f_code.co_filename == NAME:
                line = at.tb_lineno
            at = at.tb_next
        text = exc.msg if isinstance(exc, SyntaxError) else str(exc)
        error = {"type": type(exc).__name__, "message": text[:500], "line": line}
    finally:
        sys.settrace(None)
        sys.stdout, sys.stderr = old
    return json.dumps({"steps": steps, "output": out.getvalue(), "error": error, "stopped": stopped})
