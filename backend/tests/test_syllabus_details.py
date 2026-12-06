"""07R fix: whole-syllabus parsing (new code formats, units without "UNIT", labs, CO levels, books, web
resources), per-page extraction reports with OCR for pages without a text layer, and OCR layout repair."""

from pathlib import Path

import pytest

from app.curriculum import extract as extract_mod
from app.curriculum import ocr
from app.curriculum.extract import ExtractionError, extract_syllabus_text, strip_running_lines
from app.curriculum.ocr import Box, OcrPage, assemble_lines, build_vocabulary, repair_spacing, segment
from app.curriculum.parser import parse_syllabus, split_topics

FIXTURE = Path(__file__).parent / "fixtures" / "syllabus_r2025_layout.txt"


@pytest.fixture(scope="module")
def courses():
    return parse_syllabus(FIXTURE.read_text(encoding="utf-8")).courses


# ------------------------------------------------------------------------------------------- parser
def test_new_style_course_headers_with_sdg_and_ltpc(courses) -> None:
    aia, rdbms = courses
    assert (aia.course_code, aia.course_title) == ("25ADC01", "ARTIFICIAL INTELLIGENCE AND APPLICATIONS")
    assert (aia.lecture, aia.tutorial, aia.practical, aia.credits) == (2, 0, 2, 3.0)
    assert (rdbms.course_code, rdbms.course_title) == ("25IT301", "RELATIONAL DATABASE MANAGEMENT")
    assert (rdbms.lecture, rdbms.tutorial, rdbms.practical, rdbms.credits) == (3, 0, 2, 4.0)


def test_units_tools_and_repeated_unit_number_is_renumbered(courses) -> None:
    aia = courses[0]
    assert [(u.number, u.title, u.hours) for u in aia.units] == [
        (1, "ARTIFICIAL INTELLIGENCE", 6),
        (2, "PROBLEM SOLVING & SEARCH TECHNIQUES", 6),
        (3, "KNOWLEDGE REPRESENTATION & REASONING", 6),  # printed (or OCR'd) as a second "UNIT II"
    ]
    assert aia.units[0].tools == ["Python", "Jupyter Notebook", "Google Colab"]
    assert aia.units[2].tools == ["Prolog", "CLIPS"]
    assert any("numbered in sequence" in w for w in aia.warnings)
    unit1 = [t.title for t in aia.units[0].topics]
    assert "AI in healthcare, finance, and industry" in unit1  # an inline enumeration stays one topic
    assert "Types of agents" in unit1 and not any("Tools" in t for t in unit1)
    game = next(t for t in aia.units[1].topics if t.title == "Game playing")
    assert game.subtopics == ["Minimax algorithm", "Alpha-Beta pruning"]  # hyphen kept across the line break


def test_units_without_the_word_unit_are_detected(courses) -> None:
    rdbms = courses[1]
    assert [(u.number, u.title, u.hours) for u in rdbms.units] == [
        (1, "DBMS FUNDAMENTALS AND DATA MODELS", 9),
        (2, "DATABASE QUERYING AND ADVANCED SQL", 12),
    ]
    assert [(t.title, t.subtopics) for t in rdbms.units[1].topics] == [
        ("Keys", ["Primary Key", "Foreign Key"]),
        ("SQL Basics", ["DDL", "DML"]),
        ("Joins", ["Inner", "Outer"]),
    ]
    assert rdbms.theory_hours == 45 and not rdbms.warnings


def test_objectives_labs_hours_outcome_levels_and_resources(courses) -> None:
    aia = courses[0]
    assert aia.objectives == [
        "To introduce the fundamentals and history of Artificial Intelligence.",
        "To write search programs using BFS, DFS, and heuristic functions.",
    ]
    assert aia.practicals == [
        "Implementation of BFS and DFS algorithms",
        "Solve Water Jug / 8-Queens problem using Python",
        "Mini project on AI application",
    ]
    assert (aia.theory_hours, aia.practical_hours) == (30, 60)
    assert [(o.code, o.level) for o in aia.outcomes] == [("CO1", "U"), ("CO2", "AP")]
    assert aia.outcomes[1].description.endswith("apply suitable algorithms")
    by_kind = {}
    for r in aia.resources:
        by_kind.setdefault(r.kind, []).append(r)
    assert [r.text for r in by_kind["tool"]] == ["PyTorch", "TensorFlow"]
    assert by_kind["textbook"][0].text.endswith("4th Edition, Pearson, 2021.")
    assert by_kind["reference"][0].text.startswith("Tom M. Mitchell")
    assert [r.url for r in by_kind["web"]] == ["https://ocw.mit.edu", "https://www.kaggle.com"]
    # Signature/department stamp lines are not resources or topics.
    assert not any("Head of the Department" in r.text for r in aia.resources)


