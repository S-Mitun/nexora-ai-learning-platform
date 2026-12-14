"""Truth cases for the subnetting lab, made with Python's standard `ipaddress` module only.

Neither of our two engines (frontend/src/features/labs/engine/subnet.ts and backend/app/labs/subnet.py) is imported
here: their tests must match what this file writes. Numbers are found the slow and plain way where that is possible
(counting hosts, giving out addresses one by one, trying every place in a block), so a shortcut in an engine shows up.

A marking case is built with one known mistake, and its label is then checked again against `ipaddress`.

Run from the repo root: python -X utf8 ml/labs/make_subnet_cases.py
Writes frontend/src/features/labs/engine/subnetCases.json (fixed seed: the same file every time).
"""

from __future__ import annotations

import json
import random
from ipaddress import AddressValueError, IPv4Address, IPv4Network
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "frontend/src/features/labs/engine/subnetCases.json"
LOW, HIGH = 8, 30
rand = random.Random(20261214)


def net(address: int | str, prefix: int) -> IPv4Network:
    """The network of this size that holds the address."""
    return IPv4Network((int(IPv4Address(address)), prefix), strict=False)


def count_hosts(n: IPv4Network) -> int:
    """Counted one by one for networks that are small enough, otherwise all addresses without the two reserved ones."""
    return sum(1 for _ in n.hosts()) if n.prefixlen >= 18 else n.num_addresses - 2


USABLE = {p: count_hosts(IPv4Network((0, p))) for p in range(LOW, HIGH + 1)}


def smallest(hosts: int) -> int | None:
    fits = [p for p, n in USABLE.items() if n >= hosts]
    return max(fits) if fits and hosts >= 1 else None


def any_address() -> int:
    """Mostly private addresses as in exam questions, some from the whole range, some at its edges."""
    x = rand.random()
    if x < 0.4:
        return int(IPv4Address("192.168.0.0")) + rand.randrange(2**16)
    if x < 0.6:
        return int(IPv4Address("172.16.0.0")) + rand.randrange(2**20)
    if x < 0.75:
        return int(IPv4Address("10.0.0.0")) + rand.randrange(2**24)
    if x < 0.8:
        return rand.choice([0, 1, 255, 256, 2**31 - 1, 2**31, 2**31 + 1, 2**32 - 2, 2**32 - 1])
    return rand.randrange(2**32)


# ----------------------------------------------------------------- addresses, masks and networks
def addresses() -> list:
    texts = [
        "0.0.0.0",
        "255.255.255.255",
        "127.255.255.255",
        "128.0.0.0",
        "192.168.10.63",
        "",
        " ",
        ".",
        "1.2.3",
        "1.2.3.4.5",
        "1.2.3.",
        ".1.2.3",
        "1..2.3",
        "256.1.1.1",
        "1.1.1.256",
        "1.2.3.999",
        "01.2.3.4",
        "1.2.3.04",
        "192.168.010.0",
        "1.2.3.00",
        "-1.2.3.4",
        "+1.2.3.4",
        "1.2.3.4 ",
        " 1.2.3.4",
        "1.2.3. 4",
        "1.2.3.4/24",
        "a.b.c.d",
        "1.2.3.x",
        "0x1.2.3.4",
        "1e1.2.3.4",
        "1,2,3,4",
        "1.2.3.4\n",
        "192.168.10",
        "3232238143",
        "\u0667.1.1.1",
        "\uff11.2.3.4",
        "1.2.3.0000",
        "::1",
        "1.2.3.-4",
    ]
    texts += [str(IPv4Address(any_address())) for _ in range(260)]
    for _ in range(60):  # one part spoiled
        parts = str(IPv4Address(any_address())).split(".")
        parts[rand.randrange(4)] = rand.choice(["256", "300", "007", "", "x", "1 ", "-0", "1000"])
        texts.append(".".join(parts))
    out = []
    for t in texts:
        try:
            out.append([t, int(IPv4Address(t))])
        except AddressValueError:
            out.append([t, None])
    return out


def masks() -> list:
    real = {str(IPv4Network((0, p)).netmask): p for p in range(LOW, HIGH + 1)}
    texts = [
        *real,
        "0.0.0.0",
        "255.255.255.254",
        "255.255.255.255",
        "254.0.0.0",
        "0.0.0.63",
        "255.0.255.0",
        "255.255.255.193",
        "255.255.192.255",
        "255.255.255.160",
        "0.255.255.255",
        "255.253.0.0",
    ]
    texts += [str(IPv4Address(any_address())) for _ in range(40)]
    return [[t, real.get(t)] for t in texts]


