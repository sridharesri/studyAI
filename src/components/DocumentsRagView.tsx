import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DifficultyLevel,
  DocumentChunk,
  Flashcard,
  FreeProviderId,
  ProviderStatusResponse,
  QuizAttemptRecord,
  QuizRecord,
  RagMessage,
  StorageBackend,
  StudyDocument,
} from '../types/study';
import { computeNextReviewPreviews, isCardDue, Sm2Rating } from '../lib/sm2';
import { exportFlashcardsPdf, exportSummaryPdf } from '../lib/pdfExport';

type DocLearningTab = 'rag' | 'flashcards' | 'quiz' | 'sources' | 'progress';

interface DocumentsRagViewProps {
  documents: StudyDocument[];
  chunks: DocumentChunk[];
  flashcards: Flashcard[];
  quizzes: QuizRecord[];
  quizAttempts: QuizAttemptRecord[];
  ragMessages: RagMessage[];
  storageBackend: StorageBackend;
  selectedDocId: string | null;
  onSelectDoc: (docId: string) => void;
  activeProvider: FreeProviderId;
  providerStatus: ProviderStatusResponse | null;
  onSwitchProvider: (provider: FreeProviderId) => void;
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
  onRetryProcessing: (
    doc: StudyDocument,
    stage?: 'all' | 'embeddings' | 'flashcards' | 'questions',
  ) => Promise<void>;
  onDeleteDoc: (docId: string) => Promise<void>;
  onSaveSummary: (docId: string, summary: string, providerLabel: string) => Promise<void>;
  onAskDocumentRag: (params: {
    docObj: StudyDocument | null;
    question: string;
    searchScope: 'current' | 'all';
  }) => Promise<RagMessage>;
  onClearChat: (docId: string) => Promise<void>;
  onGenerateFlashcardsFromDoc: (doc: StudyDocument, text: string, count?: number) => Promise<number>;
  onRateFlashcard: (cardId: string, rating: Sm2Rating) => Promise<void>;
  onEditFlashcard: (
    cardId: string,
    patch: { front: string; back: string; difficulty?: DifficultyLevel; topic?: string },
  ) => Promise<void>;
  onDeleteFlashcard: (cardId: string) => Promise<void>;
  onAddManualFlashcard: (
    subjectId: string,
    front: string,
    back: string,
    options?: { difficulty?: DifficultyLevel; documentId?: string; pageNumber?: number; topic?: string },
  ) => Promise<void>;
  onGenerateQuizFromDoc: (
    doc: StudyDocument,
    options?: {
      text?: string;
      count?: number;
      questionType?: string;
      difficulty?: string;
      stayOnCurrentTab?: boolean;
    },
  ) => Promise<QuizRecord | null>;
  onSelectQuizAnswer: (
    quizId: string,
    questionIndex: number,
    patch: { selectedIndex?: number; textAnswer?: string },
  ) => Promise<void>;
  onCompleteQuiz: (quizId: string) => Promise<void>;
  onSpeakText: (text: string, id: string) => void;
  speakingId: string | null;
}

function stepBadgeStyle(status?: string): string {
  switch (status) {
    case 'completed':
      return 'bg-[#CCFBF1] dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 border-[#99F6E4] dark:border-teal-800';
    case 'processing':
      return 'bg-[#EFF6FF] dark:bg-blue-950/60 text-[#0560FD] dark:text-blue-300 border-[#BFDBFE] dark:border-blue-800';
    case 'requires_key':
    case 'rate_limited':
      return 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800';
    case 'failed':
      return 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-200 border-red-200 dark:border-red-800';
    default:
      return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  }
}

