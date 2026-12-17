import mammoth from 'mammoth';
import { computeContentHash } from './security.ts';

export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

export interface DocumentChunkRecord {
  pageNumber: number;
  chunkIndex: number;
  sectionTitle: string;
  text: string;
}

export interface ChunkingOptions {
  maxChunkChars?: number;
  overlapChars?: number;
}

export interface ExtractionResult {
  fileType: 'PDF' | 'DOCX' | 'TXT' | 'NOTES';
  contentHash: string;
  pageCount: number;
  wordCount: number;
  fullText: string;
  pages: ExtractedPage[];
  chunks: DocumentChunkRecord[];
  extractorEngine: string;
  chunkConfig: { maxChunkChars: number; overlapChars: number };
}

function normalizeChunkOptions(options?: ChunkingOptions): { maxChunkChars: number; overlapChars: number } {
  const maxChunkChars = Math.min(2500, Math.max(300, Math.round(Number(options?.maxChunkChars || 900))));
  const overlapChars = Math.min(
    maxChunkChars - 50,
    Math.max(0, Math.round(Number(options?.overlapChars ?? 120))),
  );
  return { maxChunkChars, overlapChars };
}

export function cleanExtractedText(raw: string): string {
  const normalized = (raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');

  return normalized
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function detectSectionTitle(text: string, fallbackPage: number): string {
  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines.slice(0, 8)) {
    const clean = line.replace(/^#+\s*/, '').trim();
    if (
      clean.length >= 4 &&
      clean.length <= 80 &&
      !clean.endsWith('.') &&
      (/^(chapter|section|unit|module|lecture|part|\d+(\.\d+)*)\b/i.test(clean) ||
        /^#+\s/.test(line) ||
        (clean === clean.toUpperCase() && clean.split(/\s+/).length >= 2))
    ) {
      return clean;
    }
  }
  return `Page ${fallbackPage}`;
}

export function chunkPages(
  pages: ExtractedPage[],
  maxChunkChars = 900,
  overlapChars = 120,
): DocumentChunkRecord[] {
  const { maxChunkChars: boundedMax, overlapChars: boundedOverlap } = normalizeChunkOptions({
    maxChunkChars,
    overlapChars,
  });

  const chunks: DocumentChunkRecord[] = [];
  let chunkIndex = 0;
  let lastSection = 'Page 1';

  for (const page of pages) {
    const cleanPage = cleanExtractedText(page.text);
    if (!cleanPage) continue;

    const detected = detectSectionTitle(cleanPage, page.pageNumber);
    if (detected !== `Page ${page.pageNumber}`) {
      lastSection = detected;
    }
    const sectionTitle = detected === `Page ${page.pageNumber}` ? lastSection : detected;

    const paragraphs = cleanPage
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    const units = paragraphs.length > 0 ? paragraphs : [cleanPage];

    let buffer = '';
    for (const para of units) {
      if (chunks.length >= 400) break;

      const paraHeading = detectSectionTitle(para, page.pageNumber);
      const effectiveSection =
        paraHeading !== `Page ${page.pageNumber}` ? paraHeading : sectionTitle;

      const candidate = buffer ? `${buffer}\n\n${para}` : para;
      if (candidate.length <= boundedMax) {
        buffer = candidate;
        continue;
      }

      if (buffer) {
        chunks.push({
          pageNumber: page.pageNumber,
          chunkIndex: chunkIndex++,
          sectionTitle: effectiveSection,
          text: buffer,
        });
        const overlapSeed = boundedOverlap > 0 ? buffer.slice(-boundedOverlap).trim() : '';
        buffer = overlapSeed ? `${overlapSeed}\n\n${para}` : para;
      } else {
        buffer = para;
      }

      while (buffer.length > boundedMax && chunks.length < 400) {
        const slice = buffer.slice(0, boundedMax).trim();
        if (slice.length > 0) {
          chunks.push({
            pageNumber: page.pageNumber,
            chunkIndex: chunkIndex++,
            sectionTitle: effectiveSection,
            text: slice,
          });
        }
        const step = Math.max(1, boundedMax - boundedOverlap);
        buffer = buffer.slice(step).trim();
      }
    }

    if (buffer && chunks.length < 400) {
      chunks.push({
        pageNumber: page.pageNumber,
        chunkIndex: chunkIndex++,
        sectionTitle,
        text: buffer,
      });
    }
  }

  return chunks;
}

function splitTextIntoPages(text: string, wordsPerPage = 380): ExtractedPage[] {
  const cleaned = cleanExtractedText(text);
  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) return [{ pageNumber: 1, text: '' }];

  const pages: ExtractedPage[] = [];
  let pageParas: string[] = [];
  let wordTally = 0;

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean).length;
    if (pageParas.length > 0 && wordTally + words > wordsPerPage) {
      pages.push({
        pageNumber: pages.length + 1,
        text: pageParas.join('\n\n'),
      });
      pageParas = [para];
      wordTally = words;
    } else {
      pageParas.push(para);
      wordTally += words;
    }
  }

  if (pageParas.length > 0) {
    pages.push({
      pageNumber: pages.length + 1,
      text: pageParas.join('\n\n'),
    });
  }

  return pages;
}

