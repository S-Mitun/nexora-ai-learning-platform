"""07R Syllabus Intelligence: parser, extraction and course↔subject matching."""

import io
from pathlib import Path

import pytest

from app.curriculum.extract import ExtractionError, extract_syllabus_text, sniff
from app.curriculum.matching import name_similarity, suggest
from app.curriculum.parser import parse_syllabus, roman_to_int, split_topics

FIXTURE = Path(__file__).parent / "fixtures" / "syllabus_two_courses.txt"


# ------------------------------------------------------------------------------------------- parser
def test_two_course_document_is_split_with_codes_units_hours_and_regulation() -> None:
    result = parse_syllabus(FIXTURE.read_text(encoding="utf-8"))
    assert result.regulation == "R2021"
    assert [(c.course_code, c.course_title) for c in result.courses] == [
        ("CS3492", "DATABASE MANAGEMENT SYSTEMS"),
        ("CS3401", "ALGORITHMS"),
    ]
    dbms, algo = result.courses
    assert [(u.number, u.title, u.hours) for u in dbms.units] == [
        (1, "RELATIONAL DATABASES", 10),
        (2, "DATABASE DESIGN", 8),
        (3, "TRANSACTIONS", 9),
    ]
    assert [t.title for t in dbms.units[0].topics][:4] == [
        "Purpose of Database System",
        "Views of data",
        "Data Models",
        "Database System Architecture",
    ]
    assert dbms.units[0].topics[-1].title == "Dynamic SQL"
    # line-wrapped topic "SQL\nfundamentals" stays one topic
    assert "SQL fundamentals" in [t.title for t in dbms.units[0].topics]
    assert not dbms.warnings and not algo.warnings


def test_topic_colon_lists_become_subtopics() -> None:
    dbms = parse_syllabus(FIXTURE.read_text(encoding="utf-8")).courses[0]
    normal_forms = next(t for t in dbms.units[1].topics if t.title == "Normal forms")
    assert normal_forms.subtopics[:3] == ["First", "Second", "Third"]


def test_unit_title_on_following_line_and_outcomes_continuation() -> None:
    result = parse_syllabus(FIXTURE.read_text(encoding="utf-8"))
    algo = result.courses[1]
    assert (algo.units[1].number, algo.units[1].title, algo.units[1].hours) == (2, "GRAPH ALGORITHMS", 9)
    co1 = result.courses[0].outcomes[0]
    assert co1.code == "CO1" and co1.description.endswith("based on the conceptual model")
    assert [o.code for o in result.courses[0].outcomes] == ["CO1", "CO2", "CO3"]


def test_textbooks_and_objectives_are_not_topics() -> None:
    dbms = parse_syllabus(FIXTURE.read_text(encoding="utf-8")).courses[0]
    all_topics = " ".join(t.title for u in dbms.units for t in u.topics)
    assert "Silberschatz" not in all_topics and "fundamentals of data models" not in all_topics


def test_module_style_numeric_units_and_single_course_without_header() -> None:
    text = """Machine Learning (Regulation 2023)
Module 1: Introduction - 6 hours
Learning problems; Types of learning – supervised, unsupervised.
Module 2: Regression
Linear regression, Logistic regression, Regularization (L1, L2).
"""
    course = parse_syllabus(text).courses[0]
    assert course.regulation == "R2023"
    assert [(u.number, u.title, u.hours) for u in course.units] == [(1, "Introduction", 6), (2, "Regression", None)]
    titles = [t.title for t in course.units[1].topics]
    assert titles == ["Linear regression", "Logistic regression", "Regularization (L1, L2)"]
    assert "No course code was detected." in course.warnings


def test_abbreviations_do_not_break_topics() -> None:
    topics = [t.title for t in split_topics("Sorting algorithms e.g. quick sort and merge sort. Hashing")]
    assert topics == ["Sorting algorithms e.g. quick sort and merge sort", "Hashing"]


def test_no_structure_is_reported_not_guessed() -> None:
    result = parse_syllabus("This course covers many interesting ideas about computing.")
    assert result.courses[0].units == []
    assert "No unit structure was found" in result.warnings[0]


def test_non_sequential_units_are_flagged() -> None:
    course = parse_syllabus("UNIT I A\nx – y\nUNIT III C\nz – w\n").courses[0]
    assert any("not sequential" in w for w in course.warnings)


def test_roman_numerals() -> None:
    assert [roman_to_int(x) for x in ("I", "IV", "IX", "XII", "7", "Q")] == [1, 4, 9, 12, 7, None]


# ------------------------------------------------------------------------------------------- extraction
def _pdf_with_text(lines: list[str]) -> bytes:
    """Minimal valid single-page PDF with a text layer (no external generator needed)."""
    ops = "BT /F1 11 Tf 50 780 Td 14 TL " + " ".join(f"({ln}) Tj T*" for ln in lines) + " ET"
    objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        f"<< /Length {len(ops)} >>\nstream\n{ops}\nendstream",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n{body}\nendobj\n".encode("latin-1")
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    out += "".join(f"{o:010d} 00000 n \n" for o in offsets).encode()
    out += f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF".encode()
    return out


