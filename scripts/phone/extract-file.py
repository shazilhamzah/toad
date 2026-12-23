#!/usr/bin/env python3
"""
Lightweight, zero-dependency (+ optional pdftotext) file text extractor
for the Redmi Note 13 Pro Homelab Duet Co-Pilot.

Supports:
  - Plain text / code / CSV / Markdown / JSON / HTML / XML
  - Excel (.xlsx) via stdlib zipfile + XML (all sheets, formatted as tables)
  - Word (.docx) via stdlib zipfile + XML (paragraphs + tables)
  - PowerPoint (.pptx) via stdlib zipfile + XML (text of each slide)
  - PDF (.pdf) via poppler `pdftotext -layout` (fallback: pypdf/pdfplumber if installed)
  - Images (.png/.jpg/.jpeg/.webp) -> metadata notice for multimodal / follow-up

Usage:
  python3 extract-file.py <file_path> [--max-chars 28000]
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile

TEXT_EXTS = {
    ".txt", ".md", ".csv", ".tsv", ".json", ".yaml", ".yml", ".toml", ".ini",
    ".log", ".py", ".js", ".ts", ".jsx", ".tsx", ".java", ".c", ".cpp", ".h",
    ".hpp", ".cs", ".go", ".rs", ".sh", ".ps1", ".sql", ".html", ".htm", ".xml",
    ".css", ".ics", ".tex", ".env",
}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}


def extract_xlsx(path: str) -> str:
    ns_main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ns_rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    out_parts = []
    with zipfile.ZipFile(path, "r") as zf:
        shared_strings = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.findall(f"{{{ns_main}}}si"):
                texts = [t.text or "" for t in si.iter(f"{{{ns_main}}}t")]
                shared_strings.append("".join(texts))

        # Map sheet names to target xml paths
        sheets = []
        if "xl/workbook.xml" in zf.namelist():
            wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
            rels_map = {}
            if "xl/_rels/workbook.xml.rels" in zf.namelist():
                rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
                for rel in rels_root:
                    rid = rel.attrib.get("Id", "")
                    target = rel.attrib.get("Target", "").lstrip("/")
                    if not target.startswith("xl/"):
                        target = "xl/" + target
                    rels_map[rid] = target
            for sh in wb_root.iter(f"{{{ns_main}}}sheet"):
                name = sh.attrib.get("name", "Sheet")
                rid = sh.attrib.get(f"{{{ns_rel}}}id", "")
                target = rels_map.get(rid)
                if target and target in zf.namelist():
                    sheets.append((name, target))

        if not sheets:
            for name in sorted(zf.namelist()):
                if name.startswith("xl/worksheets/sheet") and name.endswith(".xml"):
                    sheets.append((os.path.basename(name), name))

        def col_to_idx(ref: str) -> int:
            m = re.match(r"([A-Z]+)", ref or "")
            if not m:
                return 0
            idx = 0
            for ch in m.group(1):
                idx = idx * 26 + (ord(ch) - ord("A") + 1)
            return max(0, idx - 1)

        for sheet_name, target in sheets:
            sh_root = ET.fromstring(zf.read(target))
            rows_text = []
            for row in sh_root.iter(f"{{{ns_main}}}row"):
                cells = {}
                max_col = -1
                for c in row.findall(f"{{{ns_main}}}c"):
                    ref = c.attrib.get("r", "")
                    c_idx = col_to_idx(ref) if ref else (max_col + 1)
                    c_type = c.attrib.get("t", "")
                    val = ""
                    if c_type == "inlineStr":
                        val = "".join(t.text or "" for t in c.iter(f"{{{ns_main}}}t"))
                    else:
                        v_el = c.find(f"{{{ns_main}}}v")
                        if v_el is not None and v_el.text is not None:
                            raw = v_el.text
                            if c_type == "s":
                                try:
                                    val = shared_strings[int(raw)]
                                except Exception:
                                    val = raw
                            elif c_type == "b":
                                val = "TRUE" if raw == "1" else "FALSE"
                            else:
                                val = raw
                    val = re.sub(r"\s+", " ", val).strip()
                    if val:
                        cells[c_idx] = val
                        if c_idx > max_col:
                            max_col = c_idx
                if cells and max_col >= 0:
                    line = " | ".join(cells.get(i, "") for i in range(max_col + 1))
                    rows_text.append(line)
            if rows_text:
                out_parts.append(f"=== SHEET: {sheet_name} ===\n" + "\n".join(rows_text))
    return "\n\n".join(out_parts)


def extract_docx(path: str) -> str:
    ns_w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    lines = []
    with zipfile.ZipFile(path, "r") as zf:
        if "word/document.xml" not in zf.namelist():
            return ""
        root = ET.fromstring(zf.read("word/document.xml"))
        body = root.find(f"{{{ns_w}}}body")
        if body is None:
            return ""
        for child in body:
            tag = child.tag.split("}")[-1]
            if tag == "p":
                txt = "".join(t.text or "" for t in child.iter(f"{{{ns_w}}}t")).strip()
                if txt:
                    lines.append(txt)
            elif tag == "tbl":
                for tr in child.findall(f"{{{ns_w}}}tr"):
                    row_cells = []
                    for tc in tr.findall(f"{{{ns_w}}}tc"):
                        cell_txt = " ".join(
                            "".join(t.text or "" for t in p.iter(f"{{{ns_w}}}t")).strip()
                            for p in tc.findall(f"{{{ns_w}}}p")
                        ).strip()
                        row_cells.append(re.sub(r"\s+", " ", cell_txt))
                    if any(row_cells):
                        lines.append(" | ".join(row_cells))
    return "\n".join(lines)


def extract_pptx(path: str) -> str:
    ns_a = "http://schemas.openxmlformats.org/drawingml/2006/main"
    out = []
    with zipfile.ZipFile(path, "r") as zf:
        slides = [(int(m.group(1)), n) for n in zf.namelist() if (m := re.fullmatch(r"ppt/slides/slide(\d+)\.xml", n))]
        for num, name in sorted(slides):
            root = ET.fromstring(zf.read(name))
            lines = ["".join(t.text or "" for t in p.iter(f"{{{ns_a}}}t")).strip() for p in root.iter(f"{{{ns_a}}}p")]
            out.append(f"--- Slide {num} ---\n" + "\n".join(line for line in lines if line))
    return "\n\n".join(out)


def extract_pdf(path: str):
    if shutil.which("pdftotext"):
        proc = subprocess.run(
            ["pdftotext", "-layout", path, "-"],
            capture_output=True,
            text=True,
            timeout=45,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return proc.stdout, "pdftotext-layout"

    for mod_name in ("pypdf", "PyPDF2"):
        try:
            mod = __import__(mod_name)
            reader = mod.PdfReader(path)
            pages = []
            for idx, page in enumerate(reader.pages):
                txt = (page.extract_text() or "").strip()
                if txt:
                    pages.append(f"--- Page {idx + 1} ---\n{txt}")
            if pages:
                return "\n\n".join(pages), mod_name
        except Exception:
            pass

    return "", "pdf-unavailable"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("path", help="Path to file to extract")
    parser.add_argument("--max-chars", type=int, default=28000)
    args = parser.parse_args()

    file_path = os.path.abspath(args.path)
    filename = os.path.basename(file_path)
    ext = os.path.splitext(filename)[1].lower()

    if not os.path.isfile(file_path):
        print(json.dumps({"ok": False, "filename": filename, "error": "File not found"}))
        sys.exit(0)

    size_bytes = os.path.getsize(file_path)
    text = ""
    method = "unknown"

    try:
        if ext in TEXT_EXTS:
            with open(file_path, "r", encoding="utf-8", errors="replace") as f:
                text = f.read()
            method = "utf8-text"
        elif ext == ".xlsx":
            text = extract_xlsx(file_path)
            method = "xlsx-xml"
        elif ext == ".docx":
            text = extract_docx(file_path)
            method = "docx-xml"
        elif ext == ".pptx":
            text = extract_pptx(file_path)
            method = "pptx-xml"
        elif ext == ".pdf":
            text, method = extract_pdf(file_path)
        elif ext in IMAGE_EXTS:
            text = f"[Image file saved at {file_path} ({size_bytes} bytes). Ask the user or inspect visually if OCR text is needed.]"
            method = "image-ref"
        else:
            # Best-effort UTF-8 read if mostly printable
            with open(file_path, "rb") as f:
                raw = f.read(min(size_bytes, 65536))
            try:
                decoded = raw.decode("utf-8")
                text = decoded
                method = "fallback-utf8"
            except Exception:
                text = f"[Binary file {filename} ({ext or 'no ext'}, {size_bytes} bytes) saved at {file_path}.]"
                method = "binary-ref"
    except Exception as exc:
        print(json.dumps({
            "ok": False,
            "filename": filename,
            "ext": ext,
            "size_bytes": size_bytes,
            "error": str(exc),
        }))
        sys.exit(0)

    max_chars = max(1000, min(100000, args.max_chars))
    truncated = len(text) > max_chars
    out_text = text[:max_chars]

    print(json.dumps({
        "ok": True,
        "filename": filename,
        "path": file_path,
        "ext": ext,
        "size_bytes": size_bytes,
        "chars": len(text),
        "truncated": truncated,
        "method": method,
        "text": out_text,
    }))


if __name__ == "__main__":
    main()
