import React, { useEffect, useRef, useState } from 'react';
import { StudyDocument } from '../types/study';

interface UploadPdfModalProps {
  open: boolean;
  onClose: () => void;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onUploadExtractedDoc: (params: {
    subjectId: string;
    title: string;
    fileType: StudyDocument['fileType'];
    pageCount: number;
    wordCount: number;
    contentHash?: string;
    extractedChunks: Array<{ pageNumber: number; sectionTitle?: string; chunkIndex: number; text: string }>;
    flashcardCount?: number;
    quizCount?: number;
  }) => Promise<StudyDocument>;
  onUploadSuccess: (doc: StudyDocument, summaryNotice: string) => void;
}

const MAX_FILE_BYTES = 15 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const UploadPdfModal: React.FC<UploadPdfModalProps> = ({
  open,
  onClose,
  getAuthHeaders,
  onUploadExtractedDoc,
  onUploadSuccess,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [customTitle, setCustomTitle] = useState('');
  const [flashcardCount, setFlashcardCount] = useState<number>(15);
  const [quizCount, setQuizCount] = useState<number>(15);
  const [chunkSize, setChunkSize] = useState<number>(900);

  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !uploading) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, uploading, onClose]);

  if (!open) return null;

  const handleSelectFile = (file: File) => {
    setError(null);
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['pdf', 'docx', 'txt', 'md'].includes(ext)) {
      setError('Unsupported file format. Please choose a .pdf, .docx, .txt, or .md file.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError(`File exceeds the 15 MB local extraction limit (${formatBytes(file.size)}).`);
      return;
    }
    setSelectedFile(file);
    setCustomTitle(file.name.replace(/\.(pdf|docx|txt|md)$/i, ''));
  };

  const resetAndClose = () => {
    if (uploading) return;
    setSelectedFile(null);
    setCustomTitle('');
    setError(null);
    setIsDragging(false);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Select or drop a PDF, DOCX, or TXT file to upload.');
      return;
    }

    setUploading(true);
    setError(null);
    try {
      const overlap = chunkSize <= 500 ? 80 : chunkSize >= 1500 ? 200 : 120;
      const formData = new FormData();
      formData.append('file', selectedFile);
      if (customTitle.trim()) {
        formData.append('title', customTitle.trim());
      }
      formData.append('chunkSize', String(chunkSize));
      formData.append('chunkOverlap', String(overlap));

      const authHeaders = await getAuthHeaders();
      const resp = await fetch('/api/documents/extract', {
        method: 'POST',
        headers: authHeaders,
        body: formData,
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Document extraction failed.');
      }

      const saved = await onUploadExtractedDoc({
        subjectId: 'general',
        title: customTitle.trim() || data.title || selectedFile.name,
        fileType: data.fileType || 'PDF',
        pageCount: data.pageCount || 1,
        wordCount: data.wordCount || 0,
        contentHash: data.contentHash,
        extractedChunks: data.chunks || [],
        flashcardCount,
        quizCount,
      });

      const notice = `Uploaded "${saved.title}" (${saved.pageCount} page${saved.pageCount === 1 ? '' : 's'}, ${saved.wordCount.toLocaleString()} words). Generating ${flashcardCount} flashcards and ${quizCount} practice questions...`;
      setSelectedFile(null);
      setCustomTitle('');
      onUploadSuccess(saved, notice);
      onClose();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Failed to upload and extract file.';
      let friendly = rawMsg;
      try {
        const parsed = JSON.parse(rawMsg) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          friendly = `Database ${parsed.operationType || 'write'} error on ${parsed.path || 'document'}: ${parsed.error}`;
        }
      } catch {
        // Keep raw error message
      }
      setError(friendly);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-pdf-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) resetAndClose();
      }}
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl shadow-xl overflow-hidden flex flex-col">
        <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-[#EFF6FF] dark:bg-blue-950 text-[#0560FD] flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">picture_as_pdf</span>
            </div>
            <div>
              <h2 id="upload-pdf-modal-title" className="text-base font-bold text-[#0A0A0A] dark:text-slate-100">
                Upload PDF / DOCX / TXT material
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Local extraction &amp; vector indexing · Auto-generates flashcards, RAG chat &amp; quiz
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            disabled={uploading}
            aria-label="Close upload dialog"
            className="w-8 h-8 rounded-md inline-flex items-center justify-center text-[#64748B] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-md bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-200 break-words [overflow-wrap:anywhere]"
            >
              {error}
            </div>
          )}

          {/* PDF Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleSelectFile(file);
            }}
            className={`border-2 border-dashed rounded-lg p-5 flex flex-col items-center text-center gap-2 transition-colors ${
              isDragging
                ? 'border-[#0560FD] bg-[#EFF6FF] dark:bg-blue-950/40'
                : 'border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,application/pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleSelectFile(file);
                e.target.value = '';
              }}
            />

            {selectedFile ? (
              <div className="w-full flex items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-md px-3.5 py-2.5 text-left">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="material-symbols-outlined text-[22px] text-[#0560FD] shrink-0" aria-hidden="true">
                    description
                  </span>
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-semibold text-[#0A0A0A] dark:text-slate-100 truncate">
                      {selectedFile.name}
                    </span>
                    <span className="text-xs font-mono text-[#64748B] dark:text-slate-400">
                      {formatBytes(selectedFile.size)} · Ready to extract
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs font-semibold text-[#0560FD] hover:underline shrink-0"
                >
                  Change
                </button>
              </div>
            ) : (
              <>
                <div className="w-10 h-10 rounded-full bg-[#EFF6FF] dark:bg-blue-950 text-[#0560FD] flex items-center justify-center">
                  <span className="material-symbols-outlined text-[22px]" aria-hidden="true">upload_file</span>
                </div>
                <p className="text-sm font-semibold text-[#0A0A0A] dark:text-slate-100">
                  Drag &amp; drop your study file here
                </p>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Supports PDF, DOCX, TXT &amp; MD up to 15 MB · Extracted locally with zero API fees
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-1 px-4 py-2 bg-[#0560FD] text-white text-xs font-semibold rounded-md hover:bg-[#0551E0]"
                >
                  Browse file
                </button>
              </>
            )}
          </div>

          {/* Document Title */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="modal-doc-title" className="text-xs font-semibold text-[#334155] dark:text-slate-300">
              Document title
            </label>
            <input
              id="modal-doc-title"
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Auto-filled from filename (e.g. Lecture 07: Cell Signaling)"
              className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-sm"
            />
          </div>

          {/* Configurable Post-Processing Options */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="flex flex-col gap-1">
              <label htmlFor="modal-fc-count" className="text-[11px] font-semibold text-[#475569] dark:text-slate-400">
                Flashcards
              </label>
              <select
                id="modal-fc-count"
                disabled={uploading}
                value={flashcardCount}
                onChange={(e) => setFlashcardCount(Number(e.target.value))}
                className="px-2.5 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-xs font-semibold"
              >
                {[5, 10, 15, 20, 25, 30].map((n) => (
                  <option key={n} value={n}>{n} cards</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="modal-quiz-count" className="text-[11px] font-semibold text-[#475569] dark:text-slate-400">
                Quiz questions
              </label>
              <select
                id="modal-quiz-count"
                disabled={uploading}
                value={quizCount}
                onChange={(e) => setQuizCount(Number(e.target.value))}
                className="px-2.5 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-xs font-semibold"
              >
                {[5, 10, 15, 20, 25, 30].map((n) => (
                  <option key={n} value={n}>{n} Qs</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="modal-chunk-size" className="text-[11px] font-semibold text-[#475569] dark:text-slate-400">
                Chunk size
              </label>
              <select
                id="modal-chunk-size"
                disabled={uploading}
                value={chunkSize}
                onChange={(e) => setChunkSize(Number(e.target.value))}
                className="px-2.5 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-xs font-semibold"
              >
                <option value={500}>500 chars</option>
                <option value={900}>900 chars</option>
                <option value={1500}>1500 chars</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
            <button
              type="button"
              disabled={uploading}
              onClick={resetAndClose}
              className="px-4 py-2 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-xs font-semibold text-[#334155] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0560FD] text-white rounded-md text-xs font-semibold hover:bg-[#0551E0] disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">cloud_upload</span>
              <span>{uploading ? 'Extracting & indexing...' : 'Upload & process'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
