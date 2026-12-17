"""Pretrained SentenceTransformers (all-MiniLM-L6-v2) + ChromaDB vector store with strict per-user isolation."""

from __future__ import annotations
import hashlib
import math
import os
import re
from typing import Dict, List, Optional

try:
    import chromadb
except ImportError:  # pragma: no cover - optional runtime fallback
    chromadb = None

try:
    from sentence_transformers import SentenceTransformer
except ImportError:  # pragma: no cover - optional runtime fallback
    SentenceTransformer = None


MODEL_NAME = os.getenv("SENTENCE_TRANSFORMER_MODEL", "sentence-transformers/all-MiniLM-L6-v2")
CHROMA_PATH = os.getenv(
    "CHROMA_DB_PATH",
    os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "data", "chromadb")),
)


class LocalFallbackEmbedder:
    """Deterministic 384-dim n-gram cosine embedder when sentence-transformers weights are offline."""

    dims = 384

    def encode(self, texts: List[str]) -> List[List[float]]:
        vectors: List[List[float]] = []
        for text in texts:
            vec = [0.0] * self.dims
            words = [w for w in re.findall(r"[a-z0-9-]+", (text or "").lower()) if len(w) > 1]
            for i, word in enumerate(words):
                self._accumulate(vec, f"u:{word}", 1.4)
                if i + 1 < len(words):
                    self._accumulate(vec, f"b:{word}_{words[i + 1]}", 1.8)
            norm = math.sqrt(sum(v * v for v in vec)) or 1.0
            vectors.append([round(v / norm, 6) for v in vec])
        return vectors

    def _accumulate(self, vec: List[float], token: str, weight: float) -> None:
        digest = hashlib.md5(token.encode("utf-8")).digest()
        idx = int.from_bytes(digest[:2], "big") % self.dims
        sign = 1.0 if (digest[2] & 1) == 0 else -1.0
        vec[idx] += sign * weight


