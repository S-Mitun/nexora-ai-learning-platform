"""LabSpec (17R): the only thing the AI may write for a lab. It is data, never code.

A spec of kind "model" describes a small calculation: parameters with units and ranges, outputs and graph lines written
in the safe maths language (`app.labs.expr`), step cards and a diagram. A spec of kind "process" has no calculation
(a cell dividing, a bill becoming a law): only a diagram and steps from the student's pages. The page says plainly that
such a topic has no simulation.

`check_numbers` computes everything before a spec is used: the formulas must give real numbers over the whole range of
the sliders, and every worked example copied from a page must come out the same in our engine.

The same rules are written in TypeScript in `frontend/src/features/labs/engine/spec.ts`; both run the cases in
`frontend/src/features/labs/engine/specCases.json`.
"""

from __future__ import annotations

import itertools
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError, model_validator

from app.labs import expr

Level = Literal["easy", "moderate", "difficult", "advanced"]
Key = Annotated[str, StringConstraints(pattern=r"^[A-Za-z][A-Za-z0-9_]{0,11}$")]
Unit = Annotated[str, StringConstraints(max_length=16)]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Line = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=300)]
Formula = Annotated[str, StringConstraints(min_length=1, max_length=expr.MAX_LENGTH)]
Ref = Annotated[str, StringConstraints(pattern=r"^S[0-9]{1,2}$")]
NodeId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_]{1,20}$")]
Number = Annotated[float, Field(strict=True, allow_inf_nan=False, ge=-1e12, le=1e12)]
MAX_STEPS = 2000  # slider stops
AGREES = 0.02  # a worked example on a page is rounded: within 2 percent is the same number


class _Part(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Param(_Part):
    key: Key
    label: Label
    unit: Unit = ""
    min: Number
    max: Number
    step: Number
    default: Number

    @model_validator(mode="after")
    def _range(self) -> Param:
        if not self.min < self.max:
            raise ValueError("the smallest value must be below the largest")
        if not 0 < self.step <= self.max - self.min or (self.max - self.min) / self.step > MAX_STEPS:
            raise ValueError("the step does not fit the range")
        if not self.min <= self.default <= self.max:
            raise ValueError("the starting value is outside the range")
        return self


class Output(_Part):
    key: Key
    label: Label
    unit: Unit = ""
    expr: Formula
    cite: Ref | None = None


class Axis(_Part):
    key: Key
    label: Label
    unit: Unit = ""
    start: Formula
    end: Formula


class Series(_Part):
    label: Label
    expr: Formula


class Plot(_Part):
    """One graph with one vertical axis (never two scales)."""
    x: Axis
    y_label: Label
    y_unit: Unit = ""
    series: list[Series] = Field(min_length=1, max_length=4)


class Step(_Part):
    title: Label
    text: Line
    cite: Ref | None = None
    nodes: list[NodeId] = Field(default_factory=list, max_length=6)  # the parts of the diagram this step lights up
    output: Key | None = None  # the output this step works out


class Box(_Part):
    id: NodeId
    label: Label


class Arrow(_Part):
    source: NodeId
    target: NodeId
    label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] = ""


class Diagram(_Part):
    kind: Literal["flow", "cycle", "layers", "tree", "sequence"]
    nodes: list[Box] = Field(min_length=2, max_length=14)
    edges: list[Arrow] = Field(default_factory=list, max_length=24)

    @model_validator(mode="after")
    def _linked(self) -> Diagram:
        ids = [n.id for n in self.nodes]
        if len(set(ids)) != len(ids):
            raise ValueError("two parts of the diagram have the same id")
        if any(e.source not in ids or e.target not in ids for e in self.edges):
            raise ValueError("an arrow points to a part that is not there")
        return self


class Example(_Part):
    """A worked example copied from a page: our engine must get the same number."""
    values: dict[Key, Number] = Field(min_length=1, max_length=8)
    output: Key
    expected: Number
    cite: Ref | None = None


class Question(_Part):
    """Predict first: what happens to `output` when `param` goes from one value to another. No answer is written here:
    the engine computes it."""
    param: Key
    start: Number
    end: Number
    output: Key

    @model_validator(mode="after")
    def _changes(self) -> Question:
        if self.start == self.end:
            raise ValueError("the prediction changes nothing")
        return self


class LabSpec(_Part):
    version: Literal[1] = 1
    kind: Literal["model", "process"]
    title: Label
    level: Level
    learn: list[Line] = Field(min_length=1, max_length=4)
    observe: list[Line] = Field(min_length=1, max_length=5)
    assumptions: list[Line] = Field(default_factory=list, max_length=4)
    params: list[Param] = Field(default_factory=list, max_length=6)
    outputs: list[Output] = Field(default_factory=list, max_length=6)
    plot: Plot | None = None
    steps: list[Step] = Field(min_length=2, max_length=10)
    diagram: Diagram | None = None
    examples: list[Example] = Field(default_factory=list, max_length=3)
    predict: list[Question] = Field(default_factory=list, max_length=4)

    @model_validator(mode="after")
    def _fits_together(self) -> LabSpec:
        if self.kind == "process":
            if self.params or self.outputs or self.plot or self.examples or self.predict:
                raise ValueError("a process has no calculation")
            if self.diagram is None:
                raise ValueError("a process needs a diagram")
        elif not self.params or not self.outputs:
            raise ValueError("a model needs parameters and outputs")
        keys = [p.key for p in self.params] + [o.key for o in self.outputs] + ([self.plot.x.key] if self.plot else [])
        if len(set(keys)) != len(keys):
            raise ValueError("two things have the same short name")
        for key in keys:
            if key in expr.RESERVED:
                raise ValueError(f"{key} already means something in the maths language")
        known = {p.key for p in self.params}
        for o in self.outputs:
            _uses(o.expr, known)
            known = known | {o.key}
        if self.plot:
            _uses(self.plot.x.start, known)
            _uses(self.plot.x.end, known)
            for s in self.plot.series:
                _uses(s.expr, known | {self.plot.x.key})
        params = {p.key: p for p in self.params}
        outputs = {o.key for o in self.outputs}
        for e in self.examples:
            if set(e.values) - set(params) or e.output not in outputs:
                raise ValueError("an example names something that is not in the lab")
        for q in self.predict:
            p = params.get(q.param)
            if p is None or q.output not in outputs:
                raise ValueError("a prediction names something that is not in the lab")
            if not (p.min <= q.start <= p.max and p.min <= q.end <= p.max):
                raise ValueError("a prediction leaves the range")
        boxes = {n.id for n in self.diagram.nodes} if self.diagram else set()
        for s in self.steps:
            if set(s.nodes) - boxes:
                raise ValueError("a step lights up a part that is not in the diagram")
            if s.output is not None and s.output not in outputs:
                raise ValueError("a step names an output that is not in the lab")
        return self


