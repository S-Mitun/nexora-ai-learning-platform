"""Build the official syllabi of classes 1 to 6 (CBSE / NCERT and Tamil Nadu SCERT) from the downloaded files.

    backend/.venv/Scripts/python.exe ml/school_catalog/build.py

Reads `<NEXORA_DATA_DIR>/datasets/school_sources/{ncert_zip,tn_scert}` and writes, next to them (never into git):
- `official_syllabi.json`: one payload per board, subject and class, and what was read from each file;
- `official_syllabi_load.sql`: fills `public.official_syllabi`; run it with the server key (SQL editor) after migration
  20261215122000_school_catalog.sql. Running it again replaces the payloads; nothing else is touched.

An NCERT book whose chapter files and contents page disagree stops the build (`ncert_toc.Mismatch`). A Tamil Nadu
file the reader cannot read faithfully (today: the two Tamil files, whose text layer gives wrong letters) is left out
and listed with the reason; its subject then has no official syllabus, and onboarding says so.

Only chapter numbers and titles of the NCERT books go into the payloads, never their text; the books are linked on
ncert.nic.in, never offered for download.
"""

from __future__ import annotations

import json
import os
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # the readers next to this file, also under `python -I`

import ncert_toc  # noqa: E402
import tn_scert  # noqa: E402

HERE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("NEXORA_DATA_DIR") or HERE.parents[2] / "NexoraData") / "datasets" / "school_sources"

NCERT_SOURCE, TN_SOURCE = "ncert_2026", "tn_scert_2025"
TN_PDF = "https://d21mc000xink7q.cloudfront.net/scert/pdf"
# file -> (catalog subject, key, classes the catalogue lists for it, where the SCERT published it)
TN_FILES = {
    "primary_tamil_TM": ("Tamil", "tamil", range(1, 6),
                         f"{TN_PDF}/primary/tamil/ad8dd220-2019-11f1-9648-a5af2fb9f26f.pdf"),
    "primary_english_EM": ("English", "english", range(1, 6),
                           f"{TN_PDF}/primary/english/d4c1fbf0-2019-11f1-9648-a5af2fb9f26f.pdf"),
    "primary_maths_EM": ("Mathematics", "maths", range(1, 6),
                         f"{TN_PDF}/primary/english/1ec34bf0-201a-11f1-9648-a5af2fb9f26f.pdf"),
    "primary_evs_EM": ("Environmental Science", "evs", range(1, 3),
                       f"{TN_PDF}/primary/english/380d24a0-201a-11f1-9648-a5af2fb9f26f.pdf"),
    "primary_science_EM": ("Science", "science", range(3, 6),
                           f"{TN_PDF}/primary/english/587f1cc0-201a-11f1-9648-a5af2fb9f26f.pdf"),
    "primary_social_EM": ("Social Science", "social", range(3, 6),
                          f"{TN_PDF}/primary/english/689f87c0-201a-11f1-9648-a5af2fb9f26f.pdf"),
    "upper_tamil_TM": ("Tamil", "tamil", range(6, 7),
                       f"{TN_PDF}/upper_primary/tamil/3d32bbb0-8be6-11f1-9f6d-6f3afa9730e7.pdf"),
    "upper_english_EM": ("English", "english", range(6, 7),
                         f"{TN_PDF}/upper_primary/english/4d95fc10-8be6-11f1-9f6d-6f3afa9730e7.pdf"),
    "upper_maths_EM": ("Mathematics", "maths", range(6, 7),
                       f"{TN_PDF}/upper_primary/english/TNCF_2025_Mathematics_EM_6-8_2026_08_19_202455.pdf"),
    "upper_science_EM": ("Science", "science", range(6, 7),
                         f"{TN_PDF}/upper_primary/english/TNCF_2025_Science_EM_6-8_2026_08_19_202525.pdf"),
    "upper_social_EM": ("Social Science", "social", range(6, 7),
                        f"{TN_PDF}/upper_primary/english/TNCF_2025_Social%20Science_EM_6-8_2026_08_20_071713.pdf"),
}


def programme(class_no: int) -> str:
    return "SCHOOL_PRIMARY" if class_no <= 5 else "SCHOOL_PRIMARY_MIDDLE"


# ------------------------------------------------------------------------------------------------------------ NCERT
def ncert_payload(book: dict, chapters: list[ncert_toc.Chapter], title: str) -> dict:
    units: list[dict] = []
    for c in chapters:
        name = c.unit or title  # a book without units is one unit
        if not units or units[-1]["title"] != name:
            units.append({"number": len(units) + 1, "title": name, "topics": []})
        units[-1]["topics"].append({"title": c.title, "official_key": f"ncert:{book['code']}:{c.number}",
                                    "pdf": c.pdf_name, "first_page": c.first_page, "pages": c.pages})
    return {
        "course_title": title,
        "units": units,
        "resources": [{"kind": "textbook", "text": f"NCERT, {title}, Class {book['class']} (read it on ncert.nic.in)",
                       "url": f"https://ncert.nic.in/textbook.php?{book['code']}=0-{book['chapters']}"}],
    }


def build_ncert(folder: Path) -> tuple[list[dict], list[dict]]:
    rows, report = [], []
    for book in json.loads((folder / "books.json").read_text(encoding="utf-8")):
        chapters = ncert_toc.read_book(folder / f"{book['code']}.zip")  # a mismatch stops the build
        title = ncert_toc.read_title(folder / f"{book['code']}.zip")  # as printed in the book, not the site's listing
        files = sorted({c.pdf_name for c in chapters})
        rows.append({"curriculum": "CBSE", "programme": programme(book["class"]), "subject": book["subject"],
                     "class": book["class"], "source_id": NCERT_SOURCE,
                     "payload": ncert_payload(book, chapters, title)})
        report.append({"code": book["code"], "class": book["class"], "subject": book["subject"], "title": title,
                       "listed": book["chapters"], "files": len(files), "chapters": len(chapters),
                       "units": len(rows[-1]["payload"]["units"]),
                       "checked_by_words": [c.number for c in chapters if c.match != "exact"]})
    return rows, report