class ChromaRagVectorStore:
    def __init__(self, persist_directory: str = CHROMA_PATH):
        self.persist_directory = persist_directory
        self._model = None
        self._fallback = LocalFallbackEmbedder()
        self._client = None
        self._collection = None
        self.embedding_engine = MODEL_NAME
        self._memory_records: Dict[str, Dict] = {}

    def _get_embedder(self):
        if self._model is not None:
            return self._model
        if SentenceTransformer is not None:
            try:
                self._model = SentenceTransformer(MODEL_NAME)
                self.embedding_engine = MODEL_NAME
                return self._model
            except Exception:
                pass
        self.embedding_engine = "local-fallback-384"
        return self._fallback

    def embed_texts(self, texts: List[str]) -> List[List[float]]:
        if not texts:
            return []
        embedder = self._get_embedder()
        raw = embedder.encode(texts)
        if hasattr(raw, "tolist"):
            return raw.tolist()
        return [list(map(float, row)) for row in raw]

    def _get_collection(self):
        if self._collection is not None:
            return self._collection
        if chromadb is None:
            return None
        os.makedirs(self.persist_directory, exist_ok=True)
        self._client = chromadb.PersistentClient(path=self.persist_directory)
        self._collection = self._client.get_or_create_collection(
            name="studyai_documents",
            metadata={"hnsw:space": "cosine"},
        )
        return self._collection

    def index_document(
        self,
        owner_id: str,
        document_id: str,
        document_title: str,
        chunks: List[Dict],
    ) -> Dict:
        if not owner_id or not document_id:
            raise ValueError("owner_id and document_id are required.")
        clean_chunks = [c for c in chunks if str(c.get("text", "")).strip()][:200]
        if not clean_chunks:
            raise ValueError("No valid chunks to embed.")

        texts = [str(c["text"]).strip() for c in clean_chunks]
        vectors = self.embed_texts(texts)

        # Remove prior vectors for this owner + document to prevent stale chunks
        self.delete_document(owner_id, document_id)

        ids = [f"{owner_id}:{document_id}:{idx}" for idx in range(len(clean_chunks))]
        metadatas = [
            {
                "owner_id": owner_id,
                "document_id": document_id,
                "document_title": document_title[:160],
                "page_number": int(c.get("pageNumber", 1) or 1),
                "section_title": str(c.get("sectionTitle") or f"Page {c.get('pageNumber', 1)}")[:120],
                "chunk_index": int(c.get("chunkIndex", idx)),
            }
            for idx, c in enumerate(clean_chunks)
        ]

        collection = self._get_collection()
        if collection is not None:
            collection.upsert(
                ids=ids,
                embeddings=vectors,
                documents=texts,
                metadatas=metadatas,
            )
            store_kind = "chromadb"
        else:
            for item_id, vec, doc_txt, meta in zip(ids, vectors, texts, metadatas):
                self._memory_records[item_id] = {
                    "id": item_id,
                    "embedding": vec,
                    "document": doc_txt,
                    "metadata": meta,
                }
            store_kind = "memory-fallback"

        return {
            "documentId": document_id,
            "indexedChunks": len(clean_chunks),
            "embeddingEngine": self.embedding_engine,
            "vectorStore": store_kind,
            "dimensions": len(vectors[0]) if vectors else 0,
        }

    def query_chunks(
        self,
        owner_id: str,
        query: str,
        top_k: int = 5,
        document_id: Optional[str] = None,
    ) -> List[Dict]:
        if not owner_id or not query.strip():
            return []

        q_vec = self.embed_texts([query.strip()])[0]
        where_filter: Dict = (
            {"$and": [{"owner_id": owner_id}, {"document_id": document_id}]}
            if document_id
            else {"owner_id": owner_id}
        )

        collection = self._get_collection()
        if collection is not None:
            count = collection.count()
            if count == 0:
                return []
            res = collection.query(
                query_embeddings=[q_vec],
                n_results=min(max(1, top_k), count),
                where=where_filter,
                include=["documents", "metadatas", "distances"],
            )
            docs = (res.get("documents") or [[]])[0]
            metas = (res.get("metadatas") or [[]])[0]
            dists = (res.get("distances") or [[]])[0]
            results: List[Dict] = []
            for doc_txt, meta, dist in zip(docs, metas, dists):
                similarity = max(0.0, round(1.0 - float(dist), 4))
                results.append(
                    {
                        "documentId": meta.get("document_id", ""),
                        "documentTitle": meta.get("document_title", "Study Document"),
                        "pageNumber": int(meta.get("page_number", 1)),
                        "sectionTitle": meta.get("section_title", ""),
                        "chunkIndex": int(meta.get("chunk_index", 0)),
                        "text": doc_txt,
                        "score": similarity,
                    }
                )
            return results

        # Fallback cosine ranking when chromadb is not installed in test/minimal env
        candidates = []
        for rec in self._memory_records.values():
            meta = rec["metadata"]
            if meta["owner_id"] != owner_id:
                continue
            if document_id and meta["document_id"] != document_id:
                continue
            sim = sum(a * b for a, b in zip(q_vec, rec["embedding"]))
            candidates.append(
                {
                    "documentId": meta["document_id"],
                    "documentTitle": meta["document_title"],
                    "pageNumber": meta["page_number"],
                    "sectionTitle": meta["section_title"],
                    "chunkIndex": meta["chunk_index"],
                    "text": rec["document"],
                    "score": round(max(0.0, sim), 4),
                }
            )
        candidates.sort(key=lambda x: x["score"], reverse=True)
        return candidates[:top_k]

    def delete_document(self, owner_id: str, document_id: str) -> None:
        if not owner_id or not document_id:
            return
        collection = self._get_collection()
        if collection is not None:
            try:
                collection.delete(where={"$and": [{"owner_id": owner_id}, {"document_id": document_id}]})
            except Exception:
                pass
        to_remove = [
            key
            for key, rec in self._memory_records.items()
            if rec["metadata"]["owner_id"] == owner_id and rec["metadata"]["document_id"] == document_id
        ]
        for key in to_remove:
            self._memory_records.pop(key, None)


vector_store = ChromaRagVectorStore()