def test_run_on_label_lists_become_separate_topics() -> None:
    topics = split_topics("Functional Dependencies, Normal Forms: 1NF, 2NF, Indexing: B+ Tree, Hashing")
    assert [(t.title, t.subtopics) for t in topics] == [
        ("Functional Dependencies", []),
        ("Normal Forms", ["1NF", "2NF"]),
        ("Indexing", ["B+ Tree", "Hashing"]),
    ]


def _header_table_docx() -> bytes:
    """A Word syllabus shaped like Anna University R2025 25CYC02: the course header is a table above the units."""
    import io

    from docx import Document

    doc = Document()
    table = doc.add_table(rows=2, cols=4)
    for r, ltpc in enumerate(("L T P C", "2 0 2 3")):
        table.cell(r, 0).text, table.cell(r, 1).text = "25CYC02", "SDG: 4,9,8,11"
        table.cell(r, 2).text, table.cell(r, 3).text = "NETWORKING AND COMMUNICATION", ltpc
    for line in (
        "COURSE OBJECTIVES",
        "1. Understand fundamentals of data communication. 2. Analyze transmission media and MAC protocols. "
        "3. Apply network layer concepts. COURSE CONTENTS:",
        "MODULE I FUNDAMENTALS OF NETWORKING 6",
        "Data Communication concepts – Network criteria – The OSI Reference Model",
        "MODULE II NETWORK LAYER 6",
        "Switching techniques: Circuit and Packet switching, IPv4 and IPv6 addressing, Subnetting, Routing "
        "concepts: RIP, OSPF. Introduction to Software Defined Networking (SDN), Case Study: IP address planning",
        "MODULE III APPLICATION LAYER 6",
        "Network security basics: Securing web applications, Mobile security, Data privacy, Introduction to "
        "Network Automation using Python",
        "TOTAL PERIODS (Theory): 30",
        "List of Experiments:",
        "1. Demonstrate network tools such as Ping. 2. Build simple LANs using simulator",
        "3. Simulate a wireless network",
        "TOTAL PERIODS (Lab): 30",
        "COURSE OUTCOMES",
        "CO 1 Explain data communication fundamentals. [U]",
        "CO 2 Apply IP addressing and subnetting. [AP]",
        "CO 3 Analyze TCP and UDP operations and QoS. [A]",
    ):
        doc.add_paragraph(line)
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def test_word_header_table_is_read_in_document_order() -> None:
    text = extract_syllabus_text(_header_table_docx()).text
    assert text.index("NETWORKING AND COMMUNICATION") < text.index("MODULE I")
    assert "25CYC02 SDG: 4,9,8,11 NETWORKING AND COMMUNICATION 2 0 2 3" in text  # one line per row, no repeats

    (course,) = parse_syllabus(text).courses
    assert (course.course_code, course.course_title) == ("25CYC02", "NETWORKING AND COMMUNICATION")
    assert (course.lecture, course.practical, course.credits) == (2, 2, 3.0)
    assert (course.theory_hours, course.practical_hours) == (30, 30)  # "(Theory)" / "(Lab)" totals
    assert [u.title for u in course.units] == ["FUNDAMENTALS OF NETWORKING", "NETWORK LAYER", "APPLICATION LAYER"]
    # Inline "1. … 2. … 3. …" lists split, and the trailing "COURSE CONTENTS:" heading is dropped.
    assert len(course.objectives) == 3 and course.objectives[-1].endswith("network layer concepts.")
    assert len(course.practicals) == 3
    # "[U]" brackets as well as "(U)"; beside "AP" (Apply) a bare "A" is Analyse.
    assert [o.level for o in course.outcomes] == ["U", "AP", "AN"]


