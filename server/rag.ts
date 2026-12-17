import { computeLocalEmbedding, cosineSimilarity } from './embeddings.ts';

export interface SearchableChunk {
  id?: string;
  documentId: string;
  documentTitle?: string;
  pageNumber: number;
  sectionTitle?: string;
  chunkIndex: number;
  text: string;
  vector?: number[];
}

export interface ScoredChunk extends SearchableChunk {
  score: number;
  bm25Score?: number;
  vectorScore?: number;
}

export const INSUFFICIENT_DOCUMENT_INFO_MESSAGE =
  'The uploaded document does not provide enough information to answer this question.';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'from', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
  'what', 'how', 'why', 'when', 'where', 'which', 'who', 'this', 'that', 'these',
  'those', 'it', 'its', 'as', 'into', 'about', 'can', 'if', 'then', 'explain',
  'tell', 'give', 'summarize', 'describe', 'define', 'please', 'me', 'us',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

function isBroadSummaryQuery(query: string): boolean {
  return /\b(overview|summary|summarize|main\s+points|key\s+topics|what\s+is\s+this\s+(pdf|document|file|notes)\s+about)\b/i.test(
    query,
  );
}

/**
 * Local BM25 + Cosine Vector Hybrid Retrieval Engine — zero external vector database fees.
 */
export function retrieveRelevantChunks(
  query: string,
  chunks: SearchableChunk[],
  topK = 5,
  queryVector?: number[],
): ScoredChunk[] {
  if (chunks.length === 0) return [];
  const queryTerms = tokenize(query);
  if (queryTerms.length === 0 || isBroadSummaryQuery(query)) {
    return chunks.slice(0, topK).map((c, idx) => ({
      ...c,
      score: Number((1 - idx * 0.05).toFixed(4)),
      bm25Score: 1,
      vectorScore: 0.5,
    }));
  }

  const docTokens = chunks.map((c) => tokenize(c.text));
  const avgDocLen =
    docTokens.reduce((acc, tokens) => acc + tokens.length, 0) / Math.max(1, docTokens.length);
  const N = chunks.length;

  const docFreq = new Map<string, number>();
  for (const tokens of docTokens) {
    const unique = new Set(tokens);
    for (const term of unique) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  const k1 = 1.5;
  const b = 0.75;
  const effectiveQueryVec = queryVector || computeLocalEmbedding(query);

  const rawScored = chunks.map((chunk, idx) => {
    const tokens = docTokens[idx];
    const docLen = tokens.length || 1;
    const termCounts = new Map<string, number>();
    for (const t of tokens) {
      termCounts.set(t, (termCounts.get(t) ?? 0) + 1);
    }

    let bm25 = 0;
    for (const qTerm of queryTerms) {
      const tf = termCounts.get(qTerm) ?? 0;
      if (tf === 0) continue;
      const df = docFreq.get(qTerm) ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const numerator = tf * (k1 + 1);
      const denominator = tf + k1 * (1 - b + b * (docLen / Math.max(1, avgDocLen)));
      bm25 += idf * (numerator / denominator);
    }

    const chunkVec =
      Array.isArray(chunk.vector) && chunk.vector.length === effectiveQueryVec.length
        ? chunk.vector
        : computeLocalEmbedding(chunk.text);
    const vecSim = Math.max(0, cosineSimilarity(effectiveQueryVec, chunkVec));

    return { chunk, bm25, vecSim };
  });

  const maxBm25 = Math.max(1, ...rawScored.map((s) => s.bm25));
  const scored: ScoredChunk[] = rawScored.map(({ chunk, bm25, vecSim }) => {
    const normBm25 = bm25 > 0 ? bm25 / maxBm25 : 0;
    const combined = bm25 > 0 ? 0.65 * normBm25 + 0.35 * vecSim : vecSim * 0.35;
    return {
      ...chunk,
      score: Number(combined.toFixed(4)),
      bm25Score: Number(bm25.toFixed(4)),
      vectorScore: Number(vecSim.toFixed(4)),
    };
  });

  scored.sort((a, bScore) => bScore.score - a.score);
  const positive = scored.filter((c) => (c.bm25Score ?? 0) > 0 || (c.vectorScore ?? 0) >= 0.28);
  return positive.slice(0, topK);
}

/**
 * Genuine Local Extractive RAG Answerer (zero fake AI):
 * Scores verbatim sentences from retrieved document chunks and builds
 * a cited response strictly from uploaded passages when no external LLM is available.
 */
export function buildExtractiveRagAnswer(
  question: string,
  retrieved: ScoredChunk[],
): {
  hasEvidence: boolean;
  answer: string;
  citations: Array<{
    documentId: string;
    documentTitle: string;
    pageNumber: number;
    sectionTitle: string;
    score: number;
    excerpt: string;
  }>;
} {
  if (retrieved.length === 0) {
    return {
      hasEvidence: false,
      answer: INSUFFICIENT_DOCUMENT_INFO_MESSAGE,
      citations: [],
    };
  }

  const qTerms = tokenize(question);
  const broad = isBroadSummaryQuery(question);
  const candidateSentences: Array<{
    sentence: string;
    score: number;
    chunk: ScoredChunk;
  }> = [];

  for (const chunk of retrieved) {
    const sentences = chunk.text
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 12);

    const units = sentences.length > 0 ? sentences : [chunk.text.trim()];
    for (const unit of units) {
      if (!unit) continue;
      const sTerms = new Set(tokenize(unit));
      let overlap = 0;
      for (const qt of qTerms) {
        if (sTerms.has(qt)) overlap += 1;
      }
      const coverage = qTerms.length > 0 ? overlap / qTerms.length : 0.5;
      const vecSim = Math.max(0, cosineSimilarity(computeLocalEmbedding(question), computeLocalEmbedding(unit)));
      const unitScore = broad ? chunk.score : coverage * 0.7 + vecSim * 0.3;
      candidateSentences.push({
        sentence: unit,
        score: unitScore,
        chunk,
      });
    }
  }

  candidateSentences.sort((a, b) => b.score - a.score);

  const bestScore = candidateSentences[0]?.score ?? 0;
  const bestBm25 = retrieved[0]?.bm25Score ?? 0;
  if (!broad && qTerms.length > 0 && bestBm25 === 0 && bestScore < 0.25) {
    return {
      hasEvidence: false,
      answer: INSUFFICIENT_DOCUMENT_INFO_MESSAGE,
      citations: [],
    };
  }

  const seen = new Set<string>();
  const picked: typeof candidateSentences = [];
  for (const item of candidateSentences) {
    const norm = item.sentence.toLowerCase().slice(0, 80);
    if (seen.has(norm)) continue;
    seen.add(norm);
    picked.push(item);
    if (picked.length >= 4) break;
  }

  const lines = picked.map((item) => {
    const docName = item.chunk.documentTitle || 'Document';
    const sec = item.chunk.sectionTitle ? ` · ${item.chunk.sectionTitle}` : '';
    return `• ${item.sentence} [${docName} · p. ${item.chunk.pageNumber}${sec}]`;
  });

  const answer = `Grounded Passages from Your Uploaded Document:\n\n${lines.join('\n\n')}`;

  return {
    hasEvidence: true,
    answer,
    citations: retrieved.slice(0, 4).map((c) => ({
      documentId: c.documentId,
      documentTitle: c.documentTitle || 'Document',
      pageNumber: c.pageNumber,
      sectionTitle: c.sectionTitle || `Page ${c.pageNumber}`,
      score: c.score,
      excerpt: c.text.slice(0, 260),
    })),
  };
}