export async function extractPdfBuffer(
  buffer: Buffer,
  options?: ChunkingOptions,
): Promise<ExtractionResult> {
  if (!buffer || buffer.length === 0) {
    throw new Error('The uploaded PDF file is empty.');
  }

  const chunkConfig = normalizeChunkOptions(options);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const uint8 = new Uint8Array(buffer);
  let doc: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;
  try {
    const loadingTask = pdfjs.getDocument({
      data: uint8,
      useWorkerFetch: false,
      useSystemFonts: true,
    });
    doc = await loadingTask.promise;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid PDF';
    if (/password/i.test(msg)) {
      throw new Error('This PDF is password-protected. Remove the password lock before uploading.');
    }
    throw new Error(`Could not parse PDF file (${msg}).`);
  }

  const pages: ExtractedPage[] = [];
  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();
    let pageBuf = '';
    let prevY: number | null = null;

    for (const item of content.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      if (!str && !item.hasEOL) continue;

      const y = Array.isArray(item.transform) ? Number(item.transform[5]) : null;
      if (prevY !== null && y !== null && Math.abs(prevY - y) > 18 && pageBuf.length > 0 && !pageBuf.endsWith('\n\n')) {
        pageBuf += '\n\n';
      }

      pageBuf += str;
      if (item.hasEOL) {
        pageBuf += '\n';
      } else if (str && !str.endsWith(' ')) {
        pageBuf += ' ';
      }
      if (y !== null) prevY = y;
    }

    pages.push({
      pageNumber: pageNum,
      text: cleanExtractedText(pageBuf),
    });
  }

  const fullText = pages.map((p) => p.text).filter(Boolean).join('\n\n');
  const wordCount = fullText.split(/\s+/).filter(Boolean).length;
  const chunks = chunkPages(pages, chunkConfig.maxChunkChars, chunkConfig.overlapChars);

  if (wordCount === 0 || chunks.length === 0) {
    throw new Error(
      `Extracted ${doc.numPages} page(s), but found 0 selectable text words. This PDF may be scanned images without OCR—try a text-based PDF or paste notes.`,
    );
  }

  return {
    fileType: 'PDF',
    contentHash: computeContentHash(fullText),
    pageCount: Math.max(1, doc.numPages),
    wordCount,
    fullText,
    pages,
    chunks,
    extractorEngine: 'pdfjs-dist (Node) / PyMuPDF-compatible schema',
    chunkConfig,
  };
}

export async function extractDocxBuffer(
  buffer: Buffer,
  options?: ChunkingOptions,
): Promise<ExtractionResult> {
  if (!buffer || buffer.length === 0) {
    throw new Error('The uploaded DOCX file is empty.');
  }
  const chunkConfig = normalizeChunkOptions(options);
  const result = await mammoth.extractRawText({ buffer });
  const rawText = cleanExtractedText(result.value || '');
  if (!rawText) {
    throw new Error('The uploaded DOCX file contains no readable text.');
  }
  const pages = splitTextIntoPages(rawText);
  const wordCount = rawText.split(/\s+/).filter(Boolean).length;
  const chunks = chunkPages(pages, chunkConfig.maxChunkChars, chunkConfig.overlapChars);

  return {
    fileType: 'DOCX',
    contentHash: computeContentHash(rawText),
    pageCount: Math.max(1, pages.length),
    wordCount,
    fullText: rawText,
    pages,
    chunks,
    extractorEngine: 'mammoth (Node) / python-docx-compatible schema',
    chunkConfig,
  };
}

export function extractPlainText(
  text: string,
  fileType: 'TXT' | 'NOTES' = 'TXT',
  options?: ChunkingOptions,
): ExtractionResult {
  const chunkConfig = normalizeChunkOptions(options);
  const clean = cleanExtractedText(text);
  if (!clean) {
    throw new Error('The uploaded text document contains no readable content.');
  }
  const pages = splitTextIntoPages(clean);
  const wordCount = clean.split(/\s+/).filter(Boolean).length;
  const chunks = chunkPages(pages, chunkConfig.maxChunkChars, chunkConfig.overlapChars);

  return {
    fileType,
    contentHash: computeContentHash(clean),
    pageCount: Math.max(1, pages.length),
    wordCount,
    fullText: clean,
    pages,
    chunks,
    extractorEngine: 'Local UTF-8 paragraph chunker',
    chunkConfig,
  };
}
