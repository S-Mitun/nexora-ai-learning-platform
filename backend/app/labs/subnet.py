"""The subnetting lab on the server (Run My Mistake): the sums, and the marking of every saved answer.

The browser has its own engine (frontend/src/features/labs/engine/subnet.ts). This one uses Python's `ipaddress`, and
both must give the same answers for the truth cases in subnetCases.json. Sizes go from /8 to /30: /31 and /32 follow
special rules and are not covered.

A task and its answer are one of:
    size          {"network": "192.168.10.0", "hosts": 63}      {"prefix": 25}
    range         {"address": "192.168.10.77", "prefix": 26}    {"network", "broadcast", "first", "last"}
    split         {"network": "10.0.0.0", "prefix": 24, "hosts": [50, 25, 10]}  {"networks": ["10.0.0.0/26", ...]}
    find_overlap  {"networks": ["10.0.0.0/26", ...]}            {"pair": [0, 2]}
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from ipaddress import AddressValueError, IPv4Address, IPv4Network
from itertools import combinations
from typing import Any

MIN_PREFIX, MAX_PREFIX = 8, 30
LAST_ADDRESS = 2**32 - 1
FIELDS = ("network", "broadcast", "first", "last")
MISTAKES = ("reserved", "too_small", "overlap")  # the Mistake Library, in the order in which mistakes are named


class SubnetError(ValueError):
    """Not an address, a size or a question this lab can work with."""


class BadAnswer(SubnetError):
    """The question is fine; the answer cannot be read."""


# ----------------------------------------------------------------- one network
def _whole(value: Any, low: int, high: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise SubnetError(f"not a whole number from {low} to {high}")
    return value


def read_address(text: Any) -> IPv4Address:
    if not isinstance(text, str):
        raise SubnetError("not an address")
    try:
        return IPv4Address(text)
    except AddressValueError as exc:
        raise SubnetError("not an address") from exc


def read_network(text: Any) -> tuple[IPv4Address, int]:
    """"192.168.10.0/26" to an address and a prefix. The address may be any address, also one that is no network."""
    if not isinstance(text, str) or not re.fullmatch(r"[0-9.]+/[1-9][0-9]?", text):
        raise SubnetError("not a network")
    address, prefix = text.split("/")
    return read_address(address), _whole(int(prefix), MIN_PREFIX, MAX_PREFIX)


def network_of(address: IPv4Address, prefix: int) -> IPv4Network:
    """The network of this size that holds the address."""
    return IPv4Network((int(address), _whole(prefix, MIN_PREFIX, MAX_PREFIX)), strict=False)


def total(prefix: int) -> int:
    return IPv4Network((0, _whole(prefix, MIN_PREFIX, MAX_PREFIX))).num_addresses


def usable(prefix: int) -> int:
    """Addresses for computers: all but the network address and the broadcast address."""
    return total(prefix) - 2


def prefix_of_mask(mask: IPv4Address) -> int | None:
    return next((p for p in range(MIN_PREFIX, MAX_PREFIX + 1) if IPv4Network((0, p)).netmask == mask), None)


def is_network_address(address: IPv4Address, prefix: int) -> bool:
    return network_of(address, prefix).network_address == address


# ----------------------------------------------------------------- sizes and plans
def smallest_prefix(hosts: int) -> int | None:
    """The smallest network with room for this many computers, or None when even /8 is too small."""
    if hosts < 1:
        return None
    return next((p for p in range(MAX_PREFIX, MIN_PREFIX - 1, -1) if usable(p) >= hosts), None)


def split_block(block: IPv4Network, hosts: list[int]) -> list[IPv4Network] | None:
    """One network per group, in the order asked: largest first, each at the next aligned address. None: no room."""
    out: dict[int, IPv4Network] = {}
    start = int(block.network_address)
    for i in sorted(range(len(hosts)), key=lambda i: -hosts[i]):
        prefix = smallest_prefix(hosts[i])
        if prefix is None:
            return None
        size = total(prefix)
        start = -(-start // size) * size
        if start + size - 1 > int(block.broadcast_address):
            return None
        out[i] = IPv4Network((start, prefix))
        start += size
    return [out[i] for i in range(len(hosts))]


@dataclass(frozen=True)
class GiveOut:
    """How far the addresses reach; `computer` is the first one that cannot connect."""
    connected: int
    computer: int | None = None
    address: IPv4Address | None = None
    reason: str | None = None


def give_out(address: IPv4Address, prefix: int, hosts: int) -> GiveOut:
    """Computer 1 gets the address after `address`, computer 2 the next one, until one cannot connect."""
    net = network_of(address, prefix)
    room = max(0, int(net.broadcast_address) - 1 - int(address))
    if hosts <= room:
        return GiveOut(hosts)
    got = int(address) + room + 1
    if got > LAST_ADDRESS:
        return GiveOut(room, room + 1, None, "outside")
    at = IPv4Address(got)
    return GiveOut(room, room + 1, at, "broadcast" if at == net.broadcast_address else "outside")


# ----------------------------------------------------------------- questions
def read_task(raw: Any) -> dict[str, Any]:
    """Only the parts of a question that belong to it, checked. Impossible questions are refused."""
    if not isinstance(raw, dict):
        raise SubnetError("no question")
    kind = raw.get("kind")
    if kind == "size":
        return {"kind": kind, "network": str(read_address(raw.get("network"))),
                "hosts": _whole(raw.get("hosts"), 1, usable(MIN_PREFIX))}
    if kind == "range":
        return {"kind": kind, "address": str(read_address(raw.get("address"))),
                "prefix": _whole(raw.get("prefix"), MIN_PREFIX, MAX_PREFIX)}
    if kind == "split":
        address, prefix = read_address(raw.get("network")), _whole(raw.get("prefix"), MIN_PREFIX, MAX_PREFIX)
        hosts = raw.get("hosts")
        if not is_network_address(address, prefix) or not isinstance(hosts, list) or not 3 <= len(hosts) <= 5:
            raise SubnetError("not a block to split")
        hosts = [_whole(h, 1, usable(MIN_PREFIX)) for h in hosts]
        if split_block(network_of(address, prefix), hosts) is None:
            raise SubnetError("the groups do not fit")
        return {"kind": kind, "network": str(address), "prefix": prefix, "hosts": hosts}
    if kind == "find_overlap":
        texts = raw.get("networks")
        if not isinstance(texts, list) or not 3 <= len(texts) <= 6:
            raise SubnetError("not a list of networks")
        nets = [read_network(x) for x in texts]
        if not all(is_network_address(a, p) for a, p in nets) or len(_overlapping(nets)) != 1:
            raise SubnetError("not exactly one overlap")
        return {"kind": kind, "networks": [f"{a}/{p}" for a, p in nets]}
    raise SubnetError("unknown question")


def read_answer(task: dict[str, Any], raw: Any) -> dict[str, Any]:
    try:
        if not isinstance(raw, dict):
            raise SubnetError("no answer")
        if task["kind"] == "size":
            return {"prefix": _whole(raw.get("prefix"), MIN_PREFIX, MAX_PREFIX)}
        if task["kind"] == "range":
            return {k: str(read_address(raw.get(k))) for k in FIELDS}
        if task["kind"] == "split":
            texts = raw.get("networks")
            if not isinstance(texts, list) or len(texts) != len(task["hosts"]):
                raise SubnetError("one network for each group")
            return {"networks": ["{}/{}".format(*read_network(x)) for x in texts]}
        pair = raw.get("pair")
        if not isinstance(pair, list) or len(pair) != 2 or pair[0] == pair[1]:
            raise SubnetError("not two networks")
        return {"pair": sorted(_whole(i, 0, len(task["networks"]) - 1) for i in pair)}
    except BadAnswer:
        raise
    except SubnetError as exc:
        raise BadAnswer(str(exc)) from exc


def level_of(task: dict[str, Any]) -> str:
    """The level belongs to the question, not to what the browser says."""
    if task["kind"] == "split":
        return "difficult" if len(task["hosts"]) == 3 else "advanced"
    return {"size": "easy", "range": "moderate", "find_overlap": "advanced"}[task["kind"]]


def key(task: dict[str, Any]) -> dict[str, Any]:
    """The right answer (for a split: the usual plan, largest first; other plans can be right too)."""
    if task["kind"] == "size":
        return {"prefix": smallest_prefix(task["hosts"])}
    if task["kind"] == "range":
        net = network_of(IPv4Address(task["address"]), task["prefix"])
        return {"network": str(net.network_address), "broadcast": str(net.broadcast_address),
                "first": str(net.network_address + 1), "last": str(net.broadcast_address - 1)}
    if task["kind"] == "split":
        plan = split_block(IPv4Network(f"{task['network']}/{task['prefix']}"), task["hosts"])
        return {"networks": [str(n) for n in plan or []]}
    return {"pair": list(_overlapping([read_network(x) for x in task["networks"]])[0])}


# ----------------------------------------------------------------- marking
def _overlapping(nets: list[tuple[IPv4Address, int]]) -> list[tuple[int, int]]:
    """Pairs that share addresses. A network that does not start at a network address is another mistake: left out."""
    good = {i: IPv4Network((int(a), p)) for i, (a, p) in enumerate(nets) if is_network_address(a, p)}
    return [(i, j) for i, j in combinations(good, 2) if good[i].overlaps(good[j])]


def _fault(hosts: int, prefix: int) -> str | None:
    """Too few addresses: were the two reserved ones forgotten, or is the network smaller than the group?"""
    if usable(prefix) >= hosts:
        return None
    return "reserved" if total(prefix) >= hosts else "too_small"


def mark(task: dict[str, Any], answer: dict[str, Any]) -> dict[str, Any]:
    """{correct, mistake, mistakes, note} for a checked task and answer. `mistake` is the first rule that fits, or None:
    a wrong answer without a rule stays without a name. `note` is not_aligned, larger or None."""
    found: set[str | None] = set()
    note, correct = None, False
    if task["kind"] == "size":
        best = smallest_prefix(task["hosts"])
        found = {_fault(task["hosts"], answer["prefix"])}
        correct = answer["prefix"] == best
        note = "larger" if not correct and found == {None} else None
    elif task["kind"] == "range":
        truth = key(task)
        wrong = {k for k in FIELDS if answer[k] != truth[k]}
        taken = {"first": truth["network"], "last": truth["broadcast"]}
        correct = not wrong
        if not is_network_address(IPv4Address(answer["network"]), task["prefix"]):
            note = "not_aligned"
        elif wrong and all(k in taken and answer[k] == taken[k] for k in wrong):
            found = {"reserved"}
    elif task["kind"] == "split":
        block = IPv4Network(f"{task['network']}/{task['prefix']}")
        nets = [read_network(x) for x in answer["networks"]]
        found = {_fault(h, p) for h, (_, p) in zip(task["hosts"], nets, strict=True)}
        if _overlapping(nets):
            found.add("overlap")
        if not all(is_network_address(a, p) for a, p in nets):
            note = "not_aligned"
        elif found == {None} and all(network_of(a, p).subnet_of(block) for a, p in nets):
            correct = all(p == smallest_prefix(h) for h, (_, p) in zip(task["hosts"], nets, strict=True))
            note = None if correct else "larger"
    else:
        correct = answer == key(task)
    named = [m for m in MISTAKES if m in found]
    return {"correct": correct, "mistake": named[0] if named else None, "mistakes": named, "note": note}


def _line(task: dict[str, Any], answer: dict[str, Any]) -> str:
    """An answer in one short line, the same in every language."""
    if task["kind"] == "size":
        return f"/{answer['prefix']}"
    if task["kind"] == "range":
        return ", ".join(answer[k] for k in FIELDS)
    if task["kind"] == "split":
        return ", ".join(answer["networks"])
    return " + ".join(task["networks"][i] for i in answer["pair"])


def _given(task: dict[str, Any]) -> list[dict[str, str]]:
    """What the notebook shows as given: names from the labs word list, values as text."""
    if task["kind"] == "size":
        return [{"what": "computers", "value": str(task["hosts"])}]
    if task["kind"] == "range":
        return [{"what": "ip_address", "value": f"{task['address']}/{task['prefix']}"}]
    if task["kind"] == "split":
        return [{"what": "ip_block", "value": f"{task['network']}/{task['prefix']}"},
                {"what": "computers", "value": ", ".join(map(str, task["hosts"]))}]
    return [{"what": "ip_networks", "value": ", ".join(task["networks"])}]


def check(settings: dict[str, Any], prediction: dict[str, Any] | None) -> dict[str, Any]:
    """The columns of a saved answer, computed here from the question and the answer. Nothing else the browser sent is
    used: not its verdict, its named mistake, its key or its level."""
    task = read_task(settings.get("task"))
    answer = read_answer(task, (prediction or {}).get("answer"))
    verdict = mark(task, answer)
    step = settings.get("step")
    right = key(task)
    return {"level": level_of(task), "correct": verdict.pop("correct"), "checked_by": "server",
            "settings": {"task": task, "given": _given(task), **({"step": step} if step in ("try", "prove") else {})},
            "prediction": {"answer": answer, "text": _line(task, answer)},
            "result": {**verdict, "key": right, "text": _line(task, right)}}