def test_a_syllabus_uploaded_as_a_material_is_recognised() -> None:
    from app.curriculum.detect import is_syllabus_document

    outline = extract_syllabus_text(_header_table_docx()).text
    assert is_syllabus_document([outline])
    chapter = ("Subnetting divides one IP network into smaller networks. A /27 prefix leaves 5 host bits, so each "
               "subnet has 32 addresses and 30 usable hosts. Example: 192.168.10.75/27 is in 192.168.10.64. ") * 20
    assert not is_syllabus_document([chapter])
    # Lecture slides that open with the course outcomes and units are still teaching material (long document).
    assert not is_syllabus_document([outline] + [chapter] * 10)
    assert not is_syllabus_document([])


def test_a_case_study_keeps_its_whole_title() -> None:
    """Found 2026-12-06: "Case Study: IP address planning …" became a topic called only "Case Study"."""
    topics = split_topics("Data privacy, Case Study: Impact of 5G and Edge Computing on future networks. "
                          "Mini project: Chat server, File transfer tool")
    assert [(t.title, t.subtopics) for t in topics] == [
        ("Data privacy", []),
        ("Case Study: Impact of 5G and Edge Computing on future networks", []),
        ("Mini project: Chat server", []),
        ("Mini project: File transfer tool", []),
    ]


def test_label_pairs_and_introductions_start_new_topics() -> None:
    topics = split_topics(
        "Switching techniques: Circuit and Packet switching, IPv4 and IPv6 addressing, Subnetting, Routing "
        "concepts: RIP, OSPF. Introduction to Software Defined Networking (SDN)"
    )
    assert [(t.title, t.subtopics) for t in topics] == [
        ("Switching techniques", ["Circuit and Packet switching"]),
        ("IPv4 and IPv6 addressing", []),
        ("Subnetting", []),
        ("Routing concepts", ["RIP", "OSPF"]),
        ("Introduction to Software Defined Networking (SDN)", []),
    ]
    security = split_topics(
        "Network security basics: Securing web applications, Mobile security, Data privacy, Introduction to "
        "Network Automation using Python"
    )
    assert [(t.title, t.subtopics) for t in security] == [
        ("Network security basics", ["Securing web applications", "Mobile security", "Data privacy"]),
        ("Introduction to Network Automation using Python", []),
    ]
    # An ordinary label list is unchanged.
    assert [t.subtopics for t in split_topics("Indexing: B+ Tree and Hashing, Bitmaps")] == [
        ["B+ Tree and Hashing", "Bitmaps"]
    ]


def test_ordinary_ltpc_line_is_not_a_unit() -> None:
    course = parse_syllabus("DATABASE MANAGEMENT SYSTEMS 3 0 0 3\nUNIT I BASICS 9\nKeys - Joins\n").courses[0]
    assert [u.title for u in course.units] == ["BASICS"]


# ------------------------------------------------------------------------------------------- OCR repair
def test_glued_capitals_are_split_with_the_documents_own_words() -> None:
    vocab = build_vocabulary("problem-solving techniques; course outcomes; web resources; Neural networks")
    assert repair_spacing("UNITII-PROBLEMSOLVING&SEARCHTECHNIQUES 6", vocab) == (
        "UNIT II – PROBLEM SOLVING & SEARCH TECHNIQUES 6"
    )
    assert repair_spacing("COURSEOUTCOMES", vocab) == "COURSE OUTCOMES"
    assert repair_spacing("TotalHours:30Periods", vocab) == "Total Hours: 30 Periods"
    assert repair_spacing("AI Tools: TensorFlow, PyTorch", vocab) == "AI Tools: TensorFlow, PyTorch"
    assert repair_spacing("Al Tools: OpenCV", vocab) == "AI Tools: OpenCV"
    assert repair_spacing("25ADC01 L T P C", vocab) == "25ADC01 L T P C"
    assert repair_spacing("1. Russell, 6th Edition", vocab) == "1. Russell, 6th Edition"
    assert repair_spacing("2.[ Denis Rothman", vocab) == "2. Denis Rothman"
    assert repair_spacing("https://www.kaggle.com", vocab) == "https://www.kaggle.com"
    assert segment("XQZWVKPLMNRT", vocab) is None  # unexplainable runs are left untouched


