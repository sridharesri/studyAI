import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { validateOllamaBaseUrl } from './aiProviders.ts';

export type EmbeddingEngine =
  | 'sentence-transformers/all-MiniLM-L6-v2'
  | 'local-ngram-256'
  | 'gemini-text-embedding-004'
  | 'ollama-embeddings';

export type VectorStoreKind = 'chromadb' | 'local-json';

export interface StoredChunkVector {
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  sectionTitle: string;
  chunkIndex: number;
  text: string;
  vector: number[];
  engine: EmbeddingEngine;
}

export interface VectorIndexMetadata {
  documentId: string;
  ownerId: string;
  store: VectorStoreKind;
  engine: EmbeddingEngine;
  dimensions: number;
  vectorCount: number;
  indexedAt: string;
}

const VECTOR_DIR = path.resolve(process.cwd(), 'data', 'vectors');
const DIMS = 256;

function validateLoopbackServiceUrl(rawUrl?: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const allowed = new Set(['localhost', '127.0.0.1', '::1']);
    if (!allowed.has(parsed.hostname)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function getChromaServiceUrl(): string | null {
  return validateLoopbackServiceUrl(process.env.CHROMA_SERVICE_URL);
}

function safeUserVectorPath(uid: string): string {
  const sanitized = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!sanitized || sanitized !== uid) {
    throw new Error('Invalid user identifier for vector store.');
  }
  if (!fs.existsSync(VECTOR_DIR)) {
    fs.mkdirSync(VECTOR_DIR, { recursive: true });
  }
  const resolved = path.resolve(VECTOR_DIR, `${sanitized}.json`);
  if (!resolved.startsWith(VECTOR_DIR + path.sep)) {
    throw new Error('Unsafe vector path rejected.');
  }
  return resolved;
}

function l2Normalize(vec: number[]): number[] {
  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  const mag = Math.sqrt(norm);
  if (mag === 0) return vec;
  return vec.map((v) => Number((v / mag).toFixed(6)));
}

function hashTokenToBucket(token: string): { idx: number; sign: number } {
  const digest = crypto.createHash('md5').update(token).digest();
  const idx = digest.readUInt16BE(0) % DIMS;
  const sign = (digest[2] & 1) === 0 ? 1 : -1;
  return { idx, sign };
}

/**
 * Deterministic 256-dim local semantic embedding using word unigrams,
 * bigrams, and character trigrams (works 100% offline, zero API cost).
 */
export function computeLocalEmbedding(text: string): number[] {
  const vec = new Array<number>(DIMS).fill(0);
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const u = hashTokenToBucket(`u:${w}`);
    vec[u.idx] += u.sign * 1.4;

    if (i + 1 < words.length) {
      const b = hashTokenToBucket(`b:${w}_${words[i + 1]}`);
      vec[b.idx] += b.sign * 1.8;
    }

    if (w.length >= 4) {
      for (let c = 0; c <= w.length - 3; c++) {
        const tri = hashTokenToBucket(`c:${w.slice(c, c + 3)}`);
        vec[tri.idx] += tri.sign * 0.35;
      }
    }
  }
  return l2Normalize(vec);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function generateChunkEmbeddings(
  texts: string[],
  preferredProvider?: string,
): Promise<{ vectors: number[][]; engine: EmbeddingEngine }> {
  if (texts.length === 0) {
    return { vectors: [], engine: 'local-ngram-256' };
  }

  // Optional Gemini free-tier embeddings if explicitly configured
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (
    preferredProvider === 'gemini' &&
    geminiKey &&
    !geminiKey.includes('MY_GEMINI_API_KEY') &&
    texts.length <= 24
  ) {
    try {
      const ai = new GoogleGenAI({
        apiKey: geminiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const vectors: number[][] = [];
      for (const text of texts) {
        const res = await ai.models.embedContent({
          model: 'text-embedding-004',
          contents: text.slice(0, 4000),
        });
        const values = res.embeddings?.[0]?.values;
        if (!Array.isArray(values) || values.length === 0) {
          throw new Error('Empty embedding values');
        }
        vectors.push(values);
      }
      return { vectors, engine: 'gemini-text-embedding-004' };
    } catch {
      // Gracefully fall back to local deterministic embeddings
    }
  }

  // Optional local Ollama embeddings when Ollama provider is selected
  if (preferredProvider === 'ollama' && texts.length <= 24) {
    try {
      const baseUrl = validateOllamaBaseUrl(process.env.OLLAMA_BASE_URL);
      const model = process.env.OLLAMA_EMBED_MODEL || process.env.OLLAMA_MODEL || 'llama3.2';
      const vectors: number[][] = [];
      for (const prompt of texts) {
        const resp = await fetch(`${baseUrl}/api/embeddings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, prompt: prompt.slice(0, 4000) }),
        });
        if (!resp.ok) throw new Error('Ollama embedding HTTP error');
        const data = (await resp.json()) as { embedding?: number[] };
        if (!Array.isArray(data.embedding) || data.embedding.length === 0) {
          throw new Error('Empty Ollama embedding');
        }
        vectors.push(data.embedding);
      }
      return { vectors, engine: 'ollama-embeddings' };
    } catch {
      // Gracefully fall back to local deterministic embeddings
    }
  }

  return {
    vectors: texts.map((t) => computeLocalEmbedding(t)),
    engine: 'local-ngram-256',
  };
}

export async function generateQueryEmbedding(
  query: string,
  targetEngine: EmbeddingEngine,
): Promise<number[]> {
  if (targetEngine === 'gemini-text-embedding-004') {
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    if (geminiKey && !geminiKey.includes('MY_GEMINI_API_KEY')) {
      try {
        const ai = new GoogleGenAI({
          apiKey: geminiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const res = await ai.models.embedContent({
          model: 'text-embedding-004',
          contents: query.slice(0, 2000),
        });
        const qValues = res.embeddings?.[0]?.values;
        if (Array.isArray(qValues) && qValues.length > 0) {
          return qValues;
        }
      } catch {
        // Fallback below
      }
    }
  }
  return computeLocalEmbedding(query);
}

/**
 * Indexes chunk vectors into local ChromaDB (via CHROMA_SERVICE_URL when running)
 * and persists isolated per-user local JSON vectors as a zero-dependency fallback.
 */
export async function indexDocumentVectors(
  uid: string,
  documentId: string,
  documentTitle: string,
  entries: StoredChunkVector[],
): Promise<VectorIndexMetadata> {
  saveUserDocumentVectors(uid, documentId, entries);

  const chromaUrl = getChromaServiceUrl();
  if (chromaUrl && entries.length > 0) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const resp = await fetch(`${chromaUrl}/api/vectors/index`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId: uid,
          documentId,
          title: documentTitle,
          chunks: entries.map((e) => ({
            pageNumber: e.pageNumber,
            sectionTitle: e.sectionTitle,
            chunkIndex: e.chunkIndex,
            text: e.text,
          })),
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (resp.ok) {
        const data = (await resp.json()) as {
          indexedChunks?: number;
          embeddingEngine?: string;
          vectorStore?: string;
          dimensions?: number;
        };
        if (data.vectorStore === 'chromadb') {
          return {
            documentId,
            ownerId: uid,
            store: 'chromadb',
            engine: (data.embeddingEngine as EmbeddingEngine) || 'sentence-transformers/all-MiniLM-L6-v2',
            dimensions: Number(data.dimensions || 384),
            vectorCount: Number(data.indexedChunks || entries.length),
            indexedAt: new Date().toISOString(),
          };
        }
      }
    } catch {
      // Fallback transparently to local JSON vector index below
    }
  }

  return {
    documentId,
    ownerId: uid,
    store: 'local-json',
    engine: entries[0]?.engine || 'local-ngram-256',
    dimensions: entries[0]?.vector?.length || DIMS,
    vectorCount: entries.length,
    indexedAt: new Date().toISOString(),
  };
}

export async function queryChromaIfActive(
  uid: string,
  query: string,
  topK = 4,
  documentId?: string,
): Promise<
  Array<{
    documentId: string;
    documentTitle: string;
    pageNumber: number;
    sectionTitle: string;
    chunkIndex: number;
    text: string;
    score: number;
  }> | null
> {
  const chromaUrl = getChromaServiceUrl();
  if (!chromaUrl) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const resp = await fetch(`${chromaUrl}/api/vectors/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerId: uid,
        query,
        topK,
        documentId,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const data = (await resp.json()) as { results?: Array<Record<string, unknown>> };
    if (!Array.isArray(data.results) || data.results.length === 0) return null;
    return data.results.map((r) => ({
      documentId: String(r.documentId || ''),
      documentTitle: String(r.documentTitle || 'Study Document'),
      pageNumber: Number(r.pageNumber || 1),
      sectionTitle: String(r.sectionTitle || ''),
      chunkIndex: Number(r.chunkIndex || 0),
      text: String(r.text || ''),
      score: Number(r.score || 0),
    }));
  } catch {
    return null;
  }
}

export function saveUserDocumentVectors(
  uid: string,
  documentId: string,
  entries: StoredChunkVector[],
): void {
  const filePath = safeUserVectorPath(uid);
  let existing: StoredChunkVector[] = [];
  if (fs.existsSync(filePath)) {
    try {
      existing = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as StoredChunkVector[];
    } catch {
      existing = [];
    }
  }
  const filtered = existing.filter((e) => e.documentId !== documentId);
  const next = [...filtered, ...entries];
  fs.writeFileSync(filePath, JSON.stringify(next), 'utf-8');
}

export function loadUserDocumentVectors(uid: string, documentId?: string): StoredChunkVector[] {
  try {
    const filePath = safeUserVectorPath(uid);
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as StoredChunkVector[];
    return documentId ? parsed.filter((e) => e.documentId === documentId) : parsed;
  } catch {
    return [];
  }
}

export function deleteUserDocumentVectors(uid: string, documentId: string): void {
  try {
    const filePath = safeUserVectorPath(uid);
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as StoredChunkVector[];
      const next = parsed.filter((e) => e.documentId !== documentId);
      fs.writeFileSync(filePath, JSON.stringify(next), 'utf-8');
    }
  } catch {
    // Ignore cleanup errors
  }

  const chromaUrl = getChromaServiceUrl();
  if (chromaUrl) {
    fetch(`${chromaUrl}/api/vectors/${encodeURIComponent(documentId)}?ownerId=${encodeURIComponent(uid)}`, {
      method: 'DELETE',
    }).catch(() => undefined);
  }
}
