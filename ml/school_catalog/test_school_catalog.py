"""Task 7: the school catalogue read from the official files.

NCERT: each book's chapters, read from the chapter PDFs and checked against the contents page of its prelims.
Tamil Nadu: the SCERT syllabus tables, read column by column; the expected values for primary maths were counted by
hand from the page images before any reader existed (tn_maths_hand_count.json, pages 1 to 3 of primary_maths_EM.pdf).

The files are downloaded data (never in git): every test here is skipped when the data folder is missing.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import ncert_toc
import pytest
import tn_scert

HERE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("NEXORA_DATA_DIR") or HERE.parents[2] / "NexoraData") / "datasets" / "school_sources"
NCERT = DATA / "ncert_zip"
TN = DATA / "tn_scert"
HAND = json.loads((HERE / "tn_maths_hand_count.json").read_text(encoding="utf-8"))
CHECKS = json.loads((HERE / "tn_hand_checks.json").read_text(encoding="utf-8"))  # my reading, by layout

needs_ncert = pytest.mark.skipif(not (NCERT / "books.json").exists(), reason="NCERT books not downloaded")
needs_tn = pytest.mark.skipif(not (TN / "primary_maths_EM.pdf").exists(), reason="TN SCERT syllabi not downloaded")


def books() -> list[dict]:
    return json.loads((NCERT / "books.json").read_text(encoding="utf-8"))


@needs_ncert
def test_ncert_class_1_maths_has_the_chapters_of_its_contents_page() -> None:
    listed = next(b for b in books() if b["code"] == "aejm1")["chapters"]  # the count the NCERT page lists
    contents = ncert_toc.read_contents(NCERT / "aejm1.zip")  # the prelims' contents page
    chapters = ncert_toc.read_book(NCERT / "aejm1.zip")  # the chapter PDFs, checked against the contents
    assert len(contents) == len(chapters) == listed == 13
    assert [c.number for c in chapters] == list(range(1, 14))
    assert [c.pdf_name for c in chapters] == [f"aejm1{n:02d}.pdf" for n in range(1, 14)]
    # as printed on the contents page (prelims page 13)
    assert chapters[0].title == "Finding the Furry Cat! (Pre-number Concepts)"
    assert chapters[4].title == "How Many? (Addition and Subtraction of Single Digit Numbers)"
    assert chapters[6].title == "Lina's Family (Measurement)"
    assert chapters[12].title == "So Many Toys (Data Handling)"
    assert all(c.pages > 0 for c in chapters)


@needs_ncert
def test_every_one_of_the_17_books_reads_without_a_mismatch() -> None:
    listed = books()
    assert len(listed) == 17
    for book in listed:
        chapters = ncert_toc.read_book(NCERT / f"{book['code']}.zip")  # raises ncert_toc.Mismatch on any mismatch
        files = sorted({c.pdf_name for c in chapters})
        # every chapter file the NCERT page lists holds at least one chapter of the contents page
        assert files == [f"{book['code']}{n:02d}.pdf" for n in range(1, book["chapters"] + 1)], book["code"]
        assert [c.number for c in chapters] == list(range(1, len(chapters) + 1)), book["code"]
        for c in chapters:
            assert c.title and c.title == c.title.strip(), (book["code"], c)
            unread_or_dash = {chr(0xFFFD), chr(0x2013), chr(0x2014)}  # a glyph the font names no character for; dashes
            assert not set(c.title) & unread_or_dash, (book["code"], c.title)
            assert c.pages > 0 and c.first_page >= 1, (book["code"], c)


@needs_ncert
def test_ncert_titles_are_the_ones_printed_in_the_books() -> None:
    # imprint pages: "0124 - Joyful Mathematics", "0435 - Our Wondrous World - Textbook for Grade 4",
    # "0432 - SANTOOR" (cover: "Santoor"); fees1 has no imprint title, its cover reads
    # "Exploring Society: India and Beyond"
    assert ncert_toc.read_title(NCERT / "aejm1.zip") == "Joyful Mathematics"
    assert ncert_toc.read_title(NCERT / "deev1.zip") == "Our Wondrous World"
    assert ncert_toc.read_title(NCERT / "desa1.zip") == "Santoor"
    assert ncert_toc.read_title(NCERT / "fees1.zip") == "Exploring Society: India and Beyond"


def test_tn_payload_keys_name_the_row_and_the_bullet() -> None:
    import build

    social = tn_scert.Unit("C-1.2+C-1.3", "C-1.2 ...; C-1.3 ...", [tn_scert.Topic("Safety", ["Learn simple rules"])],
                           page=6, row=4)
    evs = tn_scert.Unit("", "MYSELF", [tn_scert.Topic("About me")], page=1, row=1, outcomes=["Introduces self"])
    payload = build.tn_payload("Social Science", "social", 3, [social, evs], "https://example.org/x.pdf")
    first, second = payload["units"]
    assert first["topics"][0]["official_key"] == "tn:social:3:C-1.2+C-1.3:1"
    assert first["topics"][0]["subtopics"] == [
        {"title": "Learn simple rules", "official_key": "tn:social:3:C-1.2+C-1.3:1:1"}]
    assert second["topics"][0]["official_key"] == "tn:social:3:1:1"  # no code: the row number
    assert payload["outcomes"] == [{"code": "1.1", "description": "Introduces self"}]


@needs_tn
def test_tn_primary_maths_class_1_has_competencies_c_1_1_to_the_last_c_1_code_in_the_document() -> None:
    units = tn_scert.read(TN / "primary_maths_EM.pdf")
    hand = HAND["class_1"]
    one = {u.code: u for u in units[1]}
    assert [u.code for u in units[1]] == hand["competencies"]  # C-1.1 .. C-1.13, page 2's "C 1.5" normalised
    assert {code: len(u.topics) for code, u in one.items()} == hand["bullets_per_competency"]
    assert sum(len(u.topics) for u in units[1]) == hand["bullets_total"] == 29
    assert {code: one[code].page for code in hand["pages"]} == hand["pages"]  # C-1.1 on page 1, C-1.13 on page 3
    for code, first in hand["first_bullet_of"].items():
        assert one[code].topics[0].title == first


@needs_tn
def test_tn_primary_maths_class_2_leaves_out_what_its_column_leaves_empty() -> None:
    units = tn_scert.read(TN / "primary_maths_EM.pdf")
    hand = HAND["class_2"]
    two = {u.code: u for u in units[2]}
    assert [u.code for u in units[2]] == hand["competencies"]
    assert not set(two) & set(hand["not_in_class"])  # C-1.1 has an empty Class-2 column
    assert {code: len(u.topics) for code, u in two.items()} == hand["bullets_per_competency"]
    assert sum(len(u.topics) for u in units[2]) == hand["bullets_total"] == 32
    for code, first in hand["first_bullet_of"].items():
        assert two[code].topics[0].title == first


@needs_tn
def test_tn_primary_maths_classes_3_to_5_read_the_second_table() -> None:
    units = tn_scert.read(TN / "primary_maths_EM.pdf")
    hand = HAND["classes_3_to_5"]
    order = hand["competency_codes_in_document_order"]
    assert set(units) == {1, 2, 3, 4, 5}
    found = {u.code for k in (3, 4, 5) for u in units[k]}
    assert found == set(order)  # C-2.1 .. C-5.3, no C-1 code in these classes
    for k in (3, 4, 5):
        codes = [u.code for u in units[k]]
        assert codes == [c for c in order if c in codes]  # each class keeps the document's order
        assert all(u.topics for u in units[k])  # an empty column means the competency is not in that class
        first = {u.code: u.topics[0].title for u in units[k]}
        for code, bullet in hand["first_bullet_of"][f"class_{k}"].items():
            assert first[code] == bullet


def subtopics(unit: tn_scert.Unit) -> int:
    return sum(len(t.subtopics) for t in unit.topics)


def tn(name: str) -> dict[int, list[tn_scert.Unit]]:
    return tn_scert.read(TN / f"{name}.pdf")


@needs_tn
def test_tn_primary_social_class_3_matches_the_hand_check() -> None:
    hand = CHECKS["primary_social_EM"]["class_3_full"]
    three = tn("primary_social_EM")[3]
    assert [(u.code, u.page, len(u.topics), subtopics(u)) for u in three] == [
        (x["code"], x["page"], x["topics"], x["subtopics"]) for x in hand["units"]]
    assert sum(len(u.topics) for u in three) == hand["topics_total"] == 36
    assert sum(subtopics(u) for u in three) == hand["subtopics_total"] == 44
    by_code = {u.code: u for u in three}
    for sample in hand["samples"]:
        topic = by_code[sample["code"]].topics[sample["topic"] - 1]
        assert topic.title == sample["title"]
        assert (topic.subtopics[0] if topic.subtopics else None) == sample["first_subtopic"]
    assert by_code["C-1.2+C-1.3"].title.startswith("C-1.2 Understand different components of the world related to "
                                                   "self-identity; C-1.3 Identify physical spaces")


@needs_tn
def test_tn_upper_science_class_6_matches_the_hand_check() -> None:
    hand = CHECKS["upper_science_EM"]["class_6_full"]
    six = tn("upper_science_EM")[6]
    assert [(u.code, u.page, [t.title for t in u.topics], [len(t.subtopics) for t in u.topics]) for u in six] == [
        (x["code"], x["page"], x["topics"], x["subtopics"]) for x in hand["units"]]
    assert sum(len(u.topics) for u in six) == hand["topics_total"] == 12
    assert sum(subtopics(u) for u in six) == hand["subtopics_total"] == 110
    by_code = {u.code: u for u in six}
    for sample in hand["samples"]:
        assert by_code[sample["code"]].topics[0].subtopics == sample["subtopics"]
    electricity = by_code["C-1.9+C-1.10"].topics[0].subtopics
    assert [electricity[0], electricity[9]] == hand["electricity_first_and_tenth"]


@needs_tn
def test_tn_upper_maths_sub_headings_are_topics_with_their_bullets() -> None:
    hand = CHECKS["upper_maths_EM"]["class_6_pages_2_to_4"]
    six = {u.code: u for u in tn("upper_maths_EM")[6]}
    assert not set(six) & set(hand["absent"])
    for x in hand["units"]:
        unit = six[x["code"]]
        assert (unit.page, [t.title for t in unit.topics], [len(t.subtopics) for t in unit.topics]) == (
            x["page"], x["topics"], x["subtopics"])
    assert six["C-1.3"].title == hand["c_1_3_title"]
    assert six["C-1.3"].topics[0].subtopics[0] == hand["c_1_3_first_subtopic"]


@needs_tn
def test_tn_upper_social_numbered_paragraphs_are_topics() -> None:
    hand = CHECKS["upper_social_EM"]["class_6_pages_2_to_3"]
    six = tn("upper_social_EM")[6]
    assert [(u.code, u.page, [t.title for t in u.topics]) for u in six[:2]] == [
        (x["code"], x["page"], x["topics"]) for x in hand["units"]]
    assert not {u.code for u in six} & set(hand["absent"])  # "--------" is no content


@needs_tn
def test_tn_english_outcomes_and_grammar_entries_are_topics() -> None:
    hand = CHECKS["primary_english_EM"]["class_1_pages_1_to_4"]
    primary = tn("primary_english_EM")
    one = primary[1]
    assert [(u.code, u.page, len(u.topics)) for u in one] == [
        (x["code"], x["page"], x["topics"]) for x in hand["units"]]
    assert one[0].topics[0].title == hand["first_topic"]
    assert one[3].topics[0].title == hand["grammar_first_entry"]
    assert len(next(u for u in primary[2] if u.code == "C-3.2").topics) == hand["grammar_class_2_entries"]
    upper = CHECKS["upper_english_EM"]["class_6_first_unit"]
    first = tn("upper_english_EM")[6][0]
    assert (first.code, first.page, len(first.topics)) == (upper["code"], upper["page"], upper["topics"])
    assert (first.topics[0].title, first.topics[-1].title) == (upper["first_topic"], upper["last_topic"])


@needs_tn
def test_tn_evs_themes_are_units_with_content_topics_and_outcomes() -> None:
    one = tn("primary_evs_EM")[1]
    hand = CHECKS["primary_evs_EM"]["class_1_rows_1_to_3"]
    assert [(u.row, u.page, u.title, len(u.topics), len(u.outcomes)) for u in one[:3]] == [
        (x["row"], x["page"], x["title"], x["topics"], x["outcomes"]) for x in hand]
    assert all(u.code == "" and u.key == str(u.row) for u in one)


@needs_tn
def test_tn_primary_science_reads_the_detailed_class_tables() -> None:
    units = tn("primary_science_EM")
    assert set(units) == {3, 4, 5}
    assert [(u.row, u.page, u.title, len(u.topics), len(u.outcomes)) for u in units[3][:2]] == [
        (x["row"], x["page"], x["title"], x["topics"], x["outcomes"])
        for x in CHECKS["primary_science_EM"]["class_3_rows_1_to_2"]]


@needs_tn
def test_tn_tamil_is_not_read_from_its_broken_text_layer() -> None:
    for name in ("primary_tamil_TM", "upper_tamil_TM"):
        with pytest.raises(tn_scert.Unreadable):
            tn(name)


def test_competency_codes_are_normalised() -> None:
    assert tn_scert.normalise_code("C 1.5") == "C-1.5"
    assert tn_scert.normalise_code("C-1.10") == "C-1.10"
    assert tn_scert.normalise_code("C - 7.1") == "C-7.1"
    assert tn_scert.normalise_code("C1.4") == "C-1.4"
    assert tn_scert.normalise_code("C.1.1") == "C-1.1"
    assert tn_scert.normalise_code("C-2.1Understands") == "C-2.1"
    assert tn_scert.normalise_code("Observes") is None


def test_a_list_splits_at_top_level_commas_only() -> None:
    lines = ["Separation of Mixtures (brief outline, with illustrations), Filtering,", "Sieving"]
    assert tn_scert.split_list(lines) == [
        "Separation of Mixtures (brief outline, with illustrations)", "Filtering", "Sieving"]
    assert tn_scert.split_list(["Solid waste", "Solutions to the problem (including", "waste management)"]) == [
        "Solid waste", "Solutions to the problem (including waste management)"]


def test_unreadable_glyphs_become_plain_text() -> None:
    unread, en_dash = chr(0xFFFD), chr(0x2013)  # a glyph the font gives no character for; an en dash
    assert ncert_toc.plain(f"Lina{unread}s Family") == "Lina's Family"
    assert ncert_toc.plain(f"We the Travellers {unread} I") == "We the Travellers - I"
    assert ncert_toc.plain(f"Water{unread} A Precious Gift") == "Water - A Precious Gift"
    assert ncert_toc.plain(f"Yoga{unread}A Way of Life") == "Yoga - A Way of Life"
    assert ncert_toc.plain(f"House of Hundreds {en_dash} I") == "House of Hundreds - I"
