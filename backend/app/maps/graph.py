"""Concept graphs (19R): pure functions over nodes and edges. No database, no AI.

A node: {id, label, type: subject | unit | topic | concept | paper | own, ref_id, origin: syllabus | phrase | ai |
         mine | research, note, url, x, y, evidence: [...]}
An edge: {id, source, target, kind, origin: syllabus | phrase | ai | mine, confidence, evidence: [...]}
How to read an edge: "source <kind> target", e.g. "Stack example of Linear list", and for a prerequisite "learn source
before target".

Evidence (on every node and edge with origin ai or phrase): {chunk_ids, quote, material_id, title, page_from, page_to}
or, for an open reference, {url, title, license, quote, chunk_ids}. The quote was found word for word in that passage.
"""

from __future__ import annotations

import hashlib
import math
import re
from collections import defaultdict
from typing import Any

from app.documents import nlp
from app.practice import questions as qs

KINDS = ("prerequisite", "part_of", "example_of", "contrasts_with", "related", "comes_up_in", "research")
NODE_TYPES = ("subject", "unit", "topic", "concept", "paper", "own")
ORIGINS = ("syllabus", "phrase", "ai", "mine", "research")
MAX_NODES = 300
MAX_EDGES = 800

# How much each level shows (docs/MASTER_PLAN_01R-24R.md, the level table): Easy the core ideas, Moderate the course
# map, Difficult the full graph with what to learn first, Advanced also research links.
LEVEL_SHAPE: dict[str, dict[str, Any]] = {
    "easy": {"concepts": 8, "phrases": 4, "kinds": {"part_of", "example_of", "comes_up_in"}, "subtopics": False},
    "moderate": {"concepts": 16, "phrases": 8,
                 "kinds": {"part_of", "example_of", "contrasts_with", "related", "comes_up_in"}, "subtopics": True},
    "difficult": {"concepts": 28, "phrases": 10, "kinds": set(KINDS) - {"research"}, "subtopics": True},
    "advanced": {"concepts": 28, "phrases": 10, "kinds": set(KINDS), "subtopics": True},
}
# Words that appear in topic titles of every subject: sharing them says nothing about what to learn first.
GENERIC = frozenset(
    "introduction introductory basic fundamental overview concept type application method technique system analysis "
    "theory principle definition example study case need general various different simple advanced modern problem "
    "property operation use model process design structure function representation implementation classification "
    "characteristic feature part unit module chapter topic number form approach working importance objective history "
    "scope role based using".split())


def fold(word: str) -> str:
    """"stacks" = "stack", "queries" = "query": enough to compare names, not a full stemmer."""
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 4 and word.endswith(("sses", "xes", "zes", "ches", "shes")):
        return word[:-2]
    if len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us", "is")):
        return word[:-1]
    return word


def name_words(text: Any) -> list[str]:
    return [fold(w) for w in qs.words(text)]


def key(label: Any) -> str:
    """Two labels with the same key are the same idea: "The Stacks" = "stack"."""
    return " ".join(name_words(label)) or qs.norm(label) or str(label or "").strip().lower()


def concept_id(label: str) -> str:
    return "c-" + hashlib.sha1(key(label).encode()).hexdigest()[:12]  # noqa: S324 - a short stable id, not security


def edge_id(source: str, target: str, kind: str) -> str:
    return "e-" + hashlib.sha1(f"{source}|{target}|{kind}".encode()).hexdigest()[:12]  # noqa: S324


def make_node(label: str, kind: str, origin: str, *, node_id: str | None = None, **more: Any) -> dict[str, Any]:
    return {"id": node_id or concept_id(label), "label": " ".join(label.split())[:200], "type": kind,
            "origin": origin, **more}


def make_edge(source: str, target: str, kind: str, origin: str, **more: Any) -> dict[str, Any]:
    return {"id": edge_id(source, target, kind), "source": source, "target": target, "kind": kind, "origin": origin,
            **more}


