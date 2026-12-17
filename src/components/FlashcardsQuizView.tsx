import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DifficultyLevel, Flashcard, QuizRecord, StudyDocument } from '../types/study';
import { computeNextReviewPreviews, isCardDue, Sm2Rating } from '../lib/sm2';
import { exportFlashcardsPdf } from '../lib/pdfExport';

interface FlashcardsQuizViewProps {
  documents: StudyDocument[];
  flashcards: Flashcard[];
  quizzes: QuizRecord[];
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
  onSelectQuizAnswer: (
    quizId: string,
    questionIndex: number,
    patch: { selectedIndex?: number; textAnswer?: string },
  ) => Promise<void>;
  onCompleteQuiz: (quizId: string) => Promise<void>;
  onGenerateNewQuiz: (doc: StudyDocument) => Promise<void>;
  onSpeakText: (text: string, id: string) => void;
  speakingId: string | null;
  generatingQuiz: boolean;
}

export const FlashcardsQuizView: React.FC<FlashcardsQuizViewProps> = ({
  documents,
  flashcards,
  quizzes,
  onRateFlashcard,
  onEditFlashcard,
  onDeleteFlashcard,
  onAddManualFlashcard,
  onSelectQuizAnswer,
  onCompleteQuiz,
  onGenerateNewQuiz,
  onSpeakText,
  speakingId,
  generatingQuiz,
}) => {
  const [difficultyFilter, setDifficultyFilter] = useState<'All' | DifficultyLevel>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'unreviewed' | 'correct' | 'incorrect'>('All');
  const [cardSearch, setCardSearch] = useState('');
  const [shuffledIds, setShuffledIds] = useState<string[]>([]);
  const [cardIdx, setCardIdx] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFront, setEditFront] = useState('');
  const [editBack, setEditBack] = useState('');
  const [editDifficulty, setEditDifficulty] = useState<DifficultyLevel>('Medium');

  const [showNewCardForm, setShowNewCardForm] = useState(false);
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [newDifficulty, setNewDifficulty] = useState<DifficultyLevel>('Medium');

  const [quizDocId, setQuizDocId] = useState(documents[0]?.id || '');
  const [activeQuizId, setActiveQuizId] = useState<string>(quizzes[0]?.id || '');
  const [questionIdx, setQuestionIdx] = useState(0);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const prevTopQuizIdRef = useRef<string | undefined>(quizzes[0]?.id);

  useEffect(() => {
    if (documents.length > 0 && !documents.some((d) => d.id === quizDocId)) {
      setQuizDocId(documents[0].id);
    }
  }, [documents, quizDocId]);

  useEffect(() => {
    const topQuizId = quizzes[0]?.id;
    if (topQuizId && topQuizId !== prevTopQuizIdRef.current) {
      setActiveQuizId(topQuizId);
      setQuestionIdx(0);
    } else if (quizzes.length > 0 && !quizzes.some((q) => q.id === activeQuizId)) {
      setActiveQuizId(quizzes[0].id);
      setQuestionIdx(0);
    }
    prevTopQuizIdRef.current = topQuizId;
  }, [quizzes, activeQuizId]);

  const filteredCards = useMemo(() => {
    const q = cardSearch.trim().toLowerCase();
    const list = flashcards.filter((c) => {
      if (difficultyFilter !== 'All' && (c.difficulty || 'Medium') !== difficultyFilter) return false;
      if (statusFilter !== 'All') {
        const raw = String(c.reviewStatus || 'unreviewed');
        const norm = raw === 'known' ? 'correct' : raw === 'needs_revision' ? 'incorrect' : raw;
        if (norm !== statusFilter) return false;
      }
      if (q && !c.front.toLowerCase().includes(q) && !c.back.toLowerCase().includes(q)) return false;
      return true;
    });
    if (shuffledIds.length === 0) return list;
    const rank = new Map(shuffledIds.map((id, i) => [id, i]));
    return [...list].sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999));
  }, [flashcards, difficultyFilter, statusFilter, cardSearch, shuffledIds]);

  const dueCards = filteredCards.filter((c) => isCardDue(c.nextReviewAt));
  const cardPool = dueCards.length > 0 ? dueCards : filteredCards;
  const safeCardIdx = cardPool.length > 0 ? Math.min(cardIdx, cardPool.length - 1) : 0;
  const currentCard = cardPool[safeCardIdx] || null;
  const previews = currentCard ? computeNextReviewPreviews(currentCard) : null;

  const activeQuiz = quizzes.find((q) => q.id === activeQuizId) || quizzes[0] || null;
  const safeQuestionIdx = activeQuiz ? Math.min(questionIdx, Math.max(0, activeQuiz.questions.length - 1)) : 0;
  const activeQuestion = activeQuiz?.questions[safeQuestionIdx] || null;
  const answeredCount = activeQuiz
    ? activeQuiz.questions.filter(
        (q) => typeof q.selectedIndex === 'number' || (typeof q.textAnswer === 'string' && q.textAnswer.trim().length > 0),
      ).length
    : 0;

  const handleShuffle = () => {
    const ids = flashcards.map((c) => c.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setShuffledIds(ids);
    setShowAnswer(false);
  };

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFront.trim() || !newBack.trim()) return;
    await onAddManualFlashcard('general', newFront.trim(), newBack.trim(), { difficulty: newDifficulty });
    setNewFront('');
    setNewBack('');
    setShowNewCardForm(false);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">

          <select
            aria-label="Filter flashcards by difficulty"
            value={difficultyFilter}
            onChange={(e) => {
              setDifficultyFilter(e.target.value as 'All' | DifficultyLevel);
              setCardIdx(0);
            }}
            className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-xs font-semibold"
          >
            <option value="All">All difficulties</option>
            <option value="Easy">Easy</option>
            <option value="Medium">Medium</option>
            <option value="Hard">Hard</option>
          </select>

          <select
            aria-label="Filter flashcards by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'All' | 'unreviewed' | 'correct' | 'incorrect');
              setCardIdx(0);
            }}
            className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-xs font-semibold"
          >
            <option value="All">All statuses</option>
            <option value="unreviewed">Unreviewed</option>
            <option value="correct">Known</option>
            <option value="incorrect">Needs revision</option>
          </select>

          <input
            type="search"
            value={cardSearch}
            onChange={(e) => {
              setCardSearch(e.target.value);
              setCardIdx(0);
            }}
            placeholder="Search cards..."
            className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-xs"
          />

          <button
            type="button"
            disabled={flashcards.length < 2}
            onClick={handleShuffle}
            className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
          >
            Shuffle
          </button>

          <button
            type="button"
            onClick={() => setShowNewCardForm((v) => !v)}
            className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-xs font-semibold text-[#0560FD] hover:bg-slate-50"
          >
            {showNewCardForm ? 'Close card form' : '+ Add flashcard'}
          </button>

          <button
            type="button"
            disabled={filteredCards.length === 0}
            onClick={() => exportFlashcardsPdf(filteredCards)}
            className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-xs font-semibold text-[#334155] dark:text-slate-200 hover:bg-slate-50 disabled:opacity-50"
          >
            Export deck PDF
          </button>
        </div>

        <div className="flex items-center gap-2">
          {documents.length > 0 && (
            <>
              <select
                aria-label="Select document to generate quiz"
                value={documents.some((d) => d.id === quizDocId) ? quizDocId : documents[0].id}
                onChange={(e) => setQuizDocId(e.target.value)}
                className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-md text-xs max-w-[200px]"
              >
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={generatingQuiz}
                onClick={() => {
                  const target = documents.find((d) => d.id === quizDocId) || documents[0];
                  if (target) void onGenerateNewQuiz(target);
                }}
                className="px-3 py-1.5 bg-[#0560FD] text-white rounded-md text-xs font-semibold hover:bg-[#0551E0] disabled:opacity-60 whitespace-nowrap"
              >
                {generatingQuiz ? 'Generating...' : 'Generate new quiz'}
              </button>
            </>
          )}
        </div>
      </div>

      {showNewCardForm && (
        <form
          onSubmit={handleCreateCard}
          className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-5 grid grid-cols-1 md:grid-cols-3 gap-3 items-end"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="manual-card-diff" className="text-xs font-semibold">Difficulty</label>
            <select
              id="manual-card-diff"
              value={newDifficulty}
              onChange={(e) => setNewDifficulty(e.target.value as DifficultyLevel)}
              className="px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm"
            >
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="manual-card-front" className="text-xs font-semibold">Question (Front)</label>
            <input
              id="manual-card-front"
              type="text"
              required
              value={newFront}
              onChange={(e) => setNewFront(e.target.value)}
              placeholder="Prompt..."
              className="px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm"
            />
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1 flex flex-col gap-1">
              <label htmlFor="manual-card-back" className="text-xs font-semibold">Answer (Back)</label>
              <input
                id="manual-card-back"
                type="text"
                required
                value={newBack}
                onChange={(e) => setNewBack(e.target.value)}
                placeholder="Answer..."
                className="px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-[#0560FD] text-white text-sm font-semibold rounded hover:bg-[#0551E0]"
            >
              Save
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7-Column Active Flashcard Review */}
        <section
          aria-labelledby="flashcard-heading"
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-6 shadow-sm flex flex-col gap-5"
        >
          {!currentCard ? (
            <div className="py-10 text-center flex flex-col items-center gap-3">
              <p className="text-sm text-[#475569] dark:text-slate-300">
                No flashcards match this filter yet. Add a card manually or generate flashcards from your uploaded documents.
              </p>
            </div>
          ) : editingId === currentCard.id ? (
            <div className="flex flex-col gap-3">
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
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] rounded"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onEditFlashcard(currentCard.id, {
                      front: editFront,
                      back: editBack,
                      difficulty: editDifficulty,
                    });
                    setEditingId(null);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold bg-[#0560FD] text-white rounded"
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className="text-[#0560FD] dark:text-blue-400 font-semibold">
                    {dueCards.length} due · {filteredCards.length} total
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">
                    {currentCard.difficulty || 'Medium'}
                  </span>
                  {currentCard.pageNumber && (
                    <span className="text-[#64748B] dark:text-slate-400">p. {currentCard.pageNumber}</span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowAnswer((prev) => !prev)}
                    className="px-2.5 py-1 text-xs font-semibold text-[#0560FD] bg-[#EFF6FF] dark:bg-blue-950/60 rounded"
                  >
                    {showAnswer ? 'Hide answer' : 'Flip / Reveal'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(currentCard.id);
                      setEditFront(currentCard.front);
                      setEditBack(currentCard.back);
                      setEditDifficulty(currentCard.difficulty || 'Medium');
                    }}
                    className="px-2.5 py-1 text-xs font-semibold border border-[#CBD5E1] dark:border-slate-700 rounded"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteFlashcard(currentCard.id)}
                    className="px-2.5 py-1 text-xs font-semibold border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 rounded"
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onSpeakText(`${currentCard.front}. Answer: ${currentCard.back}`, `fc_${currentCard.id}`)
                    }
                    aria-label="Read flashcard aloud with SpeechSynthesis"
                    className={`inline-flex items-center justify-center w-8 h-8 rounded border ${
                      speakingId === `fc_${currentCard.id}`
                        ? 'bg-[#EFF6FF] border-[#0560FD] text-[#0560FD]'
                        : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#475569] dark:text-slate-300 border-[#CBD5E1] dark:border-slate-700'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      {speakingId === `fc_${currentCard.id}` ? 'stop' : 'volume_up'}
                    </span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowAnswer((prev) => !prev)}
                className="w-full text-left bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700 hover:border-[#0560FD] rounded-md p-6 flex flex-col gap-4 transition-colors"
              >
                <span className="text-xs font-semibold text-[#64748B] dark:text-slate-400">
                  Question (Click card to flip)
                </span>
                <h2 id="flashcard-heading" className="text-lg font-semibold text-[#0A0A0A] dark:text-slate-100 text-balance">
                  {currentCard.front}
                </h2>
                {showAnswer && (
                  <div className="pt-4 border-t border-[#E2E8F0] dark:border-slate-700 flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-[#0560FD] dark:text-blue-400">Answer</span>
                    <p className="text-base text-[#0A0A0A] dark:text-slate-200 leading-relaxed">
                      {currentCard.back}
                    </p>
                  </div>
                )}
              </button>

              {previews && (
                <div className="flex flex-col gap-2">
                  <span className="text-xs text-[#475569] dark:text-slate-400">
                    Rate recall to schedule next SM-2 interval (Ease {currentCard.easeFactor}):
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAnswer(false);
                        void onRateFlashcard(currentCard.id, 'again');
                      }}
                      className="px-3 py-2 bg-[#FFDAD6] text-[#93000A] rounded font-semibold text-xs hover:opacity-90"
                    >
                      Again · {previews.again}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAnswer(false);
                        void onRateFlashcard(currentCard.id, 'hard');
                      }}
                      className="px-3 py-2 bg-[#FEF3C7] text-[#B45309] rounded font-semibold text-xs hover:opacity-90"
                    >
                      Hard · {previews.hard}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAnswer(false);
                        void onRateFlashcard(currentCard.id, 'good');
                      }}
                      className="px-3 py-2 bg-[#EFF6FF] text-[#0560FD] rounded font-semibold text-xs hover:opacity-90"
                    >
                      Good · {previews.good}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAnswer(false);
                        void onRateFlashcard(currentCard.id, 'easy');
                      }}
                      className="px-3 py-2 bg-[#CCFBF1] text-[#0F766E] rounded font-semibold text-xs hover:opacity-90"
                    >
                      Easy · {previews.easy}
                    </button>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                    <button
                      type="button"
                      disabled={safeCardIdx === 0}
                      onClick={() => {
                        setShowAnswer(false);
                        setCardIdx((i) => Math.max(0, i - 1));
                      }}
                      className="px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] dark:border-slate-700 rounded disabled:opacity-40"
                    >
                      Prev card
                    </button>
                    <span className="font-mono text-xs text-[#64748B] dark:text-slate-400">
                      Card {safeCardIdx + 1} / {cardPool.length}
                    </span>
                    <button
                      type="button"
                      disabled={safeCardIdx >= cardPool.length - 1}
                      onClick={() => {
                        setShowAnswer(false);
                        setCardIdx((i) => Math.min(cardPool.length - 1, i + 1));
                      }}
                      className="px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] dark:border-slate-700 rounded disabled:opacity-40"
                    >
                      Next card
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* Right 5-Column Blind Practice Quiz Evaluation */}
        <section
          aria-labelledby="quiz-heading"
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-6 shadow-sm flex flex-col gap-4"
        >
          {!activeQuiz || !activeQuestion ? (
            <div className="py-8 text-center text-sm text-[#475569] dark:text-slate-300">
              No practice quiz yet. Select a document above and click "Generate new quiz" to create grounded questions.
            </div>
          ) : (
            <>
              {quizzes.length > 1 && (
                <select
                  aria-label="Choose quiz"
                  value={activeQuiz.id}
                  onChange={(e) => {
                    setActiveQuizId(e.target.value);
                    setQuestionIdx(0);
                  }}
                  className="px-2.5 py-1.5 bg-[#F8FAFC] dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold"
                >
                  {quizzes.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.title} ({q.status === 'completed' ? `${q.score}/${q.totalQuestions}` : 'In progress'})
                    </option>
                  ))}
                </select>
              )}

              <div className="flex items-center justify-between gap-2">
                <h2 id="quiz-heading" className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">
                  Practice quiz · Q{safeQuestionIdx + 1} of {activeQuiz.questions.length}
                </h2>
                <span className="font-mono text-xs font-semibold text-[#0560FD] tabular-nums">
                  {activeQuiz.status === 'completed'
                    ? `Score: ${activeQuiz.score}/${activeQuiz.questions.length}`
                    : `${answeredCount}/${activeQuiz.questions.length} answered`}
                </span>
              </div>

              <p className="text-sm text-[#0A0A0A] dark:text-slate-100 leading-relaxed">
                {activeQuestion.prompt}
              </p>

              {Array.isArray(activeQuestion.options) && activeQuestion.options.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {activeQuestion.options.map((option, optIdx) => {
                    const chosen = activeQuestion.selectedIndex === optIdx;
                    const graded = activeQuiz.status === 'completed';
                    const isRight = graded && optIdx === activeQuestion.correctIndex;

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
                          void onSelectQuizAnswer(activeQuiz.id, safeQuestionIdx, { selectedIndex: optIdx })
                        }
                        className={`text-left px-3 py-2.5 border rounded text-sm transition-colors ${style}`}
                      >
                        {String.fromCharCode(65 + optIdx)}. {option}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <textarea
                  rows={3}
                  disabled={activeQuiz.status === 'completed'}
                  value={activeQuestion.textAnswer || ''}
                  onChange={(e) =>
                    void onSelectQuizAnswer(activeQuiz.id, safeQuestionIdx, { textAnswer: e.target.value })
                  }
                  placeholder="Type your answer..."
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm"
                />
              )}

              {activeQuiz.status === 'completed' && (
                <div className="bg-[#F8FAFC] dark:bg-slate-800/70 rounded p-3 flex flex-col gap-1">
                  {(() => {
                    const isRight =
                      typeof activeQuestion.isCorrect === 'boolean'
                        ? activeQuestion.isCorrect
                        : typeof activeQuestion.correctIndex === 'number' &&
                          activeQuestion.selectedIndex === activeQuestion.correctIndex;
                    return (
                      <span
                        className={`text-xs font-semibold ${
                          isRight ? 'text-[#0F766E] dark:text-teal-300' : 'text-[#BA1A1A] dark:text-red-300'
                        }`}
                      >
                        {isRight ? 'Correct' : 'Incorrect'} · Page {activeQuestion.pageNumber}
                      </span>
                    );
                  })()}
                  {activeQuestion.correctAnswer && (
                    <p className="text-xs text-[#0A0A0A] dark:text-slate-200">
                      Model Answer: {activeQuestion.correctAnswer}
                    </p>
                  )}
                  <p className="text-xs text-[#475569] dark:text-slate-300">{activeQuestion.explanation}</p>
                </div>
              )}

              {activeQuiz.status === 'completed' &&
                ((activeQuiz.strongTopics && activeQuiz.strongTopics.length > 0) ||
                  (activeQuiz.weakTopics && activeQuiz.weakTopics.length > 0)) && (
                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-700 text-xs flex flex-col gap-1">
                    {activeQuiz.strongTopics && activeQuiz.strongTopics.length > 0 && (
                      <span className="text-[#0F766E] dark:text-teal-300">
                        <strong>Strong:</strong> {activeQuiz.strongTopics.join(', ')}
                      </span>
                    )}
                    {activeQuiz.weakTopics && activeQuiz.weakTopics.length > 0 && (
                      <span className="text-[#BA1A1A] dark:text-red-300">
                        <strong>Needs revision:</strong> {activeQuiz.weakTopics.join(', ')}
                      </span>
                    )}
                    {activeQuiz.recommendedPages && activeQuiz.recommendedPages.length > 0 && (
                      <span className="text-[#475569] dark:text-slate-300">
                        <strong>Review pages:</strong> {activeQuiz.recommendedPages.map((p) => `p. ${p}`).join(', ')}
                      </span>
                    )}
                  </div>
                )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeQuestionIdx === 0}
                    onClick={() => setQuestionIdx((i) => Math.max(0, i - 1))}
                    className="px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] dark:border-slate-700 rounded disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={safeQuestionIdx >= activeQuiz.questions.length - 1}
                    onClick={() => setQuestionIdx((i) => Math.min(activeQuiz.questions.length - 1, i + 1))}
                    className="px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] dark:border-slate-700 rounded disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>

                {activeQuiz.status !== 'completed' && answeredCount > 0 ? (
                  <button
                    type="button"
                    disabled={submittingQuiz}
                    onClick={async () => {
                      setSubmittingQuiz(true);
                      try {
                        await onCompleteQuiz(activeQuiz.id);
                      } finally {
                        setSubmittingQuiz(false);
                      }
                    }}
                    className="px-3 py-1.5 bg-[#16A085] text-white text-xs font-semibold rounded hover:opacity-90 disabled:opacity-60"
                  >
                    {submittingQuiz ? 'Grading...' : 'Finish & grade quiz'}
                  </button>
                ) : activeQuiz.status === 'completed' ? (
                  <span className="text-xs font-semibold text-[#0F766E] dark:text-teal-300">
                    Completed · {Math.round((activeQuiz.score / activeQuiz.totalQuestions) * 100)}%
                  </span>
                ) : null}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
