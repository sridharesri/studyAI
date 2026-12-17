"""Document extraction using PyMuPDF (fitz) and python-docx with heading/paragraph preservation and configurable chunking."""

from __future__ import annotations
import hashlib
import io
import math
import os
import re
from typing import Dict, List
import fitz  # PyMuPDF
from docx import Document as DocxDocument


def sanitize_filename(filename: str) -> str:
    base = os.path.basename((filename or "").strip())
    cleaned = re.sub(r"[^a-zA-Z0-9._\-\s]", "_", base).strip(". ")
    return (cleaned or "study_document")[:160]


def clean_text_preserve_paragraphs(raw: str) -> str:
    text = (raw or "").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", text)
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.split("\n")]
    normalized = "\n".join(lines)
    normalized = re.sub(r"\n{3,}", "\n\n", normalized)
    return normalized.strip()


def detect_section_title(text: str, fallback_page: int) -> str:
    for line in [l.strip() for l in text.split("\n") if l.strip()][:8]:
        clean = re.sub(r"^#+\s*", "", line).strip()
        if (
            4 <= len(clean) <= 80
            and not clean.endswith(".")
            and (
                re.match(r"^(chapter|section|unit|module|lecture|part|\d+(\.\d+)*)\b", clean, re.I)
                or line.startswith("#")
                or (clean.isupper() and len(clean.split()) >= 2)
            )
        ):
            return clean
    return f"Page {fallback_page}"


def chunk_pages(pages: List[Dict], max_chars: int = 900, overlap: int = 120) -> List[Dict]:
    bounded_max = max(300, min(2500, int(max_chars or 900)))
    bounded_overlap = max(0, min(bounded_max - 50, int(overlap if overlap is not None else 120)))

    chunks: List[Dict] = []
    idx = 0
    last_section = "Page 1"

    for page in pages:
        page_num = int(page.get("pageNumber", 1))
        raw_page_text = clean_text_preserve_paragraphs(page.get("text", ""))
        if not raw_page_text:
            continue

        detected = detect_section_title(raw_page_text, page_num)
        if detected != f"Page {page_num}":
            last_section = detected
        section_title = last_section if detected == f"Page {page_num}" else detected

        paragraphs = [p.strip() for p in re.split(r"\n{2,}", raw_page_text) if p.strip()]
        if not paragraphs:
            paragraphs = [raw_page_text]

        current_buf = ""
        for para in paragraphs:
            if len(chunks) >= 400:
                break

            candidate = f"{current_buf}\n\n{para}".strip() if current_buf else para
            if len(candidate) <= bounded_max:
                current_buf = candidate
                continue

            if current_buf:
                chunks.append(
                    {
                        "pageNumber": page_num,
                        "chunkIndex": idx,
                        "sectionTitle": section_title,
                        "text": current_buf,
                    }
                )
                idx += 1
                overlap_seed = current_buf[-bounded_overlap:].strip() if bounded_overlap > 0 else ""
                current_buf = f"{overlap_seed}\n\n{para}".strip() if overlap_seed else para
            else:
                current_buf = para

            while len(current_buf) > bounded_max and len(chunks) < 400:
                slice_text = current_buf[:bounded_max].strip()
                if slice_text:
                    chunks.append(
                        {
                            "pageNumber": page_num,
                            "chunkIndex": idx,
                            "sectionTitle": section_title,
                            "text": slice_text,
                        }
                    )
                    idx += 1
                step = max(1, bounded_max - bounded_overlap)
                current_buf = current_buf[step:].strip()

        if current_buf and len(chunks) < 400:
            chunks.append(
                {
                    "pageNumber": page_num,
                    "chunkIndex": idx,
                    "sectionTitle": section_title,
                    "text": current_buf,
                }
            )
            idx += 1

    return chunks


