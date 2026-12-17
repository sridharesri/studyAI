import sys
from pathlib import Path
from docx import Document as DocxDocument
import io

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from extractor import extract_docx_bytes, chunk_pages, sanitize_filename  # noqa: E402
from vector_store import ChromaRagVectorStore  # noqa: E402
from app import app, bm25_retrieve, validate_ollama_url  # noqa: E402


def test_health_endpoint():
    client = app.test_client()
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.get_json()["ok"] is True


def test_sanitize_filename_prevents_traversal():
    assert sanitize_filename("../../secret/../../notes.pdf") == "notes.pdf"
    assert sanitize_filename("..  module 1 lecture..docx ") == "module 1 lecture.docx"


def test_docx_extraction_preserves_headings_and_paragraphs():
    doc = DocxDocument()
    doc.add_heading("Chapter 1: Cell Signaling", level=1)
    doc.add_paragraph("G-protein coupled receptors activate adenylyl cyclase.")
    buf = io.BytesIO()
    doc.save(buf)
    result = extract_docx_bytes(buf.getvalue(), max_chars=600, overlap=80)
    assert result["fileType"] == "DOCX"
    assert "adenylyl cyclase" in result["fullText"]
    assert len(result["chunks"]) >= 1
    assert "Cell Signaling" in result["chunks"][0]["sectionTitle"]


def test_bm25_retrieval_ranks_relevant_chunk_first():
    chunks = [
        {"documentId": "d1", "pageNumber": 1, "chunkIndex": 0, "text": "SN2 reactions proceed with Walden inversion."},
        {"documentId": "d1", "pageNumber": 2, "chunkIndex": 1, "text": "Cholera toxin ADP-ribosylates G-alpha-s subunit."},
    ]
    top = bm25_retrieve("How does cholera toxin affect G-alpha-s?", chunks, top_k=1)
    assert top[0]["pageNumber"] == 2


def test_ollama_url_blocks_ssrf_non_loopback():
    assert validate_ollama_url("http://169.254.169.254/latest") == "http://127.0.0.1:11434"
    assert validate_ollama_url("http://localhost:11434") == "http://localhost:11434"


def test_chunk_pages_respects_bounds():
    pages = [{"pageNumber": 1, "text": "word " * 400}]
    chunks = chunk_pages(pages, max_chars=300, overlap=50)
    assert len(chunks) > 1
    assert all(len(c["text"]) <= 300 for c in chunks)


def test_vector_store_enforces_user_and_document_isolation(tmp_path):
    store = ChromaRagVectorStore(persist_directory=str(tmp_path / "chroma_test"))
    res_a = store.index_document(
        owner_id="student_a",
        document_id="doc_bio_1",
        document_title="Cellular Respiration",
        chunks=[
            {
                "pageNumber": 1,
                "sectionTitle": "Mitochondria",
                "chunkIndex": 0,
                "text": "Mitochondria generate ATP via oxidative phosphorylation.",
            }
        ],
    )
    store.index_document(
        owner_id="student_b",
        document_id="doc_hist_1",
        document_title="History Notes",
        chunks=[
            {
                "pageNumber": 1,
                "sectionTitle": "Treaty",
                "chunkIndex": 0,
                "text": "The treaty was signed in Vienna after prolonged negotiations.",
            }
        ],
    )
    assert res_a["indexedChunks"] == 1
    hits_a = store.query_chunks("student_a", "How is ATP generated?", top_k=3, document_id="doc_bio_1")
    assert len(hits_a) == 1
    assert hits_a[0]["documentId"] == "doc_bio_1"
    cross_hits = store.query_chunks("student_b", "How is ATP generated?", top_k=3)
    assert all(h["documentId"] != "doc_bio_1" for h in cross_hits)
    store.delete_document("student_a", "doc_bio_1")
    assert store.query_chunks("student_a", "ATP", top_k=3, document_id="doc_bio_1") == []