def networks() -> list:
    rows = []
    picks = [(a, p) for p in range(LOW, HIGH + 1) for a in (0, 2**32 - 1, int(IPv4Address("192.168.10.77")))]
    picks += [(any_address(), rand.randint(LOW, HIGH)) for _ in range(500)]
    picks += [(any_address(), rand.randint(24, HIGH)) for _ in range(300)]
    for a, p in picks:
        n = net(a, p)
        if rand.random() < 0.25:
            a = int(n.network_address)
        first, last = (n[1], n[-2])
        rows.append(
            [
                str(IPv4Address(a)),
                p,
                *map(str, (n.netmask, n.network_address, n.broadcast_address, first, last)),
                USABLE[p],
                IPv4Address(a) == n.network_address,
            ]
        )
    return rows


def smallest_rows() -> list:
    hosts = {0, 1, 2, 3, 2**24, 2**24 - 1, 2**24 - 2, 2**24 - 3, 2**30, 50, 25, 10, 63}
    for p in range(LOW, HIGH + 1):
        hosts |= {2 ** (32 - p) + d for d in (-3, -2, -1, 0, 1)}
    hosts |= {rand.randint(1, 600) for _ in range(250)} | {int(2 ** rand.uniform(1, 25)) for _ in range(250)}
    return [[h, smallest(h)] for h in sorted(hosts)]


def contains_rows() -> list:
    rows = []
    for _ in range(400):
        n = net(any_address(), rand.randint(LOW, HIGH))
        low, high = int(n.network_address), int(n.broadcast_address)
        a = rand.choice([low, high, low - 1, high + 1, rand.randint(low, high), rand.randint(low, high), any_address()])
        a = min(2**32 - 1, max(0, a))
        rows.append([str(n.network_address), n.prefixlen, str(IPv4Address(a)), IPv4Address(a) in n])
    return rows


def near(n: IPv4Network) -> IPv4Network:
    """A network inside, around, next to or just past another one."""
    size, at = n.num_addresses, int(n.network_address)
    a = rand.choice([at, at + rand.randrange(size), at + size, at - 1, at + size * 2, at - size])
    return net(min(2**32 - 1, max(0, a)), min(HIGH, max(LOW, n.prefixlen + rand.randint(-3, 3))))


def overlap_rows() -> list:
    rows = []
    for i in range(500):
        a = net(any_address(), rand.randint(LOW, HIGH))
        b = net(any_address(), rand.randint(LOW, HIGH)) if i % 5 == 0 else near(a)
        rows.append([str(a), str(b), a.overlaps(b)])
    return rows


# ----------------------------------------------------------------- splitting a block
def place(block: IPv4Network, prefix: int, taken: list[IPv4Network]) -> IPv4Network | None:
    """The first network of this size in the block that is still free: every place is tried."""
    if prefix < block.prefixlen:
        return None
    return next((s for s in block.subnets(new_prefix=prefix) if not any(s.overlaps(t) for t in taken)), None)


def plan(block: IPv4Network, hosts: list[int], order: list[int] | None = None) -> list[IPv4Network] | None:
    """Largest first (the same size of group keeps its order), or in the order given."""
    order = order or sorted(range(len(hosts)), key=lambda i: -hosts[i])
    got: dict[int, IPv4Network] = {}
    for i in order:
        size = smallest(hosts[i])
        spot = place(block, size, list(got.values())) if size else None
        if spot is None:
            return None
        got[i] = spot
    return [got[i] for i in range(len(hosts))]


def some_hosts(block: IPv4Network, count: int) -> list[int]:
    room = block.num_addresses
    return [
        max(1, min(room, int(2 ** rand.uniform(1, max(1.5, 32 - block.prefixlen - rand.uniform(0.5, 2))))))
        for _ in range(count)
    ]