def test_outcome_table_rows_are_reassembled() -> None:
    def b(x0, y0, x1, text):
        return Box(x0, y0, x1, y0 + 20, text, 0.95)

    boxes = [
        b(40, 100, 160, "COURSE OUTCOMES"),
        b(220, 140, 900, "Understand the fundamental concepts of AI,"),
        b(100, 155, 150, "CO 1"),
        b(1150, 156, 1170, "U"),
        b(220, 172, 700, "agents and problem solving."),
        b(220, 230, 900, "Apply machine learning algorithms such as"),
        b(100, 245, 150, "CO2"),
        b(1150, 245, 1180, "AP"),
        b(220, 262, 600, "regression for data analysis."),
    ]
    assert assemble_lines(boxes) == [
        "COURSE OUTCOMES",
        "CO1: Understand the fundamental concepts of AI, agents and problem solving. (U)",
        "CO2: Apply machine learning algorithms such as regression for data analysis. (AP)",
    ]


# ------------------------------------------------------------------------------------------- extraction
def _pdf(pages: list[str]) -> bytes:
    """Multi-page PDF; each entry is a raw content stream (text operators or vector drawing)."""
    kids = " ".join(f"{3 + 2 * i} 0 R" for i in range(len(pages)))
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>"]
    font = 3 + 2 * len(pages)
    for i, ops in enumerate(pages):
        objs.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 {font} 0 R >> >> "
            f"/Contents {4 + 2 * i} 0 R >>"
        )
        objs.append(f"<< /Length {len(ops)} >>\nstream\n{ops}\nendstream")
    objs.append("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    out, offsets = b"%PDF-1.4\n", []
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n{body}\nendobj\n".encode("latin-1")
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    out += "".join(f"{o:010d} 00000 n \n" for o in offsets).encode()
    out += f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF".encode()
    return out


TEXT_PAGE = "BT /F1 11 Tf 50 780 Td 14 TL (UNIT I BASICS 9) Tj T* (Variables - Loops - Functions) Tj T* ET"
# Text "flattened" into drawn outlines: lots of path operators, no text operators.
SHAPES_PAGE = "0 0 0 rg\n" + "".join(f"{i % 500} {i % 700} m {i % 500 + 3} {i % 700} l {i % 500} {i % 700 + 4} l h f\n"
                                      for i in range(200))


def test_pages_without_text_are_reported_when_ocr_is_unavailable(monkeypatch) -> None:
    monkeypatch.setattr(ocr, "ocr_available", lambda: False)
    result = extract_syllabus_text(_pdf([SHAPES_PAGE, TEXT_PAGE]))
    assert [(r.page, r.method, r.reason) for r in result.page_reports] == [(1, "unreadable", "shapes"), (2, "text", None)]
    assert any("Page(s) 1 could not be read" in w for w in result.warnings)
    assert "UNIT I BASICS 9" in result.text


def test_pages_without_text_are_read_with_ocr(monkeypatch) -> None:
    monkeypatch.setattr(ocr, "ocr_available", lambda: True)
    calls = []

    def fake_ocr(data: bytes, pages: list[int]) -> dict[int, OcrPage]:
        calls.append(pages)
        return {1: OcrPage(text="25ADC01 L T P C\nARTIFICIAL INTELLIGENCE\nUNIT I – AGENTS 6\nAgents - Search", confidence=0.97,
                           lines=4)}

    monkeypatch.setattr(ocr, "ocr_pdf_pages", fake_ocr)
    result = extract_syllabus_text(_pdf([SHAPES_PAGE, TEXT_PAGE]))
    assert calls == [[1]]
    assert [(r.page, r.method, r.confidence) for r in result.page_reports] == [(1, "ocr", 0.97), (2, "text", None)]
    assert any("read with OCR" in w for w in result.warnings)
    courses = parse_syllabus(result.text).courses
    assert courses[0].course_code == "25ADC01" and courses[0].units[0].title == "AGENTS"


def test_fully_unreadable_pdf_is_explained(monkeypatch) -> None:
    monkeypatch.setattr(ocr, "ocr_available", lambda: False)
    with pytest.raises(ExtractionError, match="original Word/PDF"):
        extract_syllabus_text(_pdf([SHAPES_PAGE]))


def test_running_headers_footers_and_page_numbers_are_removed() -> None:
    pages = [
        "Sri Example College Batch: 2025-2029\nUNIT I A 6\nx - y\n72\nB.Tech - AI and Data Science",
        "Sri Example College Batch: 2025-2029\nUNIT II B 6\nz - w\nPage 73\nB.Tech - AI and Data Science",
    ]
    cleaned = strip_running_lines(pages)
    assert cleaned == ["UNIT I A 6\nx - y", "UNIT II B 6\nz - w"]


def test_ocr_module_reports_availability() -> None:
    assert isinstance(extract_mod.ocr.ocr_available(), bool)