export const DocumentsRagView: React.FC<DocumentsRagViewProps> = ({
  documents,
  chunks,
  flashcards,
  quizzes,
  quizAttempts,
  ragMessages,
  storageBackend,
  selectedDocId,
  onSelectDoc,
  activeProvider,
  providerStatus,
  onSwitchProvider,
  getAuthHeaders,
  onUploadExtractedDoc,
  onRetryProcessing,
  onDeleteDoc,
  onSaveSummary,
  onAskDocumentRag,
  onClearChat,
  onGenerateFlashcardsFromDoc,
  onRateFlashcard,
  onEditFlashcard,
  onDeleteFlashcard,
  onAddManualFlashcard,
  onGenerateQuizFromDoc,
  onSelectQuizAnswer,
  onCompleteQuiz,
  onSpeakText,
  speakingId,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteBody, setPasteBody] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadFlashcardCount, setUploadFlashcardCount] = useState(15);
  const [uploadQuizCount, setUploadQuizCount] = useState(15);

  const [activeSubTab, setActiveSubTab] = useState<DocLearningTab>('rag');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingDoc, setDeletingDoc] = useState(false);
  const [retryingStage, setRetryingStage] = useState<string | null>(null);

  const [summarizing, setSummarizing] = useState(false);
  const [generatingCards, setGeneratingCards] = useState(false);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [aiNotice, setAiNotice] = useState<{ message: string; instructions?: string; isError?: boolean } | null>(null);

  // Ask Your Document state
  const [ragInput, setRagInput] = useState('');
  const [ragLoading, setRagLoading] = useState(false);
  const [searchScope, setSearchScope] = useState<'current' | 'all'>('current');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [clearingChat, setClearingChat] = useState(false);

  // Flashcards tab state
  const [docFlashcardCount, setDocFlashcardCount] = useState(15);
  const [cardSearch, setCardSearch] = useState('');
  const [cardDifficultyFilter, setCardDifficultyFilter] = useState<'All' | DifficultyLevel>('All');
  const [cardStatusFilter, setCardStatusFilter] = useState<'All' | 'unreviewed' | 'correct' | 'incorrect'>('All');
  const [cardOrderIds, setCardOrderIds] = useState<string[]>([]);
  const [cardCursor, setCardCursor] = useState(0);
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editFront, setEditFront] = useState('');
  const [editBack, setEditBack] = useState('');
  const [editDifficulty, setEditDifficulty] = useState<DifficultyLevel>('Medium');
  const [editTopic, setEditTopic] = useState('');
  const [showAddDocCard, setShowAddDocCard] = useState(false);
  const [newCardFront, setNewCardFront] = useState('');
  const [newCardBack, setNewCardBack] = useState('');
  const [newCardDifficulty, setNewCardDifficulty] = useState<DifficultyLevel>('Medium');

  // Practice Questions tab state
  const [quizCount, setQuizCount] = useState(15);
  const [quizType, setQuizType] = useState('Mixed');
  const [quizDifficulty, setQuizDifficulty] = useState('Mixed');
  const [selectedDocQuizId, setSelectedDocQuizId] = useState<string>('');
  const [quizQuestionCursor, setQuizQuestionCursor] = useState(0);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);

  // Document Sources tab search
  const [sourceQuery, setSourceQuery] = useState('');

  const activeDoc = documents.find((d) => d.id === selectedDocId) || documents[0] || null;

  useEffect(() => {
    setSelectedDocQuizId('');
    setQuizQuestionCursor(0);
    setSourceQuery('');
    setCardOrderIds([]);
    setEditingCardId(null);
    setCardSearch('');
    setCardDifficultyFilter('All');
    setCardStatusFilter('All');
    setCardCursor(0);
    setIsCardFlipped(false);
    setAiNotice(null);
  }, [activeDoc?.id]);

  const activeDocChunks = useMemo(
    () =>
      activeDoc
        ? chunks.filter((c) => c.documentId === activeDoc.id).sort((a, b) => a.chunkIndex - b.chunkIndex)
        : [],
    [activeDoc, chunks],
  );

  const detectedTopics = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const c of activeDocChunks) {
      const sec = (c.sectionTitle || '').trim();
      if (!sec || /^page\s+\d+$/i.test(sec)) continue;
      const lower = sec.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        list.push(sec);
      }
      if (list.length >= 6) break;
    }
    return list;
  }, [activeDocChunks]);

  const activeDocText = useMemo(
    () =>
      activeDocChunks
        .map((c) => `[Page ${c.pageNumber}${c.sectionTitle ? ` · ${c.sectionTitle}` : ''}] ${c.text}`)
        .join('\n\n'),
    [activeDocChunks],
  );

  const activeDocMessages = useMemo(() => {
    if (!activeDoc) return ragMessages;
    return ragMessages.filter((m) => m.documentId === activeDoc.id || (searchScope === 'all' && !m.documentId));
  }, [activeDoc, ragMessages, searchScope]);

  const activeDocCards = useMemo(
    () => (activeDoc ? flashcards.filter((c) => c.documentId === activeDoc.id) : []),
    [activeDoc, flashcards],
  );

  const filteredDocCards = useMemo(() => {
    const q = cardSearch.trim().toLowerCase();
    const base = activeDocCards.filter((c) => {
      if (cardDifficultyFilter !== 'All' && (c.difficulty || 'Medium') !== cardDifficultyFilter) return false;
      const rawStatus = String(c.reviewStatus || 'unreviewed');
      const normalizedStatus =
        rawStatus === 'known' ? 'correct' : rawStatus === 'needs_revision' ? 'incorrect' : rawStatus;
      if (cardStatusFilter !== 'All' && normalizedStatus !== cardStatusFilter) return false;
      if (q && !c.front.toLowerCase().includes(q) && !c.back.toLowerCase().includes(q)) return false;
      return true;
    });
    if (cardOrderIds.length === 0) return base;
    const rank = new Map(cardOrderIds.map((id, i) => [id, i]));
    return [...base].sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999));
  }, [activeDocCards, cardSearch, cardDifficultyFilter, cardStatusFilter, cardOrderIds]);

  const safeCardCursor = filteredDocCards.length > 0 ? Math.min(cardCursor, filteredDocCards.length - 1) : 0;
  const activeFlashcard = filteredDocCards[safeCardCursor] || null;

  const activeDocQuizzes = useMemo(
    () => (activeDoc ? quizzes.filter((q) => q.documentId === activeDoc.id) : []),
    [activeDoc, quizzes],
  );
  const currentDocQuiz =
    activeDocQuizzes.find((q) => q.id === selectedDocQuizId) || activeDocQuizzes[0] || null;
  const safeQuizIdx = currentDocQuiz
    ? Math.min(quizQuestionCursor, Math.max(0, currentDocQuiz.questions.length - 1))
    : 0;
  const activeQuizQuestion = currentDocQuiz?.questions[safeQuizIdx] || null;

  const activeDocAttempts = useMemo(
    () => (activeDoc ? quizAttempts.filter((a) => a.documentId === activeDoc.id) : []),
    [activeDoc, quizAttempts],
  );

  const averageQuizScore = useMemo(() => {
    if (activeDocAttempts.length === 0) return 0;
    return Math.round(
      activeDocAttempts.reduce((sum, att) => sum + Number(att.percentage || 0), 0) / activeDocAttempts.length,
    );
  }, [activeDocAttempts]);

  const aggregatedStrongTopics = useMemo(
    () => Array.from(new Set(activeDocAttempts.flatMap((a) => a.strongTopics || []))),
    [activeDocAttempts],
  );

  const aggregatedWeakTopics = useMemo(
    () => Array.from(new Set(activeDocAttempts.flatMap((a) => a.weakTopics || []))),
    [activeDocAttempts],
  );

  const aggregatedRecommendedPages = useMemo(
    () => Array.from(new Set(activeDocAttempts.flatMap((a) => a.recommendedPages || []))).sort((a, b) => a - b),
    [activeDocAttempts],
  );

  const recommendedRevisionCards = useMemo(() => {
    const weakSet = new Set(aggregatedWeakTopics.map((t) => t.toLowerCase()));
    const pageSet = new Set(aggregatedRecommendedPages);
    return activeDocCards
      .filter((c) => {
        const rs = String(c.reviewStatus || 'unreviewed');
        return (
          rs === 'incorrect' ||
          rs === 'needs_revision' ||
          weakSet.has((c.topic || '').toLowerCase()) ||
          (typeof c.pageNumber === 'number' && pageSet.has(c.pageNumber))
        );
      })
      .slice(0, 6);
  }, [activeDocCards, aggregatedWeakTopics, aggregatedRecommendedPages]);

  const filteredSourceChunks = useMemo(() => {
    const q = sourceQuery.trim().toLowerCase();
    if (!q) return activeDocChunks;
    return activeDocChunks.filter(
      (c) =>
        c.text.toLowerCase().includes(q) ||
        (c.sectionTitle || '').toLowerCase().includes(q) ||
        `page ${c.pageNumber}`.includes(q),
    );
  }, [activeDocChunks, sourceQuery]);

  const handleFileUpload = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['pdf', 'docx', 'txt', 'md'].includes(ext)) {
      setUploadError('Unsupported file type. Please upload a .pdf, .docx, .txt, or .md file.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setUploadError('File exceeds the 15 MB limit.');
      return;
    }

    setUploading(true);
    setUploadError(null);
    setAiNotice(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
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
        title: data.title || file.name.replace(/\.(pdf|docx|txt|md)$/i, ''),
        fileType: data.fileType,
        pageCount: data.pageCount,
        wordCount: data.wordCount,
        contentHash: data.contentHash,
        extractedChunks: data.chunks || [],
        flashcardCount: uploadFlashcardCount,
        quizCount: uploadQuizCount,
      });
      onSelectDoc(saved.id);
      setActiveSubTab('rag');
      setAiNotice({
        message: `Uploaded "${saved.title}" (${data.pageCount} page(s), ${data.chunks?.length || 0} chunks). Running vector embeddings, ${uploadFlashcardCount} flashcards, and ${uploadQuizCount} practice questions...`,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteBody.trim()) {
      setUploadError('Paste your study notes before indexing.');
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      const authHeaders = await getAuthHeaders();
      const resp = await fetch('/api/documents/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          title: pasteTitle.trim() || 'Pasted Study Notes',
          text: pasteBody.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Text extraction failed.');

      const saved = await onUploadExtractedDoc({
        subjectId: 'general',
        title: data.title,
        fileType: 'NOTES',
        pageCount: data.pageCount,
        wordCount: data.wordCount,
        contentHash: data.contentHash,
        extractedChunks: data.chunks || [],
        flashcardCount: uploadFlashcardCount,
        quizCount: uploadQuizCount,
      });
      onSelectDoc(saved.id);
      setActiveSubTab('rag');
      setPasteMode(false);
      setPasteTitle('');
      setPasteBody('');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to save notes.');
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmDelete = async (docId: string) => {
    setDeletingDoc(true);
    try {
      await onDeleteDoc(docId);
      setConfirmDeleteId(null);
      setAiNotice({ message: 'Document, indexed chunks, and local vectors were removed.' });
    } catch (err) {
      setAiNotice({
        message: err instanceof Error ? err.message : 'Failed to delete document.',
        isError: true,
      });
    } finally {
      setDeletingDoc(false);
    }
  };

  const handleSummarize = async () => {
    if (!activeDoc || !activeDocText) return;
    setSummarizing(true);
    setAiNotice(null);
    try {
      const authHeaders = await getAuthHeaders();
      const resp = await fetch('/api/ai/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          provider: activeProvider,
          title: activeDoc.title,
          text: activeDocText,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAiNotice({
          message: data.error || 'AI summarization failed.',
          instructions: data.instructions,
          isError: true,
        });
        return;
      }
      await onSaveSummary(activeDoc.id, data.summary, `${data.provider} (${data.model}) · ${data.latencyMs}ms`);
      setActiveSubTab('sources');
      setAiNotice({
        message: `Summary updated using ${data.provider.toUpperCase()} Free Tier in ${(data.latencyMs / 1000).toFixed(2)}s.`,
      });
    } catch (err) {
      setAiNotice({
        message: err instanceof Error ? err.message : 'Network error during summarization.',
        isError: true,
      });
    } finally {
      setSummarizing(false);
    }
  };

  const handleGenerateCards = async () => {
    if (!activeDoc || !activeDocText) return;
    setGeneratingCards(true);
    setAiNotice(null);
    try {
      const createdCount = await onGenerateFlashcardsFromDoc(activeDoc, activeDocText, docFlashcardCount);
      setActiveSubTab('flashcards');
      setCardCursor(0);
      setIsCardFlipped(false);
      setAiNotice({
        message: `Generated and saved ${createdCount} SM-2 flashcards from "${activeDoc.title}".`,
      });
    } catch (err) {
      setAiNotice({
        message: err instanceof Error ? err.message : 'Failed to generate flashcards.',
        isError: true,
      });
    } finally {
      setGeneratingCards(false);
    }
  };

  const handleGenerateCustomQuiz = async () => {
    if (!activeDoc || !activeDocText) return;
    setGeneratingQuiz(true);
    setAiNotice(null);
    try {
      const created = await onGenerateQuizFromDoc(activeDoc, {
        text: activeDocText,
        count: quizCount,
        questionType: quizType,
        difficulty: quizDifficulty,
        stayOnCurrentTab: true,
      });
      if (created) {
        setSelectedDocQuizId(created.id);
        setQuizQuestionCursor(0);
      }
      setActiveSubTab('quiz');
    } catch (err) {
      setAiNotice({
        message: err instanceof Error ? err.message : 'Failed to generate practice questions.',
        isError: true,
      });
    } finally {
      setGeneratingQuiz(false);
    }
  };

  const handleAskRag = async (e: React.FormEvent, presetQuestion?: string) => {
    e.preventDefault();
    const question = (presetQuestion ?? ragInput).trim();
    if (!question || documents.length === 0) return;

    if (!presetQuestion) setRagInput('');
    setRagLoading(true);
    try {
      await onAskDocumentRag({
        docObj: activeDoc,
        question,
        searchScope,
      });
    } catch (err) {
      setAiNotice({
        message: err instanceof Error ? err.message : 'Failed to query document RAG.',
        isError: true,
      });
    } finally {
      setRagLoading(false);
    }
  };

  const handleShuffleCards = () => {
    const ids = activeDocCards.map((c) => c.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setCardOrderIds(ids);
    setCardCursor(0);
    setIsCardFlipped(false);
  };

  const handleCreateManualDocCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDoc || !newCardFront.trim() || !newCardBack.trim()) return;
    await onAddManualFlashcard(activeDoc.subjectId || 'general', newCardFront.trim(), newCardBack.trim(), {
      difficulty: newCardDifficulty,
      documentId: activeDoc.id,
      pageNumber: 1,
      topic: activeDoc.title,
    });
    setNewCardFront('');
    setNewCardBack('');
    setShowAddDocCard(false);
    setCardCursor(0);
  };

  const correctCardCount = activeDocCards.filter((c) => {
    const s = String(c.reviewStatus || '');
    return s === 'correct' || s === 'known';
  }).length;
  const incorrectCardCount = activeDocCards.filter((c) => {
    const s = String(c.reviewStatus || '');
    return s === 'incorrect' || s === 'needs_revision';
  }).length;
  const unreviewedCardCount = activeDocCards.filter(
    (c) => !c.reviewStatus || c.reviewStatus === 'unreviewed',
  ).length;
  const dueDocCardCount = activeDocCards.filter((c) => isCardDue(c.nextReviewAt)).length;

  const hasRetryableStep =
    activeDoc?.processingSteps &&
    (activeDoc.processingSteps.embeddings.status !== 'completed' ||
      activeDoc.processingSteps.flashcards.status !== 'completed' ||
      activeDoc.processingSteps.questions.status !== 'completed');

  const activeProviderConfigured = Boolean(
    providerStatus?.providers[activeProvider]?.configured || activeProvider === 'ollama',
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left 4-Column Upload & Document Selector */}
      <div className="lg:col-span-4 flex flex-col gap-6">
        <section
          aria-label="Upload course material"
          onDragOver={(e) => {
            if (!pasteMode) {
              e.preventDefault();
              setIsDragging(true);
            }
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            if (!pasteMode) {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileUpload(file);
            }
          }}
          className={`bg-white dark:bg-slate-900 border-2 border-dashed rounded-lg p-5 flex flex-col gap-4 transition-colors ${
            isDragging
              ? 'border-[#0560FD] bg-[#EFF6FF] dark:bg-blue-950/30'
              : 'border-[#CBD5E1] dark:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#334155] dark:text-slate-300">
              Upload learning material
            </span>
            <button
              type="button"
              onClick={() => setPasteMode((m) => !m)}
              className="text-xs font-semibold text-[#0560FD] hover:underline"
            >
              {pasteMode ? 'Switch to file upload' : 'Paste notes instead'}
            </button>
          </div>

          {uploadError && (
            <div role="alert" className="p-2.5 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-200">
              {uploadError}
            </div>
          )}

          {pasteMode ? (
            <form onSubmit={handlePasteSubmit} className="flex flex-col gap-3">
              <input
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="Note title (e.g. Lecture 08: Enzymology)"
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm"
              />
              <textarea
                rows={4}
                value={pasteBody}
                onChange={(e) => setPasteBody(e.target.value)}
                placeholder="Paste lecture notes or textbook excerpts here..."
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm"
              />
              <button
                type="submit"
                disabled={uploading}
                className="w-full py-2 px-4 bg-[#0560FD] text-white text-sm font-semibold rounded-md hover:bg-[#0551E0] disabled:opacity-60"
              >
                {uploading ? 'Indexing...' : 'Index & process notes'}
              </button>
            </form>
          ) : (
            <div className="flex flex-col items-center text-center gap-2 py-3">
              <div className="w-10 h-10 rounded-full bg-[#EFF6FF] dark:bg-blue-950 text-[#0560FD] flex items-center justify-center">
                <span className="material-symbols-outlined text-[22px]" aria-hidden="true">picture_as_pdf</span>
              </div>
              <h2 className="text-sm font-semibold text-[#0A0A0A] dark:text-slate-100">
                {isDragging ? 'Drop PDF to extract pages' : 'Drop PDF, DOCX, or TXT notes'}
              </h2>
              <p className="text-xs text-[#475569] dark:text-slate-400">
                Local extraction + vector embeddings + auto flashcards &amp; quiz (max 15 MB).
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt,.md,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileUpload(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 bg-[#0560FD] text-white text-xs font-semibold rounded-md hover:bg-[#0551E0] disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">upload_file</span>
                <span>{uploading ? 'Extracting & indexing...' : 'Upload PDF / DOCX / TXT'}</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800 text-xs">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Auto flashcards</span>
              <select
                value={uploadFlashcardCount}
                onChange={(e) => setUploadFlashcardCount(Number(e.target.value))}
                className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
              >
                {[5, 10, 15, 20, 25, 30].map((n) => (
                  <option key={n} value={n}>{n} cards</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Auto quiz Qs</span>
              <select
                value={uploadQuizCount}
                onChange={(e) => setUploadQuizCount(Number(e.target.value))}
                className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
              >
                {[5, 10, 15, 20, 25, 30].map((n) => (
                  <option key={n} value={n}>{n} Qs</option>
                ))}
              </select>
            </label>
          </div>
        </section>

        {/* Indexed Documents */}
        <section
          aria-labelledby="indexed-heading"
          className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-5 shadow-sm flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="indexed-heading" className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">
              My documents
            </h2>
            <span className="font-mono text-xs text-[#64748B] dark:text-slate-400">
              {documents.length} total
            </span>
          </div>

          {documents.length === 0 ? (
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              No extracted documents yet. Upload a PDF or DOCX above to begin.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {documents.map((doc) => {
                const isSelected = activeDoc?.id === doc.id;
                const docCardCount = flashcards.filter((f) => f.documentId === doc.id).length;
                return (
                  <li key={doc.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDoc(doc.id);
                        setConfirmDeleteId(null);
                        setCardCursor(0);
                        setIsCardFlipped(false);
                      }}
                      className={`w-full text-left border rounded-md p-3 flex flex-col gap-1 transition-colors ${
                        isSelected
                          ? 'bg-[#EFF6FF] dark:bg-blue-950/50 border-[#0560FD]'
                          : 'bg-[#F8FAFC] dark:bg-slate-800/60 border-[#E2E8F0] dark:border-slate-700 hover:border-[#0560FD]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-mono">
                        <span className={isSelected ? 'text-[#0560FD] font-semibold' : 'text-[#475569] dark:text-slate-400'}>
                          {doc.fileType}
                        </span>
                        <span className="tabular-nums text-[#64748B] dark:text-slate-400">{doc.pageCount}p</span>
                      </div>
                      <span className="text-sm font-semibold text-[#0A0A0A] dark:text-slate-100 line-clamp-1">
                        {doc.title}
                      </span>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#475569] dark:text-slate-400">
                        <span>{doc.chunkCount} chunks · {docCardCount} cards</span>
                        {doc.processingStatus === 'processing' && (
                          <span className="text-[#0560FD] font-semibold">Processing...</span>
                        )}
                        {doc.processingStatus === 'partial' && (
                          <span className="text-amber-700 dark:text-amber-300 font-semibold">Vectors ready</span>
                        )}
                        {doc.processingStatus === 'completed' && (
                          <span className="text-[#0F766E] dark:text-teal-300 font-semibold">Ready</span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Right 8-Column Interactive Per-Document Workspace */}
      <div className="lg:col-span-8 flex flex-col gap-5">
        {aiNotice && (
          <div
            role={aiNotice.isError ? 'alert' : 'status'}
            className={`p-4 rounded-lg border text-xs flex flex-col gap-2 ${
              aiNotice.isError
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100'
                : 'bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-900 text-teal-950 dark:text-teal-100'
            }`}
          >
            <span className="font-semibold">{aiNotice.message}</span>
            {aiNotice.instructions && <span className="opacity-90">{aiNotice.instructions}</span>}
            {aiNotice.isError && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {(['nvidia', 'groq', 'gemini', 'ollama'] as FreeProviderId[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onSwitchProvider(p)}
                    className={`px-2.5 py-1 rounded text-xs font-semibold border ${
                      activeProvider === p
                        ? 'bg-[#0560FD] text-white border-[#0560FD]'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    Switch to {p.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Document Header + Post-Processing Pipeline Status */}
        <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-5 shadow-sm flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <h2 className="text-lg font-bold text-[#0A0A0A] dark:text-slate-100 truncate">
                {activeDoc ? activeDoc.title : 'Select or upload a document'}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] dark:text-slate-400">
                {activeDoc ? (
                  <>
                    <span className="font-mono">
                      {activeDoc.fileType} · {activeDoc.pageCount} page(s) · {activeDoc.wordCount.toLocaleString()} words · {activeDocChunks.length} chunks
                    </span>
                    <span>·</span>
                    <span>
                      Storage: {storageBackend === 'firestore' ? 'Firestore Cloud' : 'Local JSON'}
                    </span>
                    <span>·</span>
                    <span>
                      AI: {activeProvider.toUpperCase()} {activeProviderConfigured ? '(Ready)' : '(Key not set — Local Extractive active)'}
                    </span>
                  </>
                ) : (
                  <span>Upload a PDF, DOCX, or TXT file on the left to unlock Ask Your Document, Flashcards, and Quizzes.</span>
                )}
              </div>
            </div>

            {activeDoc && (
              <div className="flex items-center gap-2 shrink-0">
                {hasRetryableStep && (
                  <button
                    type="button"
                    disabled={retryingStage !== null}
                    onClick={async () => {
                      setRetryingStage('all');
                      try {
                        await onRetryProcessing(activeDoc, 'all');
                      } finally {
                        setRetryingStage(null);
                      }
                    }}
                    className="px-3 py-1.5 bg-[#EFF6FF] dark:bg-blue-950/60 text-[#0560FD] dark:text-blue-300 border border-[#BFDBFE] dark:border-blue-800 rounded text-xs font-semibold hover:bg-blue-100 disabled:opacity-60"
                  >
                    {retryingStage === 'all' ? 'Retrying...' : 'Retry all steps'}
                  </button>
                )}

                {confirmDeleteId === activeDoc.id ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={deletingDoc}
                      onClick={() => handleConfirmDelete(activeDoc.id)}
                      className="px-2.5 py-1.5 bg-red-600 text-white rounded text-xs font-semibold hover:bg-red-700 disabled:opacity-60"
                    >
                      {deletingDoc ? 'Deleting...' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      disabled={deletingDoc}
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(activeDoc.id)}
                    aria-label="Delete document"
                    className="inline-flex items-center justify-center w-9 h-9 rounded border border-[#CBD5E1] dark:border-slate-700 text-[#64748B] hover:text-red-600 hover:border-red-300"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">delete</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {activeDoc && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 font-mono text-[#334155] dark:text-slate-300">
                Stage: {activeDoc.pipelineStage || (activeDoc.processingStatus === 'completed' ? 'Completed' : 'Uploaded')}
              </span>
              {activeDoc.embeddingEngine && (
                <span className="px-2.5 py-1 rounded bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 font-mono text-[#334155] dark:text-slate-300">
                  Vectors: {activeDoc.vectorStore || 'local-json'} ({activeDoc.embeddingEngine})
                </span>
              )}
              {detectedTopics.length > 0 && (
                <span className="text-[#475569] dark:text-slate-400">
                  Key sections: {detectedTopics.slice(0, 4).join(' · ')}
                </span>
              )}
            </div>
          )}

          {/* 4-Step Post-Submission Pipeline Strip with Independent Stage Retries */}
          {activeDoc?.processingSteps && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 text-xs">
              {(
                [
                  { label: '1. Text Extraction', stageKey: null, step: activeDoc.processingSteps.extraction },
                  { label: '2. Vector Index', stageKey: 'embeddings' as const, step: activeDoc.processingSteps.embeddings },
                  { label: '3. Flashcards', stageKey: 'flashcards' as const, step: activeDoc.processingSteps.flashcards },
                  { label: '4. Practice Quiz', stageKey: 'questions' as const, step: activeDoc.processingSteps.questions },
                ]
              ).map((item) => {
                const canRetryStage =
                  item.stageKey !== null &&
                  item.step.status !== 'completed' &&
                  item.step.status !== 'processing';
                return (
                  <div
                    key={item.label}
                    className={`border rounded p-2.5 flex flex-col justify-between gap-1 ${stepBadgeStyle(item.step.status)}`}
                  >
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between gap-1 font-semibold">
                        <span>{item.label}</span>
                        <span className="uppercase text-[10px] font-mono">{item.step.status.replace('_', ' ')}</span>
                      </div>
                      <span className="text-[11px] opacity-90 line-clamp-2">{item.step.message}</span>
                    </div>
                    {canRetryStage && item.stageKey && (
                      <button
                        type="button"
                        disabled={retryingStage !== null}
                        onClick={async () => {
                          setRetryingStage(item.stageKey);
                          try {
                            await onRetryProcessing(activeDoc, item.stageKey!);
                          } finally {
                            setRetryingStage(null);
                          }
                        }}
                        className="self-start mt-1 px-2 py-0.5 rounded bg-white/80 dark:bg-slate-900/80 border border-current text-[11px] font-semibold hover:opacity-85 disabled:opacity-50"
                      >
                        {retryingStage === item.stageKey ? 'Retrying...' : 'Retry stage'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 5 Interactive Learning Tabs */}
          {activeDoc && (
            <nav aria-label="Document learning tabs" className="flex flex-wrap items-center gap-1.5 border-t border-[#E2E8F0] dark:border-slate-800 pt-3">
              {(
                [
                  { id: 'rag', label: 'Ask Your Document', count: activeDocMessages.length },
                  { id: 'flashcards', label: 'Flashcards', count: activeDocCards.length },
                  { id: 'quiz', label: 'Practice Questions', count: activeDocQuizzes.length },
                  { id: 'sources', label: 'Document Sources', count: activeDocChunks.length },
                  { id: 'progress', label: 'Learning Progress', count: activeDocAttempts.length },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveSubTab(t.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                    activeSubTab === t.id
                      ? 'bg-[#0560FD] text-white'
                      : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#334155] dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700 hover:border-[#0560FD]'
                  }`}
                >
                  <span>{t.label}</span>
                  <span className="font-mono text-[11px] opacity-80 tabular-nums">({t.count})</span>
                </button>
              ))}
            </nav>
          )}
        </section>

        {/* TAB 1: Ask Your Document (Hybrid Vector + BM25 RAG Chat) */}
        {activeSubTab === 'rag' && (
          <section
            aria-labelledby="rag-heading"
            className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-5 shadow-sm flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] dark:border-slate-800 pb-3">
              <div>
                <h3 id="rag-heading" className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">
                  Ask Your Document
                </h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Hybrid Vector + BM25 retrieval · Answers cite exact page numbers &amp; sections, or state when info is missing.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setSearchScope('current')}
                  className={`px-2.5 py-1 rounded font-semibold border ${
                    searchScope === 'current'
                      ? 'bg-[#EFF6FF] dark:bg-blue-950/60 text-[#0560FD] border-[#0560FD]'
                      : 'bg-white dark:bg-slate-900 text-[#475569] dark:text-slate-300 border-[#CBD5E1] dark:border-slate-700'
                  }`}
                >
                  This document
                </button>
                <button
                  type="button"
                  onClick={() => setSearchScope('all')}
                  className={`px-2.5 py-1 rounded font-semibold border ${
                    searchScope === 'all'
                      ? 'bg-[#EFF6FF] dark:bg-blue-950/60 text-[#0560FD] border-[#0560FD]'
                      : 'bg-white dark:bg-slate-900 text-[#475569] dark:text-slate-300 border-[#CBD5E1] dark:border-slate-700'
                  }`}
                >
                  All documents
                </button>
                {activeDoc && activeDocMessages.length > 0 && (
                  <button
                    type="button"
                    disabled={clearingChat}
                    onClick={async () => {
                      setClearingChat(true);
                      try {
                        await onClearChat(activeDoc.id);
                      } finally {
                        setClearingChat(false);
                      }
                    }}
                    className="px-2.5 py-1 rounded font-semibold border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                  >
                    {clearingChat ? 'Clearing...' : 'Clear chat'}
                  </button>
                )}
              </div>
            </div>

            {activeDoc && activeDocMessages.length === 0 && (
              <div className="flex flex-wrap gap-2">
                {[
                  'What are the key definitions and main concepts in this document?',
                  'Explain the core mechanisms or formulas covered with page numbers.',
                  'List important facts I should memorize for an exam.',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={ragLoading}
                    onClick={(e) => void handleAskRag(e, prompt)}
                    className="text-left text-xs px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/70 text-[#334155] dark:text-slate-200 hover:border-[#0560FD]"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-3 min-h-[260px] max-h-[460px] overflow-y-auto pr-1">
              {activeDocMessages.length === 0 ? (
                <div className="text-xs text-[#64748B] dark:text-slate-400 py-10 text-center">
                  {activeDoc
                    ? `Ask any question about "${activeDoc.title}". Answers are grounded in your uploaded pages with supporting excerpts.`
                    : 'Upload or select a document to start asking questions.'}
                </div>
              ) : (
                activeDocMessages.map((msg) => {
                  if (msg.role === 'student') {
                    return (
                      <div key={msg.id} className="self-end max-w-lg bg-[#0560FD] text-white rounded-md p-3 text-sm">
                        {msg.content}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={msg.id}
                      className={`self-start max-w-2xl border rounded-md p-3.5 flex flex-col gap-2.5 ${
                        msg.role === 'error'
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100'
                          : 'bg-[#F8FAFC] dark:bg-slate-800/70 border-[#E2E8F0] dark:border-slate-700 text-[#0A0A0A] dark:text-slate-100'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#64748B] dark:text-slate-400">
                        <span>
                          {msg.mode === 'local-extractive'
                            ? 'LOCAL EXTRACTIVE MATCH (No external AI key configured)'
                            : msg.mode === 'grounded-guard'
                              ? 'DOCUMENT GROUNDING GUARD'
                              : msg.provider
                                ? `${msg.provider.toUpperCase()} FREE TIER`
                                : 'ASSISTANT'}
                        </span>
                        <div className="flex items-center gap-2">
                          {typeof msg.latencyMs === 'number' && <span>{msg.latencyMs}ms</span>}
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(msg.content);
                                setCopiedMsgId(msg.id);
                                setTimeout(() => setCopiedMsgId((cur) => (cur === msg.id ? null : cur)), 1800);
                              } catch {
                                // Clipboard unsupported in non-HTTPS test contexts
                              }
                            }}
                            className="px-2 py-0.5 rounded border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 font-sans font-semibold text-[11px] hover:border-[#0560FD]"
                          >
                            {copiedMsgId === msg.id ? 'Copied' : 'Copy answer'}
                          </button>
                        </div>
                      </div>

                      <p className="text-sm leading-relaxed whitespace-pre-line">{msg.content}</p>

                      {msg.providerNotice && (
                        <div className="p-2.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-100">
                          <span className="font-semibold">Free AI Provider Note: </span>
                          <span>{msg.providerNotice.instructions || msg.providerNotice.message}</span>
                        </div>
                      )}

                      {msg.instructions && <p className="text-xs opacity-85">{msg.instructions}</p>}

                      {msg.citations && msg.citations.length > 0 && (
                        <div className="flex flex-col gap-1.5 pt-2 border-t border-[#E2E8F0] dark:border-slate-700">
                          <span className="text-[11px] font-semibold text-[#0560FD] dark:text-blue-400 uppercase tracking-wide">
                            Retrieved Source Passages
                          </span>
                          {msg.citations.slice(0, 3).map((cit, i) => (
                            <div
                              key={`${cit.documentId}_${i}`}
                              className="p-2 rounded bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 text-xs flex flex-col gap-0.5"
                            >
                              <span className="font-mono font-semibold text-[#0560FD] dark:text-blue-400">
                                {cit.documentTitle} · Page {cit.pageNumber}
                                {cit.sectionTitle ? ` · ${cit.sectionTitle}` : ''}
                              </span>
                              <span className="text-[#475569] dark:text-slate-300 leading-relaxed">
                                {cit.excerpt}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <form
              className="flex items-center gap-2 pt-3 border-t border-[#E2E8F0] dark:border-slate-800"
              onSubmit={(e) => void handleAskRag(e)}
            >
              <label htmlFor="rag-input" className="sr-only">
                Ask a question about your uploaded document
              </label>
              <input
                id="rag-input"
                type="text"
                value={ragInput}
                onChange={(e) => setRagInput(e.target.value)}
                placeholder={
                  activeDoc
                    ? `Ask a question about "${activeDoc.title}"...`
                    : 'Upload or select a document first...'
                }
                disabled={documents.length === 0 || ragLoading}
                className="flex-1 px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm focus:border-[#0560FD] focus:outline-none"
              />
              <button
                type="submit"
                disabled={documents.length === 0 || ragLoading || !ragInput.trim()}
                className="px-4 py-2 bg-[#0560FD] text-white rounded font-semibold text-sm hover:bg-[#0551E0] disabled:opacity-60 whitespace-nowrap"
              >
                {ragLoading ? 'Searching...' : 'Ask document'}
              </button>
            </form>
          </section>
        )}

        {/* TAB 2: Document Flashcards (Flip, Shuffle, Edit, Delete, Filter & SM-2) */}
        {activeSubTab === 'flashcards' && activeDoc && (
          <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-5 shadow-sm flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">
                  Document Flashcards ({activeDocCards.length})
                </h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  {correctCardCount} known · {incorrectCardCount} needs revision · {unreviewedCardCount} unreviewed · {dueDocCardCount} due now
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Flashcard count to generate"
                  value={docFlashcardCount}
                  onChange={(e) => setDocFlashcardCount(Number(e.target.value))}
                  className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
                >
                  {[5, 10, 15, 20, 25, 30].map((n) => (
                    <option key={n} value={n}>{n} cards</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={generatingCards || !activeDocText}
                  onClick={handleGenerateCards}
                  className="px-3 py-1.5 bg-[#0560FD] text-white rounded text-xs font-semibold hover:bg-[#0551E0] disabled:opacity-60"
                >
                  {generatingCards ? 'Generating...' : 'Generate flashcards (AI)'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddDocCard((v) => !v)}
                  className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold text-[#0560FD]"
                >
                  {showAddDocCard ? 'Close form' : '+ Add card'}
                </button>
                <button
                  type="button"
                  disabled={activeDocCards.length < 2}
                  onClick={handleShuffleCards}
                  className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold disabled:opacity-50"
                >
                  Shuffle
                </button>
                <button
                  type="button"
                  disabled={activeDocCards.length === 0}
                  onClick={() => exportFlashcardsPdf(activeDocCards)}
                  className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold disabled:opacity-50"
                >
                  Export PDF
                </button>
              </div>
            </div>

            {showAddDocCard && (
              <form
                onSubmit={handleCreateManualDocCard}
                className="p-4 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end"
              >
                <div className="flex flex-col gap-1 sm:col-span-1">
                  <label className="text-xs font-semibold">Difficulty</label>
                  <select
                    value={newCardDifficulty}
                    onChange={(e) => setNewCardDifficulty(e.target.value as DifficultyLevel)}
                    className="px-2.5 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs"
                  >
                    <option value="Easy">Easy</option>
                    <option value="Medium">Medium</option>
                    <option value="Hard">Hard</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1 sm:col-span-1">
                  <label className="text-xs font-semibold">Question</label>
                  <input
                    type="text"
                    required
                    value={newCardFront}
                    onChange={(e) => setNewCardFront(e.target.value)}
                    placeholder="Front prompt..."
                    className="px-2.5 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1 sm:col-span-1">
                  <label className="text-xs font-semibold">Answer</label>
                  <input
                    type="text"
                    required
                    value={newCardBack}
                    onChange={(e) => setNewCardBack(e.target.value)}
                    placeholder="Back answer..."
                    className="px-2.5 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3 py-2 bg-[#0560FD] text-white rounded text-xs font-semibold hover:bg-[#0551E0]"
                >
                  Save card
                </button>
              </form>
            )}

            {/* Search & Filters */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={cardSearch}
                onChange={(e) => {
                  setCardSearch(e.target.value);
                  setCardCursor(0);
                }}
                placeholder="Search flashcards..."
                className="flex-1 min-w-[180px] px-3 py-1.5 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs"
              />
              <select
                aria-label="Filter by difficulty"
                value={cardDifficultyFilter}
                onChange={(e) => {
                  setCardDifficultyFilter(e.target.value as 'All' | DifficultyLevel);
                  setCardCursor(0);
                }}
                className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs"
              >
                <option value="All">All difficulties</option>
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
              <select
                aria-label="Filter by review status"
                value={cardStatusFilter}
                onChange={(e) => {
                  setCardStatusFilter(e.target.value as 'All' | 'unreviewed' | 'correct' | 'incorrect');
                  setCardCursor(0);
                }}
                className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs"
              >
                <option value="All">All statuses</option>
                <option value="unreviewed">Unreviewed</option>
                <option value="correct">Known</option>
                <option value="incorrect">Needs revision</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  setCardStatusFilter((prev) => (prev === 'incorrect' ? 'All' : 'incorrect'));
                  setCardCursor(0);
                }}
                className={`px-2.5 py-1.5 rounded text-xs font-semibold border ${
                  cardStatusFilter === 'incorrect'
                    ? 'bg-[#FFDAD6] border-[#BA1A1A] text-[#93000A]'
                    : 'bg-white dark:bg-slate-950 border-[#CBD5E1] dark:border-slate-700 text-[#334155] dark:text-slate-300'
                }`}
              >
                Review missed ({incorrectCardCount})
              </button>
            </div>

            {!activeFlashcard ? (
              <div className="py-10 text-center text-xs text-[#64748B] dark:text-slate-400">
                No flashcards match this filter yet. Click "Generate flashcards (AI)" above (requires a free Groq/Gemini/Ollama provider) or "+ Add card" to create your own.
              </div>
            ) : editingCardId === activeFlashcard.id ? (
              <div className="p-4 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#0560FD] flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0560FD]">Edit Flashcard</span>
                  <select
                    value={editDifficulty}
                    onChange={(e) => setEditDifficulty(e.target.value as DifficultyLevel)}
                    className="px-2 py-1 text-xs rounded border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="Easy">Easy</option>
                    <option value="Medium">Medium</option>
                    <option value="Hard">Hard</option>
                  </select>
                </div>
                <textarea
                  rows={2}
                  value={editFront}
                  onChange={(e) => setEditFront(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded"
                />
                <textarea
                  rows={3}
                  value={editBack}
                  onChange={(e) => setEditBack(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded"
                />
                <input
                  type="text"
                  value={editTopic}
                  onChange={(e) => setEditTopic(e.target.value)}
                  placeholder="Topic (optional)..."
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingCardId(null)}
                    className="px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] rounded"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await onEditFlashcard(activeFlashcard.id, {
                        front: editFront,
                        back: editBack,
                        difficulty: editDifficulty,
                        topic: editTopic,
                      });
                      setEditingCardId(null);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-[#0560FD] text-white rounded"
                  >
                    Save changes
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-mono">
                    <span className="font-semibold text-[#0560FD]">
                      Card {safeCardCursor + 1} / {filteredDocCards.length}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">
                      {activeFlashcard.difficulty || 'Medium'}
                    </span>
                    <span className="text-[#64748B] dark:text-slate-400">
                      Page {activeFlashcard.pageNumber || 1}
                      {activeFlashcard.sectionTitle ? ` · ${activeFlashcard.sectionTitle}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onSpeakText(`${activeFlashcard.front}. ${activeFlashcard.back}`, `dfc_${activeFlashcard.id}`)
                      }
                      className="px-2.5 py-1 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
                    >
                      {speakingId === `dfc_${activeFlashcard.id}` ? 'Stop TTS' : 'Listen'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCardId(activeFlashcard.id);
                        setEditFront(activeFlashcard.front);
                        setEditBack(activeFlashcard.back);
                        setEditDifficulty(activeFlashcard.difficulty || 'Medium');
                        setEditTopic(activeFlashcard.topic || '');
                      }}
                      className="px-2.5 py-1 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteFlashcard(activeFlashcard.id)}
                      className="px-2.5 py-1 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 rounded text-xs font-semibold"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {/* Click-to-flip Flashcard */}
                <button
                  type="button"
                  onClick={() => setIsCardFlipped((f) => !f)}
                  className="w-full text-left bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#CBD5E1] dark:border-slate-700 hover:border-[#0560FD] rounded-lg p-6 min-h-[170px] flex flex-col justify-between gap-4 transition-colors"
                >
                  <div className="flex items-center justify-between text-xs font-semibold text-[#64748B] dark:text-slate-400">
                    <span>{isCardFlipped ? 'ANSWER (Click to flip back)' : 'QUESTION (Click to flip & reveal answer)'}</span>
                    <span className="font-mono uppercase text-[11px]">
                      Status:{' '}
                      {(() => {
                        const rs = String(activeFlashcard.reviewStatus || 'unreviewed');
                        if (rs === 'correct' || rs === 'known') return 'Known';
                        if (rs === 'incorrect' || rs === 'needs_revision') return 'Needs revision';
                        return 'Unreviewed';
                      })()}
                    </span>
                  </div>
                  <p className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100 leading-relaxed">
                    {isCardFlipped ? activeFlashcard.back : activeFlashcard.front}
                  </p>
                  {isCardFlipped && activeFlashcard.topic && (
                    <span className="text-xs text-[#0560FD] dark:text-blue-400 font-mono">
                      Topic: {activeFlashcard.topic}
                    </span>
                  )}
                </button>

                {/* SM-2 Review Buttons + Navigation */}
                {(() => {
                  const previews = computeNextReviewPreviews(activeFlashcard);
                  const advanceNext = () => {
                    setIsCardFlipped(false);
                    setCardCursor((idx) => (idx + 1) % Math.max(1, filteredDocCards.length));
                  };
                  return (
                    <div className="flex flex-col gap-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await onRateFlashcard(activeFlashcard.id, 'again');
                            advanceNext();
                          }}
                          className="px-3 py-2 bg-[#FFDAD6] text-[#93000A] rounded font-semibold text-xs hover:opacity-90"
                        >
                          Needs Revision · {previews.again}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await onRateFlashcard(activeFlashcard.id, 'hard');
                            advanceNext();
                          }}
                          className="px-3 py-2 bg-[#FEF3C7] text-[#B45309] rounded font-semibold text-xs hover:opacity-90"
                        >
                          Hard · {previews.hard}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await onRateFlashcard(activeFlashcard.id, 'good');
                            advanceNext();
                          }}
                          className="px-3 py-2 bg-[#EFF6FF] text-[#0560FD] rounded font-semibold text-xs hover:opacity-90"
                        >
                          Mark as Known · {previews.good}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await onRateFlashcard(activeFlashcard.id, 'easy');
                            advanceNext();
                          }}
                          className="px-3 py-2 bg-[#CCFBF1] text-[#0F766E] rounded font-semibold text-xs hover:opacity-90"
                        >
                          Easy · {previews.easy}
                        </button>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => {
                            setIsCardFlipped(false);
                            setCardCursor((c) => Math.max(0, c - 1));
                          }}
                          disabled={safeCardCursor === 0}
                          className="px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] dark:border-slate-700 rounded disabled:opacity-40"
                        >
                          Prev card
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsCardFlipped((f) => !f)}
                          className="px-3 py-1.5 text-xs font-semibold text-[#0560FD]"
                        >
                          {isCardFlipped ? 'Show question' : 'Flip card'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsCardFlipped(false);
                            setCardCursor((c) => Math.min(filteredDocCards.length - 1, c + 1));
                          }}
                          disabled={safeCardCursor >= filteredDocCards.length - 1}
                          className="px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] dark:border-slate-700 rounded disabled:opacity-40"
                        >
                          Next card
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: Configurable Blind Practice Questions */}
        {activeSubTab === 'quiz' && activeDoc && (
          <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-5 shadow-sm flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#475569] dark:text-slate-400">Questions</label>
                  <select
                    value={quizCount}
                    onChange={(e) => setQuizCount(Number(e.target.value))}
                    className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
                  >
                    {[5, 10, 15, 20, 25, 30].map((n) => (
                      <option key={n} value={n}>{n} Qs</option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#475569] dark:text-slate-400">Format</label>
                  <select
                    value={quizType}
                    onChange={(e) => setQuizType(e.target.value)}
                    className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
                  >
                    <option value="Mixed">Mixed</option>
                    <option value="MCQ">MCQ</option>
                    <option value="True/False">True / False</option>
                    <option value="Short Answer">Short Answer</option>
                    <option value="Descriptive">Descriptive</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#475569] dark:text-slate-400">Difficulty</label>
                  <select
                    value={quizDifficulty}
                    onChange={(e) => setQuizDifficulty(e.target.value)}
                    className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
                  >
                    <option value="Mixed">Mixed</option>
                    <option value="Easy">Easy</option>
                    <option value="Medium">Medium</option>
                    <option value="Hard">Hard</option>
                  </select>
                </div>
              </div>

              <button
                type="button"
                disabled={generatingQuiz || !activeDocText}
                onClick={handleGenerateCustomQuiz}
                className="px-4 py-2 bg-[#0560FD] text-white rounded text-xs font-semibold hover:bg-[#0551E0] disabled:opacity-60"
              >
                {generatingQuiz ? 'Generating...' : 'Generate practice quiz (AI)'}
              </button>
            </div>

            {!currentDocQuiz || !activeQuizQuestion ? (
              <div className="py-10 text-center text-xs text-[#64748B] dark:text-slate-400">
                No practice questions generated for "{activeDoc.title}" yet. Choose format &amp; difficulty above and click "Generate practice quiz (AI)". Answers stay hidden until you submit!
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {activeDocQuizzes.length > 1 && (
                  <select
                    value={currentDocQuiz.id}
                    onChange={(e) => {
                      setSelectedDocQuizId(e.target.value);
                      setQuizQuestionCursor(0);
                    }}
                    className="px-3 py-1.5 bg-[#F8FAFC] dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
                  >
                    {activeDocQuizzes.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.title} · {q.status === 'completed' ? `Score ${q.score}/${q.totalQuestions}` : 'In progress (Blind)'}
                      </option>
                    ))}
                  </select>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold text-[#0560FD]">
                    Question {safeQuizIdx + 1} of {currentDocQuiz.questions.length} ·{' '}
                    {activeQuizQuestion.questionType || 'MCQ'} · {activeQuizQuestion.difficulty || 'Medium'}
                  </span>
                  <span className="font-mono text-[#475569] dark:text-slate-400">
                    {currentDocQuiz.status === 'completed'
                      ? `Final Score: ${currentDocQuiz.score}/${currentDocQuiz.totalQuestions}`
                      : 'Answers hidden until final submit'}
                  </span>
                </div>

                <p className="text-sm font-semibold text-[#0A0A0A] dark:text-slate-100 leading-relaxed">
                  {activeQuizQuestion.prompt}
                </p>

                {Array.isArray(activeQuizQuestion.options) && activeQuizQuestion.options.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {activeQuizQuestion.options.map((opt, optIdx) => {
                      const chosen = activeQuizQuestion.selectedIndex === optIdx;
                      const graded = currentDocQuiz.status === 'completed';
                      const isRight = graded && optIdx === activeQuizQuestion.correctIndex;

                      let style =
                        'bg-[#F8FAFC] dark:bg-slate-800/60 border-[#E2E8F0] dark:border-slate-700 text-[#0A0A0A] dark:text-slate-100 hover:border-[#0560FD]';
                      if (graded && isRight) {
                        style = 'bg-[#CCFBF1] dark:bg-teal-950/70 border-[#16A085] text-[#0F766E] dark:text-teal-200 font-semibold';
                      } else if (graded && chosen && !isRight) {
                        style = 'bg-[#FFDAD6] dark:bg-red-950/70 border-[#BA1A1A] text-[#93000A] dark:text-red-200 font-semibold';
                      } else if (!graded && chosen) {
                        style = 'bg-[#EFF6FF] dark:bg-blue-950/60 border-[#0560FD] text-[#0560FD] font-semibold';
                      }

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          disabled={graded}
                          onClick={() =>
                            void onSelectQuizAnswer(currentDocQuiz.id, safeQuizIdx, { selectedIndex: optIdx })
                          }
                          className={`text-left px-3.5 py-2.5 border rounded text-sm transition-colors ${style}`}
                        >
                          {String.fromCharCode(65 + optIdx)}. {opt}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-[#475569] dark:text-slate-300">
                      Your answer ({activeQuizQuestion.questionType || 'Short Answer'})
                    </label>
                    <textarea
                      rows={3}
                      disabled={currentDocQuiz.status === 'completed'}
                      value={activeQuizQuestion.textAnswer || ''}
                      onChange={(e) =>
                        void onSelectQuizAnswer(currentDocQuiz.id, safeQuizIdx, { textAnswer: e.target.value })
                      }
                      placeholder="Type your response based strictly on the document..."
                      className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm"
                    />
                  </div>
                )}

                {currentDocQuiz.status === 'completed' && (
                  <div className="p-3.5 rounded-md bg-[#F8FAFC] dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-700 flex flex-col gap-1.5 text-xs">
                    <span
                      className={`font-semibold ${
                        activeQuizQuestion.isCorrect
                          ? 'text-[#0F766E] dark:text-teal-300'
                          : 'text-[#BA1A1A] dark:text-red-300'
                      }`}
                    >
                      {activeQuizQuestion.isCorrect ? 'Correct' : 'Incorrect'} · Page {activeQuizQuestion.pageNumber}
                      {activeQuizQuestion.sectionTitle ? ` · ${activeQuizQuestion.sectionTitle}` : ''}
                    </span>
                    {activeQuizQuestion.correctAnswer && (
                      <span className="text-[#0A0A0A] dark:text-slate-200">
                        <strong>Model Answer:</strong> {activeQuizQuestion.correctAnswer}
                      </span>
                    )}
                    {activeQuizQuestion.explanation && (
                      <p className="text-[#475569] dark:text-slate-300">{activeQuizQuestion.explanation}</p>
                    )}
                  </div>
                )}

                {currentDocQuiz.status === 'completed' &&
                  ((currentDocQuiz.topicBreakdown && currentDocQuiz.topicBreakdown.length > 0) ||
                    (currentDocQuiz.weakTopics && currentDocQuiz.weakTopics.length > 0) ||
                    (currentDocQuiz.recommendedPages && currentDocQuiz.recommendedPages.length > 0)) && (
                    <div className="p-4 rounded-md bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-700 text-xs flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#0A0A0A] dark:text-slate-100">
                          Performance Breakdown &amp; Recommendations
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveSubTab('sources')}
                            className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded font-semibold"
                          >
                            Open Sources
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCardStatusFilter(incorrectCardCount > 0 ? 'incorrect' : 'All');
                              setCardCursor(0);
                              setIsCardFlipped(false);
                              setActiveSubTab('flashcards');
                            }}
                            className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded font-semibold text-[#0560FD]"
                          >
                            Review Flashcards
                          </button>
                        </div>
                      </div>

                      {currentDocQuiz.topicBreakdown && currentDocQuiz.topicBreakdown.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {currentDocQuiz.topicBreakdown.map((tb) => (
                            <div
                              key={tb.topic}
                              className="p-2.5 rounded bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 flex items-center justify-between gap-2"
                            >
                              <span className="font-semibold truncate">{tb.topic}</span>
                              <span
                                className={`font-mono font-semibold shrink-0 ${
                                  tb.status === 'strong'
                                    ? 'text-[#0F766E] dark:text-teal-300'
                                    : 'text-[#BA1A1A] dark:text-red-300'
                                }`}
                              >
                                {tb.correct}/{tb.total} ({tb.accuracy}%)
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#334155] dark:text-slate-300">
                        {currentDocQuiz.strongTopics && currentDocQuiz.strongTopics.length > 0 && (
                          <span>
                            <strong className="text-[#0F766E] dark:text-teal-300">Strong topics:</strong>{' '}
                            {currentDocQuiz.strongTopics.join(', ')}
                          </span>
                        )}
                        {currentDocQuiz.weakTopics && currentDocQuiz.weakTopics.length > 0 && (
                          <span>
                            <strong className="text-[#BA1A1A] dark:text-red-300">Weak topics:</strong>{' '}
                            {currentDocQuiz.weakTopics.join(', ')}
                          </span>
                        )}
                        {currentDocQuiz.recommendedPages && currentDocQuiz.recommendedPages.length > 0 && (
                          <span>
                            <strong>Review pages:</strong>{' '}
                            {currentDocQuiz.recommendedPages.map((p) => `p. ${p}`).join(', ')}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E2E8F0] dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safeQuizIdx === 0}
                      onClick={() => setQuizQuestionCursor((i) => Math.max(0, i - 1))}
                      className="px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] dark:border-slate-700 rounded disabled:opacity-40"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={safeQuizIdx >= currentDocQuiz.questions.length - 1}
                      onClick={() => setQuizQuestionCursor((i) => Math.min(currentDocQuiz.questions.length - 1, i + 1))}
                      className="px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] dark:border-slate-700 rounded disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>

                  {currentDocQuiz.status !== 'completed' ? (
                    <button
                      type="button"
                      disabled={submittingQuiz}
                      onClick={async () => {
                        setSubmittingQuiz(true);
                        try {
                          await onCompleteQuiz(currentDocQuiz.id);
                        } finally {
                          setSubmittingQuiz(false);
                        }
                      }}
                      className="px-4 py-1.5 bg-[#16A085] text-white text-xs font-semibold rounded hover:opacity-90 disabled:opacity-60"
                    >
                      {submittingQuiz ? 'Grading...' : 'Submit quiz for grading'}
                    </button>
                  ) : (
                    <span className="text-xs font-semibold text-[#0F766E] dark:text-teal-300">
                      Graded · {Math.round((currentDocQuiz.score / currentDocQuiz.totalQuestions) * 100)}%
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB 4: Document Sources (AI Summary + Page/Section Chunks + PDF Export) */}
        {activeSubTab === 'sources' && activeDoc && (
          <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-5 shadow-sm flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] dark:border-slate-800 pb-3">
              <h3 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">
                Document Summary &amp; Source Passages
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onSpeakText(activeDoc.summary || activeDocText.slice(0, 1400), `doc_${activeDoc.id}`)
                  }
                  className="px-3 py-1.5 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
                >
                  {speakingId === `doc_${activeDoc.id}` ? 'Stop TTS' : 'Listen'}
                </button>
                <button
                  type="button"
                  disabled={summarizing}
                  onClick={handleSummarize}
                  className="px-3 py-1.5 bg-[#0560FD] text-white rounded text-xs font-semibold hover:bg-[#0551E0] disabled:opacity-60"
                >
                  {summarizing ? 'Summarizing...' : 'Summarize (AI)'}
                </button>
                <button
                  type="button"
                  onClick={() => exportSummaryPdf(activeDoc)}
                  className="px-3 py-1.5 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
                >
                  Export Summary PDF
                </button>
              </div>
            </div>

            {activeDoc.summary && (
              <div className="p-4 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700 flex flex-col gap-1.5">
                <span className="text-xs font-mono font-semibold text-[#0560FD]">
                  AI Summary · {activeDoc.summaryProvider}
                </span>
                <p className="text-sm text-[#334155] dark:text-slate-200 leading-relaxed whitespace-pre-line">
                  {activeDoc.summary}
                </p>
              </div>
            )}

            <input
              type="search"
              value={sourceQuery}
              onChange={(e) => setSourceQuery(e.target.value)}
              placeholder="Filter source passages by keyword, section, or page number..."
              className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs"
            />

            <div className="flex flex-col gap-3 max-h-[420px] overflow-y-auto pr-1">
              {filteredSourceChunks.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-slate-400">No source passages match your search.</p>
              ) : (
                filteredSourceChunks.map((chunk) => (
                  <div
                    key={chunk.id}
                    className="p-3 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700 flex flex-col gap-1"
                  >
                    <span className="font-mono text-xs font-semibold text-[#0560FD] dark:text-blue-400">
                      Page {chunk.pageNumber} · {chunk.sectionTitle || `Chunk #${chunk.chunkIndex + 1}`}
                    </span>
                    <p className="text-xs text-[#334155] dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {chunk.text}
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {/* TAB 5: Document Learning Progress */}
        {activeSubTab === 'progress' && activeDoc && (
          <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-5 shadow-sm flex flex-col gap-5">
            <h3 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100 border-b border-[#E2E8F0] dark:border-slate-800 pb-3">
              Learning Progress · {activeDoc.title}
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="p-3 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700">
                <span className="text-[#64748B] dark:text-slate-400">Cards Known</span>
                <div className="text-xl font-bold font-mono text-[#0F766E] dark:text-teal-300">{correctCardCount}</div>
              </div>
              <div className="p-3 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700">
                <span className="text-[#64748B] dark:text-slate-400">Needs Revision</span>
                <div className="text-xl font-bold font-mono text-[#BA1A1A] dark:text-red-300">{incorrectCardCount}</div>
              </div>
              <div className="p-3 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700">
                <span className="text-[#64748B] dark:text-slate-400">Unreviewed</span>
                <div className="text-xl font-bold font-mono text-[#0A0A0A] dark:text-slate-100">{unreviewedCardCount}</div>
              </div>
              <div className="p-3 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700">
                <span className="text-[#64748B] dark:text-slate-400">Quizzes Graded</span>
                <div className="text-xl font-bold font-mono text-[#0560FD]">{activeDocAttempts.length}</div>
              </div>
              <div className="p-3 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700">
                <span className="text-[#64748B] dark:text-slate-400">Average Score</span>
                <div className="text-xl font-bold font-mono text-[#0A0A0A] dark:text-slate-100">{averageQuizScore}%</div>
              </div>
            </div>

            {(aggregatedStrongTopics.length > 0 ||
              aggregatedWeakTopics.length > 0 ||
              recommendedRevisionCards.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700 flex flex-col gap-1.5">
                  <span className="font-semibold text-[#0A0A0A] dark:text-slate-100">Topic Mastery Summary</span>
                  <span className="text-[#0F766E] dark:text-teal-300">
                    <strong>Strong topics:</strong>{' '}
                    {aggregatedStrongTopics.length > 0 ? aggregatedStrongTopics.join(', ') : 'Complete a quiz to track strengths'}
                  </span>
                  <span className="text-[#BA1A1A] dark:text-red-300">
                    <strong>Weak topics:</strong>{' '}
                    {aggregatedWeakTopics.length > 0 ? aggregatedWeakTopics.join(', ') : 'None detected yet'}
                  </span>
                  {aggregatedRecommendedPages.length > 0 && (
                    <span className="text-[#475569] dark:text-slate-300">
                      <strong>Recommended pages:</strong>{' '}
                      {aggregatedRecommendedPages.map((p) => `p. ${p}`).join(', ')}
                    </span>
                  )}
                </div>

                <div className="p-3.5 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0A0A0A] dark:text-slate-100">
                      Recommended Revision Flashcards ({recommendedRevisionCards.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCardStatusFilter('incorrect');
                        setActiveSubTab('flashcards');
                      }}
                      className="text-[#0560FD] font-semibold hover:underline"
                    >
                      Practice now
                    </button>
                  </div>
                  {recommendedRevisionCards.length === 0 ? (
                    <span className="text-[#64748B] dark:text-slate-400">
                      No missed flashcards or weak topics flagged right now.
                    </span>
                  ) : (
                    <ul className="flex flex-col gap-1">
                      {recommendedRevisionCards.slice(0, 4).map((c) => (
                        <li key={c.id} className="truncate text-[#334155] dark:text-slate-300">
                          · {c.front} (p. {c.pageNumber || 1})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <h4 className="text-xs font-semibold text-[#334155] dark:text-slate-300 uppercase tracking-wide">
                Quiz Attempt History
              </h4>
              {activeDocAttempts.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Complete a practice quiz under the "Practice Questions" tab to record accuracy, weak topics, and page recommendations here.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {activeDocAttempts.map((att) => (
                    <div
                      key={att.id}
                      className="p-3 rounded-md bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="font-semibold text-[#0A0A0A] dark:text-slate-100">
                          {att.title || `${activeDoc.title} Practice Quiz`}
                        </span>
                        <span className="text-[#64748B] dark:text-slate-400">
                          {new Date(att.submittedAt).toLocaleString()}
                          {att.weakTopics.length > 0 ? ` · Weak topics: ${att.weakTopics.join(', ')}` : ''}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-[#0560FD] tabular-nums">
                        {att.score}/{att.totalQuestions} ({att.percentage}%)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