def split_rows() -> list:
    rows = [
        ("192.168.10.0/24", [50, 25, 10]),
        ("192.168.10.0/24", [10, 25, 50]),
        ("192.168.10.0/24", [100, 50, 25, 2]),
        ("192.168.10.0/24", [126, 126]),
        ("192.168.10.0/24", [126, 127]),
        ("192.168.10.0/24", [254]),
        ("192.168.10.0/24", [255]),
        ("192.168.10.0/24", [62, 62, 62, 62]),
        ("192.168.10.0/24", [62, 62, 62, 62, 2]),
        ("10.0.0.0/8", [16777214]),
        ("10.0.0.0/8", [8388606, 8388606]),
        ("255.255.255.0/24", [126, 62, 62]),
        ("192.168.10.0/30", [2]),
        ("192.168.10.0/30", [1, 1]),
    ]
    while len(rows) < 450:
        block = net(any_address(), rand.choice([24, 24, 24, 23, 22, 25, 26, 20, 18]))
        rows.append((str(block), some_hosts(block, rand.randint(1, 6))))
    out = []
    for block, hosts in rows:
        got = plan(IPv4Network(block), hosts)
        out.append([block, hosts, [str(n) for n in got] if got else None])
    return out


# ----------------------------------------------------------------- giving out addresses, one by one
def give_out(address: int, prefix: int, hosts: int) -> list:
    """[how many connect, the first computer that cannot, its address, why]. None: every computer connects."""
    n = net(address, prefix)
    for k in range(1, hosts + 1):
        if address + k > 2**32 - 1:
            return [k - 1, k, None, "outside"]
        a = IPv4Address(address + k)
        if a == n.broadcast_address:
            return [k - 1, k, str(a), "broadcast"]
        if a not in n:
            return [k - 1, k, str(a), "outside"]
    return [hosts, None, None, None]


def give_rows() -> list:
    rows = [
        ("192.168.10.0", 26, 63),
        ("192.168.10.0", 26, 62),
        ("192.168.10.0", 25, 63),
        ("192.168.10.0", 25, 126),
        ("192.168.10.0", 25, 127),
        ("192.168.10.0", 27, 50),
        ("192.168.10.63", 26, 5),
        ("192.168.10.62", 26, 5),
        ("255.255.255.255", 30, 1),
        ("255.255.255.252", 30, 9),
    ]
    while len(rows) < 450:
        p = rand.randint(20, HIGH)
        n = net(any_address(), p)
        at = int(n.network_address) + (rand.randrange(n.num_addresses) if rand.random() < 0.2 else 0)
        size = n.num_addresses
        rows.append(
            (
                str(IPv4Address(at)),
                p,
                max(1, rand.choice([size - 3, size - 2, size - 1, size, size + 1, rand.randint(1, size * 2)])),
            )
        )
    return [[a, p, h, *give_out(int(IPv4Address(a)), p, h)] for a, p, h in rows]


# ----------------------------------------------------------------- marking answers
# [task, answer, correct, mistake, note]: every case is built with a known mistake, then judged again with ipaddress.
def size_fault(hosts: int, prefix: int) -> str | None:
    total = IPv4Network((0, prefix)).num_addresses
    if USABLE[prefix] >= hosts:
        return None
    return "reserved" if total >= hosts else "too_small"


def judge(task: dict, answer: dict) -> tuple[bool, str | None, str | None]:
    if task["kind"] == "size":
        p, best = answer["prefix"], smallest(task["hosts"])
        fault = size_fault(task["hosts"], p)
        return p == best, fault, "larger" if fault is None and p != best else None
    if task["kind"] == "range":
        n = net(task["address"], task["prefix"])
        hosts = list(n.hosts())
        truth = {"network": n.network_address, "broadcast": n.broadcast_address, "first": hosts[0], "last": hosts[-1]}
        said = {k: IPv4Address(v) for k, v in answer.items()}
        wrong = {k for k in truth if said[k] != truth[k]}
        if not wrong:
            return True, None, None
        if said["network"] != net(str(said["network"]), task["prefix"]).network_address:
            return False, None, "not_aligned"
        took = {"first": truth["network"], "last": truth["broadcast"]}
        return False, "reserved" if wrong <= set(took) and all(said[k] == took[k] for k in wrong) else None, None
    if task["kind"] == "split":
        block = IPv4Network(f"{task['network']}/{task['prefix']}")
        said = [(IPv4Address(x.split("/")[0]), int(x.split("/")[1])) for x in answer["networks"]]
        nets = [net(str(a), p) for a, p in said]
        straight = [a == n.network_address for (a, _), n in zip(said, nets, strict=True)]
        faults = [size_fault(h, p) for h, (_, p) in zip(task["hosts"], said, strict=True)]
        both = any(
            straight[i] and straight[j] and nets[i].overlaps(nets[j]) for i in range(len(nets)) for j in range(i)
        )
        found = [
            m
            for m, there in (
                ("reserved", "reserved" in faults),
                ("too_small", "too_small" in faults),
                ("overlap", both),
            )
            if there
        ]
        inside = all(n.subnet_of(block) for n in nets)
        exact = all(p == smallest(h) for h, (_, p) in zip(task["hosts"], said, strict=True))
        works = not found and all(straight) and inside
        note = "not_aligned" if not all(straight) else "larger" if works and not exact else None
        return works and exact, found[0] if found else None, note
    nets = [IPv4Network(x) for x in task["networks"]]
    a, b = answer["pair"]
    return nets[a].overlaps(nets[b]), None, None