# ----------------------------------------------------------------- the syllabus part (07R)
def syllabus_part(*, scope: str, subject: dict[str, Any], units: list[dict[str, Any]], topics: list[dict[str, Any]],
                  unit_id: str | None, topic_id: str | None, level: str,
                  ) -> tuple[list[dict[str, Any]], list[dict[str, Any]], str]:
    """Nodes and "part of" edges exactly as the student's syllabus has them → (nodes, edges, root id)."""
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    with_subtopics = LEVEL_SHAPE[level]["subtopics"]

    def topic_node(t: dict[str, Any]) -> None:
        nodes.append(make_node(t["title"], "topic", "syllabus", node_id=f"t-{t['id']}", ref_id=t["id"]))

    if scope == "topic":
        topic = next((t for t in topics if t["id"] == topic_id), None)
        if topic is None:
            return [], [], ""
        topic_node(topic)
        for sub in topics:
            if sub.get("parent_id") == topic_id:
                topic_node(sub)
                edges.append(make_edge(f"t-{sub['id']}", f"t-{topic_id}", "part_of", "syllabus"))
        return nodes, edges, f"t-{topic_id}"

    chosen = [u for u in units if scope == "subject" or u["id"] == unit_id]
    root = f"s-{subject['id']}" if scope == "subject" else f"u-{unit_id}"
    if scope == "subject":
        nodes.append(make_node(subject["name"], "subject", "syllabus", node_id=root, ref_id=subject["id"]))
    for u in chosen:
        nodes.append(make_node(u["title"], "unit", "syllabus", node_id=f"u-{u['id']}", ref_id=u["id"],
                               number=u.get("number")))
        if scope == "subject":
            edges.append(make_edge(f"u-{u['id']}", root, "part_of", "syllabus"))
        for t in topics:
            if t.get("unit_id") != u["id"] or len(nodes) >= MAX_NODES - 60:
                continue
            if t.get("parent_id"):
                if scope == "subject" or not with_subtopics:
                    continue  # a whole subject with every subtopic cannot be read
                topic_node(t)
                edges.append(make_edge(f"t-{t['id']}", f"t-{t['parent_id']}", "part_of", "syllabus"))
            else:
                topic_node(t)
                edges.append(make_edge(f"t-{t['id']}", f"u-{u['id']}", "part_of", "syllabus"))
    known = {n["id"] for n in nodes}
    return nodes, [e for e in edges if e["source"] in known and e["target"] in known], root


# ----------------------------------------------------------------- key phrases (09R) with the sentence that has them
_SENTENCE = re.compile(r"(?<=[.!?])\s+|\n+")
QUOTE_WORDS = 34


