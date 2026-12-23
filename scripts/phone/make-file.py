#!/usr/bin/env python3
"""
Builds a Word, Excel, PowerPoint, CSV or web page file from structured content.

The content only describes text, lists, tables and slides. Nothing in it is ever run, and nothing in the
finished file loads anything from outside: web pages have no scripts, and Excel formulas are limited to
a list of plain calculations.

Usage: make-file.py <kind> <output path>   with the content as JSON on stdin
Prints {"ok": true} or {"ok": false, "error": "..."}.
"""

import csv
import datetime
import html
import json
import os
import re
import sys

FORMULAS = set("""ABS AND AVERAGE AVERAGEIF AVERAGEIFS CEILING CONCAT CONCATENATE COUNT COUNTA COUNTBLANK COUNTIF COUNTIFS
DATE DATEDIF DAY DAYS EDATE EOMONTH EXP FALSE FIND FLOOR HLOOKUP HOUR IF IFERROR IFNA IFS INDEX INT ISBLANK ISNUMBER
ISTEXT LARGE LEFT LEN LN LOG LOG10 LOOKUP LOWER MATCH MAX MAXIFS MEDIAN MID MIN MINIFS MINUTE MOD MODE MONTH NETWORKDAYS
NOT NOW OR PERCENTILE PI PMT POWER PRODUCT PROPER QUARTILE RANK RIGHT ROUND ROUNDDOWN ROUNDUP ROW ROWS COLUMN COLUMNS
SEARCH SMALL SQRT STDEV SUBSTITUTE SUM SUMIF SUMIFS SUMPRODUCT SWITCH TEXT TIME TODAY TRIM TRUE UPPER VALUE VAR
VLOOKUP WEEKDAY WEEKNUM WORKDAY XLOOKUP YEAR""".split())
ACCENT = "2A67B7"


class Bad(Exception):
    pass


def text(value, limit=20000):
    if value is None:
        return ""
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if not isinstance(value, (str, int, float)):
        raise Bad("Expected text, but got a list or object")
    s = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\ud800-\udfff]", "", str(value))
    return s[:limit]


def listed(value, what, limit):
    if not isinstance(value, list) or not value:
        raise Bad(f'"{what}" must be a list with something in it')
    if len(value) > limit:
        raise Bad(f'"{what}" can have at most {limit} entries')
    return value


def table(value):
    rows = [listed(r, "table row", 20) for r in listed(value, "table", 300)]
    width = max(len(r) for r in rows)
    return [[text(c, 2000) for c in r] + [""] * (width - len(r)) for r in rows]


def runs(s):
    """Splits **bold**, *italic* and [text](https://address) into (text, bold, italic, address)."""
    out, at = [], 0
    for m in re.finditer(r"\*\*(.+?)\*\*|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])|\[([^\]\n]+)\]\((https?://[^\s()]+)\)", s):
        if m.start() > at:
            out.append((s[at:m.start()], False, False, ""))
        if m.group(1):
            out.append((m.group(1), True, False, ""))
        elif m.group(2):
            out.append((m.group(2), False, True, ""))
        else:
            out.append((m.group(3), False, False, m.group(4)))
        at = m.end()
    if at < len(s):
        out.append((s[at:], False, False, ""))
    return out or [("", False, False, "")]


def blocks(content):
    """One shape for documents and web pages: (type, value)."""
    out = []
    for b in listed(content.get("blocks"), "blocks", 600):
        if not isinstance(b, dict):
            raise Bad('Each block must be an object like {"p":"text"}')
        if "h" in b or "h2" in b:
            out.append(("h" if "h" in b else "h2", text(b.get("h", b.get("h2")), 300)))
        elif "p" in b:
            out.append(("p", text(b["p"])))
        elif "list" in b:
            out.append(("ol" if b.get("numbered") else "ul", [text(i, 4000) for i in listed(b["list"], "list", 200)]))
        elif "table" in b:
            out.append(("table", table(b["table"])))
        else:
            raise Bad("Unknown block. Use h, h2, p, list or table")
    return out


# ---- Word ----