def size_case(kind: str) -> tuple[dict, dict]:
    p = rand.randint(16, 29)
    total = 2 ** (32 - p)
    if kind == "reserved":
        hosts = rand.choice([total - 1, total])
    elif kind == "too_small":
        hosts, p = rand.randint(total // 2 - 1, total - 2), rand.randint(p + 1, HIGH)
        hosts = max(hosts, 2 ** (32 - p) + 1)
    elif kind == "larger":
        hosts, p = rand.randint(max(1, total // 2 - 1), total - 2), rand.randint(LOW, p - 1)
    else:
        hosts = rand.randint(total // 2 - 1, total - 2)
    return {"kind": "size", "network": str(net(any_address(), 16).network_address), "hosts": hosts}, {"prefix": p}


def range_case(kind: str) -> tuple[dict, dict]:
    p = rand.randint(20, 29)
    n = net(any_address(), p)
    address = n[rand.randint(1, n.num_addresses - 2)]
    said = {"network": n.network_address, "broadcast": n.broadcast_address, "first": n[1], "last": n[-2]}
    if kind == "reserved":
        which = rand.choice([("first",), ("last",), ("first", "last")])
        said |= {k: {"first": n.network_address, "last": n.broadcast_address}[k] for k in which}
    elif kind == "not_aligned":
        said |= {"network": address, "first": address + 1}
    elif kind == "unknown":
        other = net(int(n.network_address) ^ n.num_addresses, p)  # the neighbour of the same size
        said |= rand.choice(
            [
                {
                    "network": other.network_address,
                    "broadcast": other.broadcast_address,
                    "first": other[1],
                    "last": other[-2],
                },
                {"broadcast": n.broadcast_address - 1},
                {"first": n[2]},
                {"last": n[-3]},
                {"broadcast": other.broadcast_address},
            ]
        )
    return {"kind": "range", "address": str(address), "prefix": p}, {k: str(v) for k, v in said.items()}


def split_case(kind: str) -> tuple[dict, dict] | None:
    block = net(any_address(), rand.choice([24, 24, 24, 23, 22]))
    hosts = some_hosts(block, rand.randint(3, 5))
    i = rand.randrange(len(hosts))
    if kind == "reserved":  # this department needs one address more than half a power of two leaves
        hosts[i] = 2 ** rand.randint(3, 6) - rand.randint(0, 1)
    good = plan(block, hosts)
    if good is None:
        return None
    said = [(int(n.network_address), n.prefixlen) for n in good]
    at, p = said[i]
    others = [n for j, n in enumerate(good) if j != i]
    if kind == "other_plan":  # right sizes in another order: also right
        order = list(range(len(hosts)))
        rand.shuffle(order)
        again = plan(block, hosts, order)
        if again is None or again == good:
            return None
        said = [(int(n.network_address), n.prefixlen) for n in again]
    elif kind == "reserved":
        said[i] = (at, p + 1)
    elif kind == "too_small":
        q = next((q for q in range(p + 1, HIGH + 1) if 2 ** (32 - q) < hosts[i]), None)
        if q is None:
            return None
        said[i] = (at, q)
    elif kind == "overlap":  # right size, aligned, inside the block, but on top of another network
        spots = [s for s in block.subnets(new_prefix=p) if any(s.overlaps(o) for o in others)]
        if not spots:
            return None
        said[i] = (int(rand.choice(spots).network_address), p)
    elif kind == "not_aligned":
        said[i] = (at + rand.randint(1, 2 ** (32 - p) - 1), p)
    elif kind == "larger":
        spot = place(block, p - 1, others)
        if spot is None:
            return None
        said[i] = (int(spot.network_address), p - 1)
    elif kind == "unknown":  # right size and aligned, but outside the block
        said[i] = (int(net(int(block.network_address) ^ block.num_addresses, p).network_address), p)
    return (
        {"kind": "split", "network": str(block.network_address), "prefix": block.prefixlen, "hosts": hosts},
        {"networks": [f"{IPv4Address(a)}/{q}" for a, q in said]},
    )


def overlap_case(kind: str) -> tuple[dict, dict] | None:
    block = net(any_address(), 24)
    nets: list[IPv4Network] = []
    for _ in range(3):
        spot = place(block, rand.randint(26, 29), nets)
        if spot is None:
            return None
        nets.append(spot)
    nets.append(near(nets[rand.randrange(3)]))
    rand.shuffle(nets)
    pairs = [[i, j] for i in range(4) for j in range(i + 1, 4)]
    hit = [x for x in pairs if nets[x[0]].overlaps(nets[x[1]])]
    if len(hit) != 1:
        return None
    pair = hit[0] if kind == "correct" else rand.choice([x for x in pairs if x != hit[0]])
    return {"kind": "find_overlap", "networks": [str(n) for n in nets]}, {"pair": pair}


WANT = {
    "correct": (True, None, None),
    "other_plan": (True, None, None),
    "reserved": (False, "reserved", None),
    "too_small": (False, "too_small", None),
    "overlap": (False, "overlap", None),
    "not_aligned": (False, None, "not_aligned"),
    "larger": (False, None, "larger"),
    "unknown": (False, None, None),
}


def marks() -> list:
    report = {"kind": "split", "network": "192.168.10.0", "prefix": 24, "hosts": [50, 25, 10]}
    rows = [[{"kind": "size", "network": "192.168.10.0", "hosts": 63}, {"prefix": p}] for p in range(LOW, HIGH + 1)]
    rows += [
        [report, {"networks": n}]
        for n in (
            ["192.168.10.0/26", "192.168.10.64/27", "192.168.10.96/28"],
            ["192.168.10.64/26", "192.168.10.0/27", "192.168.10.32/28"],
            ["192.168.10.0/26", "192.168.10.50/27", "192.168.10.96/28"],
            ["192.168.10.0/26", "192.168.10.32/27", "192.168.10.96/28"],
            ["192.168.10.0/27", "192.168.10.32/27", "192.168.10.64/29"],
            ["192.168.10.0/25", "192.168.10.128/26", "192.168.10.192/27"],
        )
    ]
    # 192.168.10.64/26: a reserved address was taken, and something else is wrong too, so no rule may claim it
    asked = {"kind": "range", "address": "192.168.10.77", "prefix": 26}
    for network, broadcast, first, last in (
        (64, 127, 64, 125),
        (64, 127, 66, 127),
        (64, 126, 64, 126),
        (64, 128, 65, 127),
        (64, 127, 127, 64),
    ):
        said = {"network": network, "broadcast": broadcast, "first": first, "last": last}
        rows.append([asked, {k: f"192.168.10.{v}" for k, v in said.items()}])
    rows = [[t, a, *judge(t, a)] for t, a in rows]
    for make, kinds in (
        (size_case, ("correct", "reserved", "too_small", "larger")),
        (range_case, ("correct", "reserved", "not_aligned", "unknown")),
        (split_case, ("correct", "other_plan", "reserved", "too_small", "overlap", "not_aligned", "larger", "unknown")),
        (overlap_case, ("correct", "unknown")),
    ):
        for kind in kinds:
            made = 0
            while made < (60 if make is split_case else 30):
                case = make(kind)
                if case is None:
                    continue
                got = judge(*case)
                if got != WANT[kind]:
                    raise SystemExit(f"{kind} was built wrong: {case} is {got}")
                rows.append([*case, *got])
                made += 1
    return rows


def main() -> None:
    data = {
        "address": addresses(),
        "mask": masks(),
        "network": networks(),
        "smallest": smallest_rows(),
        "contains": contains_rows(),
        "overlap": overlap_rows(),
        "split": split_rows(),
        "give": give_rows(),
        "mark": marks(),
    }
    parts = []
    for name, rows in data.items():
        lines = ",\n".join(json.dumps(r, separators=(",", ":"), ensure_ascii=True) for r in rows)
        parts.append(f'"{name}":[\n{lines}\n]')
    text = '{"made_by":"ml/labs/make_subnet_cases.py with Python ipaddress",\n' + ",\n".join(parts) + "\n}\n"
    OUT.write_bytes(text.encode())
    for name, rows in data.items():
        print(f"{name}: {len(rows)}")
    print(f"total: {sum(map(len, data.values()))} cases, {len(text) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