def test_pdf_text_extraction_feeds_the_parser() -> None:
    pdf = _pdf_with_text(
        [
            "CS3591 COMPUTER NETWORKS",
            "UNIT I INTRODUCTION 9",
            "Network types - Protocol layering - TCP/IP suite",
            "UNIT II APPLICATION LAYER 9",
            "HTTP - FTP - Email - DNS",
        ]
    )
    extracted = extract_syllabus_text(pdf)
    assert extracted.kind == "pdf" and extracted.pages == 1
    course = parse_syllabus(extracted.text).courses[0]
    assert course.course_code == "CS3591"
    assert [u.title for u in course.units] == ["INTRODUCTION", "APPLICATION LAYER"]
    assert [t.title for t in course.units[1].topics] == ["HTTP", "FTP", "Email", "DNS"]


def test_docx_paragraphs_are_extracted() -> None:
    from docx import Document

    doc = Document()
    for line in ["UNIT I BASICS 6", "Variables – Loops – Functions"]:
        doc.add_paragraph(line)
    buf = io.BytesIO()
    doc.save(buf)
    extracted = extract_syllabus_text(buf.getvalue())
    assert extracted.kind == "docx"
    assert parse_syllabus(extracted.text).courses[0].units[0].topics[2].title == "Functions"


@pytest.mark.parametrize(
    ("data", "message"),
    [(b"", "empty"), (b"PK\x03\x04garbage-zip", "docx"), (b"\x89PNG\r\n\x1a\n\x00\x00\xff\xfe\x00", "Unsupported")],
)
def test_bad_files_are_rejected(data: bytes, message: str) -> None:
    with pytest.raises(ExtractionError, match=message):
        extract_syllabus_text(data)


def test_scanned_pdf_without_text_layer_is_explained() -> None:
    with pytest.raises(ExtractionError, match="scanned"):
        extract_syllabus_text(_pdf_with_text([]))


def test_sniff_identifies_by_content_not_name() -> None:
    assert sniff(b"%PDF-1.7 ...") == "pdf"
    assert sniff("UNIT I தமிழ் இலக்கணம்".encode()) == "txt"


# ------------------------------------------------------------------------------------------- matching
SUBJECTS = [
    {"id": "s-dbms", "name": "Database Management Systems", "code": None},
    {"id": "s-algo", "name": "Design and Analysis of Algorithms", "code": "CS3401"},
    {"id": "s-os", "name": "Operating Systems", "code": None},
]


def test_course_code_and_name_matching() -> None:
    courses = [
        {"course_code": "CS3492", "course_title": "DATABASE MANAGEMENT SYSTEMS", "regulation": "R2021"},
        {"course_code": "CS3401", "course_title": "ALGORITHMS", "regulation": "R2021"},
        {"course_code": "MA3354", "course_title": "DISCRETE MATHEMATICS", "regulation": "R2021"},
    ]
    s = suggest(courses, SUBJECTS, "R2021")
    assert (s[0].subject_id, s[0].status) == ("s-dbms", "matched")
    assert (s[1].subject_id, s[1].status, s[1].reasons) == ("s-algo", "matched", ["same course code"])
    assert (s[2].subject_id, s[2].status) == (None, "unmatched")


def test_wrong_regulation_always_needs_confirmation() -> None:
    s = suggest([{"course_code": None, "course_title": "Operating Systems", "regulation": "R2017"}], SUBJECTS, "R2021")
    assert s[0].subject_id == "s-os" and s[0].status == "needs_confirmation"
    assert "differs" in s[0].warnings[0]


def test_one_subject_is_not_assigned_twice() -> None:
    courses = [{"course_title": "Operating Systems"}, {"course_title": "Operating Systems Lab"}]
    s = suggest(courses, SUBJECTS, None)
    assert s[0].subject_id == "s-os" and s[1].subject_id != "s-os"


def test_abbreviations_expand_for_similarity() -> None:
    assert name_similarity("DBMS", "Database Management Systems") >= 0.75
    assert name_similarity("Computer Networks", "Operating Systems") < 0.45


def test_a_dash_inside_brackets_does_not_cut_a_topic() -> None:
    """Anna University CS3591, unit I: the four mail protocols belong to one topic."""
    topics = [t.title for t in split_topics(
        "HTTP \u2013 FTP \u2013 Email protocols (SMTP \u2013 POP3 \u2013 IMAP \u2013 MIME) \u2013 DNS")]
    assert topics == ["HTTP", "FTP", "Email protocols (SMTP \u2013 POP3 \u2013 IMAP \u2013 MIME)", "DNS"]
    # a bracket that is never closed (bad scan) must not swallow the rest of the unit
    assert [t.title for t in split_topics("Framing (bits \u2013 Flow control \u2013 HDLC")][-2:] == ["Flow control", "HDLC"]