def docx(content, path):
    from docx import Document
    from docx.opc.constants import RELATIONSHIP_TYPE
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor

    doc = Document()
    doc.styles["Normal"].font.name = "Calibri"
    doc.styles["Normal"].font.size = Pt(11)

    def fill(par, s, bold=False):
        for t, b, i, url in runs(s):
            if url:
                link = OxmlElement("w:hyperlink")
                link.set(qn("r:id"), doc.part.relate_to(url, RELATIONSHIP_TYPE.HYPERLINK, is_external=True))
                run = par.add_run(t)
                run.font.color.rgb = RGBColor.from_string(ACCENT)
                run.font.underline = True
                link.append(run._r)
                par._p.append(link)
            else:
                run = par.add_run(t)
                run.bold = bold or b or None
                run.italic = i or None

    title = text(content.get("title"), 300)
    if title:
        doc.add_heading(title, 0)
        doc.core_properties.title = title[:250]
    doc.core_properties.author = "Toad"
    if content.get("subtitle"):
        doc.add_paragraph(text(content["subtitle"], 500), style="Subtitle")
    for kind, v in blocks(content):
        if kind in ("h", "h2"):
            doc.add_heading(v, 1 if kind == "h" else 2)
        elif kind == "p":
            for part in re.split(r"\n\s*\n", v):
                fill(doc.add_paragraph(), part)
        elif kind in ("ul", "ol"):
            first = None
            for item in v:
                par = doc.add_paragraph(style="List Bullet" if kind == "ul" else "List Number")
                fill(par, item)
                first = first or par
            if kind == "ol":
                restart(doc, first, v)
        else:
            t = doc.add_table(rows=len(v), cols=len(v[0]))
            t.style = "Light Grid Accent 1"
            for r, row in enumerate(v):
                for c, cell in enumerate(row):
                    fill(t.cell(r, c).paragraphs[0], cell, bold=r == 0)
            doc.add_paragraph()
    doc.save(path)


def restart(doc, first, items):
    """Word keeps counting across lists that share a style, so each numbered list gets its own count."""
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    numbering = doc.part.numbering_part.numbering_definitions._numbering
    style_num = doc.styles["List Number"].element.pPr.numPr.numId.val
    abstract = next(n for n in numbering.num_lst if n.numId == style_num).abstractNumId.val
    num = numbering.add_num(abstract)
    num.add_lvlOverride(ilvl=0).add_startOverride(1)
    par = first._p
    for _ in items:
        pr = par.get_or_add_pPr().get_or_add_numPr()
        pr.get_or_add_ilvl().val = 0
        pr.get_or_add_numId().val = num.numId
        par = par.getnext()


# ---- Excel ----

def formula(s):
    bare = re.sub(r'"[^"]*"', '""', s[1:])
    if re.search(r"[\[\]|{}\\]|://", re.sub(r"'[^']*'!", "", bare)) or "[" in s:
        raise Bad(f"This formula reaches outside the file, which isn't allowed: {s[:80]}")
    for name in re.findall(r"([A-Za-z_][A-Za-z0-9_.]*)\s*\(", bare):
        if name.upper() not in FORMULAS:
            raise Bad(f"The formula {name.upper()} isn't allowed. Use plain calculations such as SUM, IF or AVERAGE")
    return s


def xlsx(content, path):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    book = Workbook()
    book.remove(book.active)
    for n, sheet in enumerate(listed(content.get("sheets"), "sheets", 20)):
        if not isinstance(sheet, dict):
            raise Bad('Each sheet must be an object like {"name":"","rows":[[]]}')
        name = re.sub(r"[\[\]:*?/\\']", " ", text(sheet.get("name"), 31)).strip() or f"Sheet {n + 1}"
        ws = book.create_sheet(name)
        rows = listed(sheet.get("rows"), "rows", 5000)
        widths = {}
        for r, row in enumerate(rows, 1):
            for c, v in enumerate(listed(row, "row", 60) if row else [], 1):
                cell = ws.cell(r, c)
                if isinstance(v, str) and v.startswith("=") and len(v) > 1:
                    cell.value = formula(text(v, 1000))
                    shown = 10
                elif isinstance(v, (int, float)) and not isinstance(v, bool):
                    cell.value = v
                    shown = len(str(v))
                elif isinstance(v, str) and re.fullmatch(r"\d{4}-\d\d-\d\d", v):
                    try:
                        cell.value = datetime.date.fromisoformat(v)
                        cell.number_format = "d mmm yyyy"
                    except ValueError:
                        cell.value = v
                    shown = 12
                else:
                    cell.value = text(v, 5000)
                    cell.data_type = "s"
                    shown = max((len(x) for x in str(cell.value).split("\n")), default=0)
                    cell.alignment = Alignment(wrap_text=shown > 50, vertical="top")
                widths[c] = max(widths.get(c, 8), min(shown + 2, 52))
        if len(rows) > 1 and rows[0] and all(isinstance(v, str) and not v.startswith("=") for v in rows[0]):
            for cell in ws[1]:
                cell.font = Font(bold=True, color="FFFFFF")
                cell.fill = PatternFill("solid", fgColor=ACCENT)
            ws.freeze_panes = "A2"
        for c, w in widths.items():
            ws.column_dimensions[get_column_letter(c)].width = w
    book.properties.creator = "Toad"
    book.save(path)


