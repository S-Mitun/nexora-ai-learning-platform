"""U3 (M4): a Tamil or Telugu question whose answer is in an English file.

Questions: 150 SciQ questions (50 dev, 100 frozen test) written in Tamil and in Telugu, with the English that the
translation service really gave back for each (its mistakes are kept: that is what the app gets).
Library: the SciQ passages of the same split AND the IndicQA passages of the question's language together, as in a
student's real library, so the right English page has to beat pages in the student's own language.

Ways compared (the app's ranking, the app's embedding model):
  asked only        the question as asked (12R)
  retry if nothing  12R behaviour: search again in English only when the gate found no evidence
  both, fused       U3, first candidate: both wordings are searched and all four lists fused
  fused unless strong  U3, second candidate (shipped): as above, but the order of the question as asked is kept when
                    it already has strong evidence (added because fusing cost Telugu questions over Telugu files)

"No harm" check: IndicQA questions (answer in a Tamil or Telugu file) in the same mixed library, asked only against
both fused, for the questions with a saved translation.

Run: PYTHONUTF8=1 python ml/retrieval_tune/cross_language.py match | dev | test
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import data  # noqa: E402
from ranking import CHAMPION, Overlap, Params, metrics, paired_bootstrap, rank_of, ranking  # noqa: E402

from app.rag import answerable  # noqa: E402
from app.rag import retrieve as rag  # noqa: E402
from app.rag import terms as rag_terms  # noqa: E402

SAVED = data.settings.data_dir / "datasets/retrieval_tune/xlang_english.json"  # {question: its English}
SET = data.WORK / "cross_language.json"
REPORT = Path(__file__).with_name("report.json")
SPACE = "local:intfloat/multilingual-e5-small:384"
TAMIL = re.compile(r"[஀-௿]")


def clean(text: str) -> str:
    return " ".join(text.split())


def sciq_rows(split: str) -> list[dict]:
    import pyarrow.parquet as pq
    from huggingface_hub import hf_hub_download

    return pq.read_table(hf_hub_download("allenai/sciq", data.SCIQ_FILE[split], repo_type="dataset")).to_pylist()


def indic_questions(lang: str) -> set[str]:
    raw = json.loads((data.INDICQA / f"indicqa.{lang}.json").read_text(encoding="utf-8"))["data"]
    return {clean(q["question"]) for a in raw for p in a["paragraphs"] for q in p["qas"]}


def match() -> None:
    """Which SciQ question each Tamil and Telugu question came from. Both lists hold the same questions in the same
    order, so the two languages and their back-translations vote together."""
    saved = json.loads(SAVED.read_text(encoding="utf-8"))
    own = {"ta": [], "te": []}
    for q in saved:
        lang = "ta" if TAMIL.search(q) else "te"
        if clean(q) not in indic_questions_cached(lang):
            own[lang].append(q)
    assert len(own["ta"]) == len(own["te"]) == 150
    rows = [{"split": s, "row": n, "q": clean(r["question"]), "support": (r.get("support") or "").strip()}
            for s in ("dev", "test") for n, r in enumerate(sciq_rows(s))]
    model = data.encoder()
    bank = data.encode(model, [r["q"] for r in rows], "query")
    sims = {lang: (data.encode(model, [saved[q] for q in qs], "query") @ bank.T,
                   data.encode(model, qs, "query") @ bank.T) for lang, qs in own.items()}
    joint = sims["ta"][0] + sims["te"][0] + 0.5 * (sims["ta"][1] + sims["te"][1])
    out, votes = [], []
    for i in range(150):
        best = int(joint[i].argmax())
        votes.append(sum(int(sims[lang][0][i].argmax()) == best for lang in own))
        r = rows[best]
        out.append({"split": r["split"], "sciq_row": r["row"], "sciq": r["q"], "passage": r["support"],
                    "ta": own["ta"][i], "te": own["te"][i],
                    "ta_english": saved[own["ta"][i]], "te_english": saved[own["te"][i]]})
    assert len({(r["split"], r["sciq_row"]) for r in out}) == 150, "two questions matched the same SciQ question"
    assert min(votes) >= 1, "a match that neither language supports"
    data.WORK.mkdir(parents=True, exist_ok=True)
    SET.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"150 matched, both languages agree on {sum(v == 2 for v in votes)}; "
          f"dev {sum(r['split'] == 'dev' for r in out)}, test {sum(r['split'] == 'test' for r in out)}")


_INDIC: dict[str, set[str]] = {}


def indic_questions_cached(lang: str) -> set[str]:
    if lang not in _INDIC:
        _INDIC[lang] = indic_questions(lang)
    return _INDIC[lang]


class Library:
    """One split's English and own-language passages together, searched exactly like the app's lists."""

    def __init__(self, model, lang: str, split: str) -> None:
        en, own = data.load("en", split), data.load(lang, split)
        self.own_offset = len(en["passages"])
        self.own = own
        self.passages = en["passages"] + own["passages"]
        self.at = {p: i for i, p in enumerate(self.passages)}
        self.model = model
        self.vectors = data.encode(model, self.passages, "passage")
        self.words = data.Words(self.passages)
        self.all = np.ones(len(self.passages), dtype=bool)
        self.overlap = Overlap(self.passages)

    def lists(self, questions: list[str]) -> list[dict]:
        out = []
        for q, v in zip(questions, data.encode(self.model, questions, "query"), strict=True):
            terms = rag_terms.keyword_terms(q)
            out.append({"terms": terms, "meaning": data.top(self.vectors @ v, self.all, positive=False),
                        "words": data.top(self.words.scores(terms), self.all, positive=True)})
        return out

    def shipped(self, asked: dict, english: dict, p: Params, lang: str) -> list[int]:
        """The app's rule: the question's own order when its evidence is strong, else both wordings fused."""
        own = ranking(asked, p, self.overlap)
        agree = bool(asked["words"]) and asked["words"][0][0] == asked["meaning"][0][0]
        prob = answerable.probability(lang, SPACE, answerable.features(
            [s for _, s in asked["meaning"][: p.candidates]], [self.passages[i] for i in own[: rag.SHOWN]],
            asked["terms"], agree))
        return own if answerable.strength(lang, prob) == "strong" else ranking(asked, p, self.overlap, extra=english)

    def evidence(self, lists: dict, order: list[int]) -> str:
        score = dict(lists["meaning"])
        hits = [{"meaning_score": score.get(i), "text": self.passages[i]} for i in order]
        return rag.evidence(hits, lists["terms"], SPACE)


def settings_for(lang: str) -> Params:
    t = rag.TUNING[lang]
    return Params(rrf_k=t.rrf_k, candidates=t.candidates, w_meaning=t.w_meaning, w_words=t.w_words,
                  mmr_lambda=t.mmr_lambda)


def evaluate(split: str) -> dict:
    rows = [r for r in json.loads(SET.read_text(encoding="utf-8")) if r["split"] == split]
    saved = {clean(k): v for k, v in json.loads(SAVED.read_text(encoding="utf-8")).items()}
    model = data.encoder()
    out: dict = {}
    for lang in ("ta", "te"):
        lib = Library(model, lang, split)
        p = settings_for(lang)
        usable = [r for r in rows if r["passage"] in lib.at]
        gold = [lib.at[r["passage"]] for r in usable]
        asked, english = lib.lists([r[lang] for r in usable]), lib.lists([r[f"{lang}_english"] for r in usable])
        found: dict[str, list] = {"asked only": [], "retry if nothing": [], "both, fused": [],
                                  "fused unless strong": []}
        for a, e, g in zip(asked, english, gold, strict=True):
            first = ranking(a, CHAMPION, lib.overlap)
            again = ranking(e, CHAMPION, lib.overlap)
            use_again = lib.evidence(a, first[:8]) == "none" and lib.evidence(e, again[:8]) != "none"
            found["asked only"].append(rank_of(first, g))
            found["retry if nothing"].append(rank_of(again if use_again else first, g))
            found["both, fused"].append(rank_of(ranking(a, p, lib.overlap, extra=e), g))
            found["fused unless strong"].append(rank_of(lib.shipped(a, e, p, lang), g))
        own = [q for q in lib.own["questions"] if q["q"] in saved]
        harm: dict = {"questions": len(own)}
        if own:
            a2, e2 = lib.lists([q["q"] for q in own]), lib.lists([saved[q["q"]] for q in own])
            g2 = [q["gold"] + lib.own_offset for q in own]
            one = [rank_of(ranking(a, p, lib.overlap), g) for a, g in zip(a2, g2, strict=True)]
            two = [rank_of(ranking(a, p, lib.overlap, extra=e), g) for a, e, g in zip(a2, e2, g2, strict=True)]
            three = [rank_of(lib.shipped(a, e, p, lang), g) for a, e, g in zip(a2, e2, g2, strict=True)]
            harm |= {"asked only": metrics(one), "both, fused": metrics(two), "change": paired_bootstrap(one, two),
                     "fused unless strong": metrics(three), "change_unless_strong": paired_bootstrap(one, three)}
        out[lang] = {"library_passages": len(lib.passages), "questions": len(usable), "settings": p.as_dict(),
                     "answer_in_english_file": {k: metrics(v) for k, v in found.items()},
                     "gain_over_12R": paired_bootstrap(found["retry if nothing"], found["both, fused"]),
                     "gain_over_12R_unless_strong": paired_bootstrap(found["retry if nothing"],
                                                                     found["fused unless strong"]),
                     "answer_in_own_language_file": harm}
        print(lang, json.dumps({k: {m: metrics(v)[m] for m in ("recall@1", "recall@3", "mrr")}
                                for k, v in found.items()}))
        print("   own-language answers:", json.dumps({k: harm[k] if k == "questions" or "change" in k else harm[k]["mrr"]
                                                       for k in harm}))
    return out


if __name__ == "__main__":
    step = sys.argv[1]
    if step == "match":
        match()
    elif step == "dev":
        evaluate("dev")
    else:
        report = json.loads(REPORT.read_text(encoding="utf-8"))
        if "cross_language_unless_strong" in report:
            raise SystemExit("already scored on the frozen test split")
        report["cross_language_unless_strong"] = evaluate("test")
        REPORT.write_bytes((json.dumps(report, indent=2, ensure_ascii=False) + "\n").encode())