def quote_for(phrase: str, text: str) -> str | None:
    """The sentence of `text` that contains the phrase (shortened to the words around it), or None."""
    want = qs.norm(phrase)
    if not want:
        return None
    for sentence in _SENTENCE.split(text):
        if f" {want} " not in f" {qs.norm(sentence)} ":
            continue
        words = sentence.split()
        if len(words) < 5:
            continue
        if len(words) > QUOTE_WORDS:
            first = want.split()[0]
            at = next((i for i, w in enumerate(words) if first in qs.norm(w).split()), 0)
            start = max(0, min(at - QUOTE_WORDS // 2, len(words) - QUOTE_WORDS))
            words = words[start: start + QUOTE_WORDS]
        quote = " ".join(words)
        if f" {want} " in f" {qs.norm(quote)} " and qs.quoted_in(quote, text):
            return quote
    return None


def evidence_of(source: dict[str, Any], quote: str) -> dict[str, Any]:
    """What the app shows, and what is checked again when a map is saved."""
    base = {"quote": " ".join(quote.split())[:600], "chunk_ids": list(source.get("chunk_ids") or [])[:8],
            "title": source.get("title")}
    if source.get("kind") in ("open", "web"):
        return {**base, "url": source.get("url"), "license": source.get("license")}
    return {**base, "material_id": source.get("material_id"), "page_from": source.get("page_from"),
            "page_to": source.get("page_to")}


def key_phrases(sources: list[dict[str, Any]], known: set[str], limit: int) -> list[dict[str, Any]]:
    """The key phrases of the passages that are not already in the map: [{label, source, quote}]."""
    if not sources or limit <= 0:
        return []
    per_page, whole = nlp.keyphrases({i: s["text"] for i, s in enumerate(sources)}, per_page=6, per_doc=limit * 3)
    ranked = list(dict.fromkeys([*whole, *(p for phrases in per_page.values() for p in phrases if " " in p)]))
    out: list[dict[str, Any]] = []
    seen = set(known)
    for phrase in ranked:
        if len(out) >= limit:
            break
        k = key(phrase)
        if not k or k in seen or all(w in GENERIC for w in k.split()):
            continue
        for s in sources:
            quote = quote_for(phrase, s["text"])
            if quote:
                seen.add(k)
                out.append({"label": phrase, "source": s, "quote": quote})
                break
    return out


# ----------------------------------------------------------------- putting a graph together
def confidence_rank(value: str | None) -> int:
    return {"high": 3, "medium": 2, "low": 1}.get(value or "", 0)


def connected(nodes: Any, edges: Any, root: str) -> set[str]:
    near: dict[str, set[str]] = defaultdict(set)
    for e in edges:
        near[e["source"]].add(e["target"])
        near[e["target"]].add(e["source"])
    seen, queue = {root}, [root]
    while queue:
        for n in near[queue.pop()]:
            if n not in seen and n in nodes:
                seen.add(n)
                queue.append(n)
    return seen


def assemble(base_nodes: list[dict[str, Any]], base_edges: list[dict[str, Any]], root: str, *,
             relations: list[dict[str, Any]], phrases: list[dict[str, Any]], level: str,
             topic_of_chunk: dict[str, str] | None = None) -> dict[str, Any]:
    """The syllabus part + checked relations + key phrases → {nodes, edges}. Every added concept is joined to the map:
    when no relation ties it to the syllabus, by "comes up in" to the topic its passage belongs to."""
    shape = LEVEL_SHAPE[level]
    nodes = {n["id"]: dict(n) for n in base_nodes}
    edges = {e["id"]: dict(e) for e in base_edges}
    by_key = {key(n["label"]): n["id"] for n in base_nodes}
    concepts = 0

    def add(label: str, origin: str, evidence: dict[str, Any]) -> str | None:
        nonlocal concepts
        found = by_key.get(key(label))
        if found:
            return found
        if concepts >= shape["concepts"] or len(nodes) >= MAX_NODES:
            return None
        node = make_node(label, "concept", origin, evidence=[evidence])
        nodes[node["id"]] = node
        by_key[key(label)] = node["id"]
        concepts += 1
        return node["id"]

    def place(evidence: dict[str, Any]) -> str:
        for c in evidence.get("chunk_ids") or []:
            topic = (topic_of_chunk or {}).get(c)
            if topic and f"t-{topic}" in nodes:
                return f"t-{topic}"
        return root

    def link(e: dict[str, Any]) -> None:
        old = edges.get(e["id"])
        if old is None:
            if len(edges) < MAX_EDGES:
                edges[e["id"]] = e
        elif old["origin"] == "ai" and len(old.get("evidence") or []) < 3:
            old["evidence"] = [*(old.get("evidence") or []), *e["evidence"]]

    for r in sorted(relations, key=lambda r: -confidence_rank(r.get("confidence"))):
        if r["kind"] not in shape["kinds"]:
            continue
        a, b = add(r["from"], "ai", r["evidence"]), add(r["to"], "ai", r["evidence"])
        if a and b and a != b:
            link(make_edge(a, b, r["kind"], "ai", confidence=r["confidence"], evidence=[r["evidence"]]))
    for p in phrases[: shape["phrases"]]:
        evidence = evidence_of(p["source"], p["quote"])
        node = add(p["label"], "phrase", evidence)
        if node and nodes[node]["origin"] == "phrase":
            link(make_edge(node, place(evidence), "comes_up_in", "phrase", evidence=[evidence]))
    # anything the relations left apart from the syllabus is joined to the topic whose pages mention it
    joined = connected(nodes, edges.values(), root)
    for node_id, node in nodes.items():
        if node_id in joined or not node.get("evidence"):
            continue
        link(make_edge(node_id, place(node["evidence"][0]), "comes_up_in", "phrase", evidence=node["evidence"][:1]))
        joined |= connected(nodes, edges.values(), root)
    kept, _ = acyclic([e for e in edges.values() if e["kind"] == "prerequisite"])
    return {"nodes": list(nodes.values()), "edges": [e for e in edges.values() if e["kind"] != "prerequisite"] + kept}


# ----------------------------------------------------------------- what to learn first
def acyclic(edges: list[dict[str, Any]], *, start: str = "source",
            end: str = "target") -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Keep the strongest edges that form no circle ("A before B before A" cannot be followed) → (kept, left out)."""
    def strength(e: dict[str, Any]) -> tuple[int, int]:
        return (0 if e.get("status") == "confirmed" else 1, -confidence_rank(e.get("confidence")))

    after: dict[str, set[str]] = defaultdict(set)
    kept: list[dict[str, Any]] = []
    left: list[dict[str, Any]] = []
    for e in sorted(edges, key=strength):
        a, b = e[start], e[end]
        seen, queue = {b}, [b]
        while queue and a not in seen:
            for n in after[queue.pop()]:
                if n not in seen:
                    seen.add(n)
                    queue.append(n)
        if a in seen:
            left.append(e)
        else:
            after[a].add(b)
            kept.append(e)
    return kept, left


def sequence(units: list[dict[str, Any]], topics: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Top-level topics in syllabus order, each with its subtopic titles."""
    by_unit: dict[str, list[dict[str, Any]]] = defaultdict(list)
    subs: dict[str, list[str]] = defaultdict(list)
    for t in topics:
        if t.get("parent_id"):
            subs[t["parent_id"]].append(t["title"])
        else:
            by_unit[t["unit_id"]].append(t)
    out = []
    for u in sorted(units, key=lambda u: u.get("position") or 0):
        for t in sorted(by_unit.get(u["id"], []), key=lambda t: t.get("position") or 0):
            out.append({**t, "unit_number": u.get("number"), "unit_title": u.get("title"),
                        "subtopics": subs.get(t["id"], [])})
    return out


MAX_SHARED = 2  # earlier topics suggested per topic from shared words


def order_prerequisites(ordered: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Prerequisites that follow from the syllabus alone (no AI), each with an honest confidence:
    - shared_words (medium): an earlier topic whose own name comes back in a later topic's title or subtopics;
    - order (low): the topic just before it in the same unit. A guess from the order, shown as one."""
    words = [set(name_words(t["title"])) - GENERIC for t in ordered]
    full = [w | (set(name_words(" ".join(t.get("subtopics") or []))) - GENERIC)
            for t, w in zip(ordered, words, strict=True)]
    out: list[dict[str, Any]] = []
    for i, t in enumerate(ordered):
        mine: list[str] = []
        for j in range(i - 1, -1, -1):
            if len(mine) == MAX_SHARED:
                break
            if words[j] and words[j] < full[i]:
                mine.append(ordered[j]["id"])
                out.append({"topic_id": t["id"], "needs_topic_id": ordered[j]["id"], "basis": "shared_words",
                            "confidence": "medium", "shared": " ".join(sorted(words[j]))[:200], "evidence": [],
                            "status": "suggested"})
        before = ordered[i - 1] if i else None
        if before and before["unit_id"] == t["unit_id"] and before["id"] not in mine:
            out.append({"topic_id": t["id"], "needs_topic_id": before["id"], "basis": "order", "confidence": "low",
                        "shared": None, "evidence": [], "status": "suggested"})
    return out


def merge_prerequisites(stored: list[dict[str, Any]], computed: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The student's decisions and quoted evidence first; a pair from the syllabus is added only when neither it nor
    its opposite has been decided or quoted."""
    by_pair = {(e["topic_id"], e["needs_topic_id"]): e for e in stored}
    out = list(stored)
    for e in computed:
        pair = (e["topic_id"], e["needs_topic_id"])
        opposite = by_pair.get((pair[1], pair[0]))
        if pair in by_pair or (opposite is not None and opposite["status"] != "removed"):
            continue
        out.append(e)
    return out


def usable(edges: list[dict[str, Any]], *, minimum: str = "medium") -> list[dict[str, Any]]:
    """Edges a plan must follow: confirmed by the student, or suggested with at least `minimum` confidence; no circles.
    (The low ones are plain syllabus order, which every plan follows anyway.)"""
    floor = confidence_rank(minimum)
    good = [e for e in edges if e["status"] == "confirmed"
            or (e["status"] == "suggested" and confidence_rank(e["confidence"]) >= floor)]
    return acyclic(good, start="needs_topic_id", end="topic_id")[0]


# ----------------------------------------------------------------- a map sent back by the student
Proof = tuple[str, tuple[str, ...]]


def proof_key(e: dict[str, Any]) -> Proof:
    return qs.norm(e.get("quote")), tuple(str(c) for c in e.get("chunk_ids") or [])


def proofs_in(graph: dict[str, Any]) -> dict[Proof, dict[str, Any]]:
    """Every piece of evidence stored in a graph, by its quote and passages."""
    return {proof_key(p): p for part in ("nodes", "edges") for item in graph.get(part) or []
            for p in item.get("evidence") or []}


def _coordinate(value: Any) -> float | None:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return round(max(-100_000.0, min(100_000.0, v)), 1) if math.isfinite(v) else None


def clean(graph: dict[str, Any], *, trusted: dict[Proof, dict[str, Any]], known_refs: set[str]) -> dict[str, Any]:
    """The student's edited map, safe to keep: unknown fields dropped, ids unique, edges only between its own nodes.
    Evidence stays only when it is in `trusted` (already stored, or checked again against the passage); a node or edge
    that loses its evidence is the student's own ("mine") and is never shown as proved."""
    nodes: dict[str, dict[str, Any]] = {}
    for n in graph.get("nodes") or []:
        label = " ".join(str(n.get("label") or "").split())[:200]
        node_id = str(n.get("id") or "")[:60]
        if not label or not node_id or node_id in nodes or len(nodes) >= MAX_NODES:
            continue
        kind = n.get("type") if n.get("type") in NODE_TYPES else "own"
        origin = n.get("origin") if n.get("origin") in ORIGINS else "mine"
        proofs = [trusted[proof_key(e)] for e in (n.get("evidence") or [])[:3] if proof_key(e) in trusted]
        ref = str(n.get("ref_id") or "") or None
        if ref not in known_refs:
            ref = None
        url = str(n.get("url") or "")[:300]
        paper = kind == "paper" and re.match(r"https?://arxiv\.org/", url) is not None
        if paper:
            origin = "research"
        elif (origin in ("ai", "phrase") and not proofs) or (origin == "syllabus" and not ref) \
                or origin == "research" or kind == "paper":
            origin, kind = "mine", "own"
        row: dict[str, Any] = {"id": node_id, "label": label, "type": kind, "origin": origin}
        if ref:
            row["ref_id"] = ref
        if proofs:
            row["evidence"] = proofs
        if n.get("note"):
            row["note"] = str(n["note"])[:1000]
        if paper:
            row["url"] = url
        if isinstance(n.get("number"), int):
            row["number"] = n["number"]
        x, y = _coordinate(n.get("x")), _coordinate(n.get("y"))
        if x is not None and y is not None:
            row["x"], row["y"] = x, y
        nodes[node_id] = row
    edges: dict[str, dict[str, Any]] = {}
    for e in graph.get("edges") or []:
        a, b, kind = str(e.get("source") or ""), str(e.get("target") or ""), e.get("kind")
        if a not in nodes or b not in nodes or a == b or kind not in KINDS or len(edges) >= MAX_EDGES:
            continue
        origin = e.get("origin") if e.get("origin") in ORIGINS else "mine"
        proofs = [trusted[proof_key(p)] for p in (e.get("evidence") or [])[:3] if proof_key(p) in trusted]
        if (origin in ("ai", "phrase") and not proofs) or (origin == "research") != (kind == "research"):
            origin, kind = "mine", ("related" if kind == "research" else kind)
        row = {"id": edge_id(a, b, kind), "source": a, "target": b, "kind": kind, "origin": origin}
        if proofs:
            row["evidence"] = proofs
            if e.get("confidence") in ("low", "medium", "high"):
                row["confidence"] = e["confidence"]
        edges.setdefault(row["id"], row)
    return {"nodes": list(nodes.values()), "edges": list(edges.values())}