def _uses(text: str, known: set[str]) -> None:
    try:
        tree = expr.parse(text)
    except expr.ExprError as exc:
        raise ValueError(f"formula not understood ({exc.code})") from exc
    unknown = expr.names(tree) - known
    if unknown:
        raise ValueError(f"formula uses {sorted(unknown)[0]}, which is not in the lab")


class SpecError(ValueError):
    """The spec cannot be used; the message says why in plain words."""


def read(raw: Any) -> LabSpec:
    """Raw JSON to a LabSpec, or SpecError with the first problem."""
    try:
        return LabSpec.model_validate(raw)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(x) for x in first["loc"])
        message = str(first["msg"]).removeprefix("Value error, ")
        raise SpecError(f"{where}: {message}" if where else message) from exc


def compute(spec: LabSpec, values: dict[str, float]) -> dict[str, float]:
    """Every output for these parameter values (missing ones take their starting value). Raises ExprError."""
    env = {p.key: float(values.get(p.key, p.default)) for p in spec.params}
    for o in spec.outputs:
        env[o.key] = expr.calculate(o.expr, env)
    return {o.key: env[o.key] for o in spec.outputs}


def _settings(spec: LabSpec) -> list[dict[str, float]]:
    """Parameter settings to try: the starting values, each parameter at both ends and in the middle, and every corner
    (6 parameters make 64 corners)."""
    base = {p.key: p.default for p in spec.params}
    out = [base]
    for p in spec.params:
        out += [{**base, p.key: p.min}, {**base, p.key: p.max}, {**base, p.key: (p.min + p.max) / 2}]
    for ends in itertools.product(*((p.min, p.max) for p in spec.params)):
        out.append({p.key: v for p, v in zip(spec.params, ends, strict=True)})
    return out


def agrees(got: float, expected: float, share: float = AGREES) -> bool:
    return abs(got - expected) <= max(share * abs(expected), 1e-9)


def check_numbers(spec: LabSpec) -> None:
    """Compute the whole lab in our engine. SpecError when a formula breaks inside the sliders' range, an output never
    changes, the graph is empty, or a worked example from a page does not come out."""
    if spec.kind != "model":
        return
    seen: dict[str, set[float]] = {o.key: set() for o in spec.outputs}
    for values in _settings(spec):
        try:
            for key, value in compute(spec, values).items():
                seen[key].add(value)
        except expr.ExprError as exc:
            raise SpecError(f"a formula gives no value inside the range ({exc.code})") from exc
    for o in spec.outputs:
        if direction(min(seen[o.key]), max(seen[o.key])) == "same":
            raise SpecError(f"{o.label} never changes")
    if spec.plot:
        _check_plot(spec, spec.plot)
    for e in spec.examples:
        try:
            got = compute(spec, dict(e.values))[e.output]
        except expr.ExprError as exc:
            raise SpecError(f"a worked example gives no value ({exc.code})") from exc
        if not agrees(got, e.expected):
            raise SpecError(f"the formula gives {got:.4g} where the page says {e.expected:.4g}")


def _check_plot(spec: LabSpec, plot: Plot) -> None:
    env = {p.key: p.default for p in spec.params}
    env |= compute(spec, env)
    try:
        start, end = expr.calculate(plot.x.start, env), expr.calculate(plot.x.end, env)
    except expr.ExprError as exc:
        raise SpecError(f"the graph has no range ({exc.code})") from exc
    if not start < end:
        raise SpecError("the graph has no range")
    for s in plot.series:
        tree = expr.parse(s.expr)
        good = 0
        for i in range(41):
            try:
                expr.evaluate(tree, {**env, plot.x.key: start + (end - start) * i / 40})
                good += 1
            except expr.ExprError:
                continue
        if good < 33:  # a gap or two is honest (1/x at 0); mostly empty is a wrong formula
            raise SpecError(f"the line {s.label} is mostly empty")


def truth(spec: LabSpec, question: Question, settings: dict[str, float] | None = None) -> dict[str, Any]:
    """What really happens in a prediction, computed here: {before, after, change: up | down | same}. `settings` are the
    other parameters (their starting values when not given)."""
    others = {p.key: p.default for p in spec.params} | (settings or {})
    before = compute(spec, {**others, question.param: question.start})[question.output]
    after = compute(spec, {**others, question.param: question.end})[question.output]
    return {"before": before, "after": after, "change": direction(before, after)}


def direction(before: float, after: float) -> str:
    if abs(after - before) <= 1e-9 * max(abs(before), abs(after), 1e-300):
        return "same"
    return "up" if after > before else "down"