# ------------------------------------------------------------------------------------------------------- Tamil Nadu
def tn_payload(subject: str, key: str, class_no: int, units: list[tn_scert.Unit], url: str) -> dict:
    def topic(t: tn_scert.Topic, prefix: str) -> dict:
        out: dict = {"title": t.title, "official_key": prefix}
        if t.subtopics:
            out["subtopics"] = [{"title": st, "official_key": f"{prefix}:{n}"} for n, st in enumerate(t.subtopics, 1)]
        return out

    return {
        "course_title": f"{subject}, Class {class_no}",
        "units": [{"number": i, "title": u.title,
                   "topics": [topic(t, f"tn:{key}:{class_no}:{u.key}:{j}") for j, t in enumerate(u.topics, 1)]}
                  for i, u in enumerate(units, 1)],
        "outcomes": [{"code": f"{u.row}.{n}", "description": o} for u in units for n, o in enumerate(u.outcomes, 1)],
        "resources": [{"kind": "web", "text": f"Tamil Nadu SCERT, Proposed Draft Syllabus (TNCF 2025), {subject}: "
                                              "draft, Tamil Nadu State Education Policy 2025", "url": url}],
    }


def build_tn(folder: Path) -> tuple[list[dict], list[dict]]:
    rows, report = [], []
    for name, (subject, key, classes, url) in TN_FILES.items():
        path = folder / f"{name}.pdf"
        entry: dict = {"file": path.name, "subject": subject, "classes": {}}
        try:
            units = tn_scert.read(path)
        except tn_scert.Unreadable as exc:
            entry["not_read"] = str(exc)
            report.append(entry)
            continue
        entry["layout"] = tn_scert.layout_of(path)
        for class_no in classes:
            found = units.get(class_no, [])
            entry["classes"][class_no] = {"units": len(found), "topics": sum(len(u.topics) for u in found),
                                          "subtopics": sum(len(t.subtopics) for u in found for t in u.topics),
                                          "outcomes": sum(len(u.outcomes) for u in found)}
            if found:
                rows.append({"curriculum": "TN_STATE", "programme": programme(class_no), "subject": subject,
                             "class": class_no, "source_id": TN_SOURCE,
                             "payload": tn_payload(subject, key, class_no, found, url)})
        if not any(units.get(k) for k in classes):
            entry["not_read"] = "no class column with a competency was found"
        report.append(entry)
    return rows, report


# -------------------------------------------------------------------------------------------------------------- SQL
def load_sql(rows: list[dict]) -> str:
    tag = "$payload$"
    values = []
    for r in rows:
        text = json.dumps(r["payload"], ensure_ascii=False, separators=(",", ":"))
        if tag in text:
            raise ValueError("payload holds the dollar-quote tag")
        values.append(f"    ('{r['curriculum']}', '{r['programme']}', '{r['subject']}', {r['class']}, "
                      f"'{r['source_id']}', {tag}{text}{tag}::jsonb)")
    built = date.today().isoformat()
    return f"""-- Official syllabi of classes 1 to 6, written by ml/school_catalog/build.py on {built}.
-- Run with the server key after migration 20261215122000_school_catalog.sql. Replaces the payloads it lists.
do $load$
declare
  expected integer := {len(rows)};
  loaded integer;
begin
  insert into public.official_syllabi (catalog_subject_id, class, payload, source_id)
  select cs.id, v.class, v.payload, v.source
  from (values
{",\n".join(values)}
  ) as v(curriculum, programme, subject, class, source, payload)
  join public.curricula c on c.code = v.curriculum
  join public.programmes p on p.code = v.programme
  join public.catalog_subjects cs on cs.curriculum_id = c.id and cs.programme_id = p.id and cs.name = v.subject
   and cs.source_id = v.source and cs.retired_at is null and v.class between cs.term_from and cs.term_to
  on conflict (catalog_subject_id, class) do update
    set payload = excluded.payload, source_id = excluded.source_id, updated_at = now();
  get diagnostics loaded = row_count;
  if loaded <> expected then
    raise exception 'official syllabi: % of % found their catalog subject', loaded, expected;
  end if;
end
$load$;
"""


def main() -> int:
    ncert_rows, ncert_report = build_ncert(DATA / "ncert_zip")
    tn_rows, tn_report = build_tn(DATA / "tn_scert")
    rows = ncert_rows + tn_rows
    out = {"built": date.today().isoformat(), "rows": rows, "ncert": ncert_report, "tamil_nadu": tn_report}
    (DATA / "official_syllabi.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8",
                                                newline="\n")
    (DATA / "official_syllabi_load.sql").write_text(load_sql(rows), encoding="utf-8", newline="\n")
    for b in ncert_report:
        print(f"NCERT {b['code']} class {b['class']} {b['subject']}: {b['chapters']} chapters in {b['files']} files "
              f"(NCERT lists {b['listed']})")
    for t in tn_report:
        counts = ", ".join(f"class {k}: {v['units']} units, {v['topics']} topics, {v['subtopics']} subtopics, "
                           f"{v['outcomes']} outcomes" for k, v in t["classes"].items())
        print(f"TN {t['file']}: {counts or '-'}{'  NOT READ: ' + t['not_read'] if t.get('not_read') else ''}")
    print(f"{len(rows)} official syllabi -> {DATA / 'official_syllabi.json'} and official_syllabi_load.sql")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