def extract_pdf_bytes(raw: bytes, max_chars: int = 900, overlap: int = 120) -> Dict:
    if not raw:
        raise ValueError("The uploaded PDF file is empty.")

    try:
        doc = fitz.open(stream=raw, filetype="pdf")
    except Exception as exc:
        raise ValueError(f"Could not parse PDF file ({exc}).") from exc

    if getattr(doc, "needs_pass", False):
        raise ValueError("This PDF is password-protected. Remove the password lock before uploading.")

    pages: List[Dict] = []
    for i, page in enumerate(doc):
        text = clean_text_preserve_paragraphs(page.get_text("text") or "")
        pages.append({"pageNumber": i + 1, "text": text})

    full_text = "\n\n".join(p["text"] for p in pages if p["text"])
    words = [w for w in full_text.split() if w]
    if not words:
        raise ValueError(
            f"Extracted {max(1, len(doc))} page(s), but found 0 selectable text words. This PDF may be scanned images without OCR."
        )

    return {
        "fileType": "PDF",
        "contentHash": hashlib.sha256(full_text.encode("utf-8")).hexdigest(),
        "pageCount": max(1, len(doc)),
        "wordCount": len(words),
        "fullText": full_text,
        "pages": pages,
        "chunks": chunk_pages(pages, max_chars=max_chars, overlap=overlap),
        "extractorEngine": "PyMuPDF (fitz)",
    }


def extract_docx_bytes(raw: bytes, max_chars: int = 900, overlap: int = 120) -> Dict:
    if not raw:
        raise ValueError("The uploaded DOCX file is empty.")

    try:
        doc = DocxDocument(io.BytesIO(raw))
    except Exception as exc:
        raise ValueError(f"Could not parse DOCX file ({exc}).") from exc

    blocks: List[str] = []
    for p in doc.paragraphs:
        txt = p.text.strip()
        if not txt:
            continue
        style_name = getattr(getattr(p, "style", None), "name", "") or ""
        if style_name.lower().startswith("heading"):
            blocks.append(f"## {txt}")
        else:
            blocks.append(txt)

    for table in doc.tables:
        for row in table.rows:
            row_text = " | ".join(cell.text.strip() for cell in row.cells if cell.text.strip())
            if row_text:
                blocks.append(row_text)

    full_text = clean_text_preserve_paragraphs("\n\n".join(blocks))
    words = [w for w in full_text.split() if w]
    if not words:
        raise ValueError("The uploaded DOCX file contains no readable text.")

    words_per_page = 380
    pages: List[Dict] = []
    paragraphs = [p for p in full_text.split("\n\n") if p.strip()]
    current_page_paras: List[str] = []
    current_words = 0
    for para in paragraphs:
        wc = len(para.split())
        if current_page_paras and current_words + wc > words_per_page:
            pages.append({"pageNumber": len(pages) + 1, "text": "\n\n".join(current_page_paras)})
            current_page_paras = [para]
            current_words = wc
        else:
            current_page_paras.append(para)
            current_words += wc
    if current_page_paras:
        pages.append({"pageNumber": len(pages) + 1, "text": "\n\n".join(current_page_paras)})

    return {
        "fileType": "DOCX",
        "contentHash": hashlib.sha256(full_text.encode("utf-8")).hexdigest(),
        "pageCount": max(1, len(pages)),
        "wordCount": len(words),
        "fullText": full_text,
        "pages": pages,
        "chunks": chunk_pages(pages, max_chars=max_chars, overlap=overlap),
        "extractorEngine": "python-docx",
    }


def extract_plain_text(
    raw_text: str,
    file_type: str = "TXT",
    max_chars: int = 900,
    overlap: int = 120,
) -> Dict:
    full_text = clean_text_preserve_paragraphs(raw_text)
    words = [w for w in full_text.split() if w]
    if not words:
        raise ValueError("The uploaded text document is empty.")

    paragraphs = [p for p in full_text.split("\n\n") if p.strip()]
    words_per_page = 380
    pages: List[Dict] = []
    current_page_paras: List[str] = []
    current_words = 0
    for para in paragraphs:
        wc = len(para.split())
        if current_page_paras and current_words + wc > words_per_page:
            pages.append({"pageNumber": len(pages) + 1, "text": "\n\n".join(current_page_paras)})
            current_page_paras = [para]
            current_words = wc
        else:
            current_page_paras.append(para)
            current_words += wc
    if current_page_paras:
        pages.append({"pageNumber": len(pages) + 1, "text": "\n\n".join(current_page_paras)})

    return {
        "fileType": file_type,
        "contentHash": hashlib.sha256(full_text.encode("utf-8")).hexdigest(),
        "pageCount": max(1, math.ceil(len(words) / words_per_page), len(pages)),
        "wordCount": len(words),
        "fullText": full_text,
        "pages": pages,
        "chunks": chunk_pages(pages, max_chars=max_chars, overlap=overlap),
        "extractorEngine": "UTF-8 Paragraph Chunker",
    }