# ---- PowerPoint ----

def pptx(content, path):
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.util import Inches, Pt

    deck = Presentation()
    deck.slide_width, deck.slide_height = Inches(13.333), Inches(7.5)
    dark, accent = RGBColor(0x23, 0x24, 0x2A), RGBColor.from_string(ACCENT)

    def fill(frame, items, size):
        frame.word_wrap = True
        for i, item in enumerate(items):
            par = frame.paragraphs[0] if i == 0 else frame.add_paragraph()
            par.space_after = Pt(size * 0.45)
            for t, b, it, url in runs(item):
                run = par.add_run()
                run.text = t
                run.font.size, run.font.bold, run.font.italic = Pt(size), b or None, it or None
                run.font.color.rgb = dark
                if url:
                    run.hyperlink.address = url

    def place(shape, left, top, width, height):
        shape.left, shape.top, shape.width, shape.height = Inches(left), Inches(top), Inches(width), Inches(height)

    def heading(slide, s, size, top, height):
        place(slide.shapes.title, 0.8, top, 11.7, height)
        fill(slide.shapes.title.text_frame, [s], size)
        slide.shapes.title.text_frame.paragraphs[0].alignment = 1
        slide.shapes.title.text_frame.paragraphs[0].runs[0].font.bold = True
        bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Inches(0.22), deck.slide_height)
        bar.fill.solid()
        bar.fill.fore_color.rgb = accent
        bar.line.fill.background()

    title = text(content.get("title"), 200)
    if title:
        s = deck.slides.add_slide(deck.slide_layouts[0])
        heading(s, title, 44, 2.3, 1.6)
        sub = s.placeholders[1]
        if content.get("subtitle"):
            place(sub, 0.8, 4.0, 11.7, 1.2)
            fill(sub.text_frame, [text(content["subtitle"], 400)], 22)
            sub.text_frame.paragraphs[0].alignment = 1
        else:
            sub._element.getparent().remove(sub._element)
    for slide in listed(content.get("slides"), "slides", 40):
        if not isinstance(slide, dict):
            raise Bad('Each slide must be an object like {"title":"","points":[]}')
        points = [text(p, 600) for p in slide.get("points") or []]
        if len(points) > 9:
            raise Bad("At most 9 points on a slide. Split it into two")
        rows = table(slide["table"]) if slide.get("table") else None
        if rows and len(rows) > 12:
            raise Bad("At most 12 table rows on a slide")
        s = deck.slides.add_slide(deck.slide_layouts[1])
        heading(s, text(slide.get("title"), 200) or " ", 32, 0.45, 1.0)
        body = s.placeholders[1]
        if points:
            total = sum(len(p) // 75 + 1 for p in points)
            place(body, 0.8, 1.6, 11.7, min(0.5 * total + 0.2, 2.6) if rows else 5.3)
            fill(body.text_frame, points, 24 if total <= 7 and not rows else 20 if total <= 11 else 16)
        else:
            body._element.getparent().remove(body._element)
        if rows:
            top = 1.9 + min(0.5 * total + 0.2, 2.6) if points else 1.7
            grid = s.shapes.add_table(len(rows), len(rows[0]), Inches(0.8), Inches(top), Inches(11.7), Inches(0.4 * len(rows))).table
            for r, row in enumerate(rows):
                for c, v in enumerate(row):
                    fill(grid.cell(r, c).text_frame, [v], 14)
                    if r == 0:
                        for run in grid.cell(r, c).text_frame.paragraphs[0].runs:
                            run.font.bold, run.font.color.rgb = True, RGBColor(255, 255, 255)
        if slide.get("notes"):
            s.notes_slide.notes_text_frame.text = text(slide["notes"], 5000)
    deck.core_properties.author, deck.core_properties.title = "Toad", title
    deck.save(path)


# ---- CSV and web page ----

def csv_file(content, path):
    def safe(v):
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            return v
        s = text(v, 5000)
        # A spreadsheet would run these as formulas.
        return "'" + s if s[:1] in "=+-@\t\r" and s and not re.fullmatch(r"[+-]?[\d.,]+%?", s) else s
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        csv.writer(f).writerows([[safe(v) for v in row] for row in listed(content.get("rows"), "rows", 20000) if isinstance(row, list)])


CSS = """:root{color-scheme:light dark;--ink:#1d1e22;--dim:#62646d;--line:#dfe0e4;--bg:#fff;--accent:#2a67b7;--soft:#f4f5f7}
@media(prefers-color-scheme:dark){:root{--ink:#ececef;--dim:#a2a4ad;--line:#33353c;--bg:#17181b;--accent:#8ab6ee;--soft:#202226}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 system-ui,sans-serif}
main{max-width:720px;margin:auto;padding:40px 22px 80px}h1{font-size:34px;line-height:1.15;letter-spacing:-.02em;margin:0 0 8px;text-wrap:balance}
h2{font-size:23px;line-height:1.25;margin:40px 0 8px}h3{font-size:18px;margin:28px 0 4px}p{margin:0 0 14px}.sub{color:var(--dim);font-size:19px}
ul,ol{padding-left:22px;margin:0 0 16px}li{margin:4px 0}a{color:var(--accent)}.t{overflow-x:auto;margin:0 0 20px}
table{border-collapse:collapse;width:100%;font-size:15px}th,td{text-align:left;vertical-align:top;padding:9px 12px;border-bottom:1px solid var(--line)}th{background:var(--soft)}"""


def page(content, path):
    def inline(s):
        out = ""
        for t, b, i, url in runs(s):
            t = html.escape(t).replace("\n", "<br>")
            out += f'<a href="{html.escape(url)}" rel="noopener noreferrer">{t}</a>' if url else f"<b>{t}</b>" if b else f"<em>{t}</em>" if i else t
        return out
    title = text(content.get("title"), 300)
    body = [f"<h1>{html.escape(title)}</h1>"] if title else []
    if content.get("subtitle"):
        body.append(f'<p class="sub">{inline(text(content["subtitle"], 500))}</p>')
    for kind, v in blocks(content):
        if kind in ("h", "h2"):
            body.append(f"<{'h2' if kind == 'h' else 'h3'}>{html.escape(v)}</{'h2' if kind == 'h' else 'h3'}>")
        elif kind == "p":
            body += [f"<p>{inline(p)}</p>" for p in re.split(r"\n\s*\n", v)]
        elif kind in ("ul", "ol"):
            body.append(f"<{kind}>{''.join(f'<li>{inline(i)}</li>' for i in v)}</{kind}>")
        else:
            rows = ["<tr>" + "".join(f"<{'th' if r == 0 else 'td'}>{inline(c)}</{'th' if r == 0 else 'td'}>" for c in row) + "</tr>" for r, row in enumerate(v)]
            body.append(f'<div class="t"><table>{"".join(rows)}</table></div>')
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(f'<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
                f'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'
                f"<title>{html.escape(title) or 'Page'}</title><style>{CSS}</style></head><body><main>\n" + "\n".join(body) + "\n</main></body></html>\n")


KINDS = {"docx": docx, "xlsx": xlsx, "pptx": pptx, "csv": csv_file, "html": page}


def main():
    kind, path = sys.argv[1], sys.argv[2]
    part = os.path.join(os.path.dirname(path), f".making-{os.getpid()}.{kind}")
    try:
        content = json.loads(sys.stdin.buffer.read().decode("utf-8", "replace"))
        if kind not in KINDS or not isinstance(content, dict):
            raise Bad("Unknown kind of file, or the content isn't an object")
        KINDS[kind](content, part)
        os.replace(part, path)  # the old file stays until the new one is complete
        print(json.dumps({"ok": True}))
    except Bad as err:
        print(json.dumps({"ok": False, "error": str(err)}))
    except Exception as err:  # a library problem: say what, never where
        print(json.dumps({"ok": False, "error": f"The file could not be built ({type(err).__name__}: {str(err)[:200]})"}))
    finally:
        if os.path.exists(part):
            os.remove(part)


if __name__ == "__main__":
    main()
