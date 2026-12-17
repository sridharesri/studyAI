import React from 'react';
import {
  Flashcard,
  FreeProviderId,
  NavTab,
  ProviderStatusResponse,
  StorageBackend,
  StudyDocument,
  StudyLog,
  StudyScheduleBlock,
  UserProfile,
} from '../types/study';
import { isCardDue } from '../lib/sm2';

interface DashboardViewProps {
  profile: UserProfile;
  documents: StudyDocument[];
  flashcards: Flashcard[];
  schedules: StudyScheduleBlock[];
  studyLogs: StudyLog[];
  activeProvider: FreeProviderId;
  providerStatus: ProviderStatusResponse | null;
  storageBackend: StorageBackend;
  onNavigate: (tab: NavTab) => void;
  onOpenUpload: () => void;
  onOpenRagDoc: (docId: string) => void;
  onGenerateQuizFromDoc: (doc: StudyDocument) => void;
  onToggleScheduleBlock: (blockId: string) => void;
  onSpeakSummary: (text: string) => void;
  isSpeaking: boolean;
  onLoadSampleData: () => void;
  loadingSample: boolean;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  documents,
  flashcards,
  schedules,
  studyLogs,
  activeProvider,
  providerStatus,
  storageBackend,
  onNavigate,
  onOpenUpload,
  onOpenRagDoc,
  onGenerateQuizFromDoc,
  onToggleScheduleBlock,
  onSpeakSummary,
  isSpeaking,
  onLoadSampleData,
  loadingSample,
  profile,
}) => {
  const now = new Date();
  const dueCards = flashcards.filter((c) => isCardDue(c.nextReviewAt, now));

  const recentLogs = studyLogs.slice(-7);
  const avgRetention =
    recentLogs.length > 0
      ? (recentLogs.reduce((acc, l) => acc + l.accuracy, 0) / recentLogs.length).toFixed(1)
      : '0.0';

  const currentProvider = providerStatus?.providers[activeProvider];
  const rpmLabel =
    currentProvider && currentProvider.rpmLimit > 0
      ? `${currentProvider.rpmUsed}/${currentProvider.rpmLimit}`
      : 'Local';

  // Build 7-day retention bars from actual studyLogs
  const dayLabels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const dailyBars = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getTime() - (6 - i) * 86400_000);
    const iso = d.toISOString().slice(0, 10);
    const dayLogs = studyLogs.filter((l) => l.loggedDate === iso);
    const avg = dayLogs.length > 0 ? dayLogs.reduce((a, b) => a + b.accuracy, 0) / dayLogs.length : 0;
    const weekday = dayLabels[(d.getDay() + 6) % 7];
    return { iso, weekday, accuracy: Math.round(avg), hasData: dayLogs.length > 0 };
  });

  if (documents.length === 0 && flashcards.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-8 shadow-sm flex flex-col items-start gap-4">
          <h2 className="text-xl font-bold text-[#0A0A0A] dark:text-slate-100">
            Welcome to your free-only study workspace
          </h2>
          <p className="text-sm text-[#475569] dark:text-slate-300 max-w-2xl leading-relaxed">
            Upload PDF or DOCX lecture notes to generate cited RAG answers, AI summaries, SM-2 flashcards, and practice quizzes—or load the sample Biology &amp; Organic Chemistry materials to explore right away.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0560FD] text-white text-sm font-semibold rounded-md hover:bg-[#0551E0] transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">upload_file</span>
              <span>Upload PDF</span>
            </button>
            <button
              type="button"
              disabled={loadingSample}
              onClick={onLoadSampleData}
              className="px-4 py-2.5 bg-white dark:bg-slate-800 text-[#0A0A0A] dark:text-slate-100 border border-[#CBD5E1] dark:border-slate-700 text-sm font-semibold rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-60"
            >
              {loadingSample ? 'Loading sample materials...' : 'Load sample Biology & Chemistry materials'}
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {/* Data Visibility KPI Strip */}
      <section aria-label="Key study metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-4 shadow-sm flex flex-col gap-2">
          <span className="text-xs text-[#475569] dark:text-slate-400 font-semibold">Cards due</span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#0A0A0A] dark:text-slate-100">
              {dueCards.length}
            </span>
            <span className="text-xs font-semibold text-[#B45309] dark:text-amber-400">
              {dueCards.length > 0 ? 'Ready to review' : 'All caught up'}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-4 shadow-sm flex flex-col gap-2">
          <span className="text-xs text-[#475569] dark:text-slate-400 font-semibold">Weekly retention</span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#0A0A0A] dark:text-slate-100">
              {avgRetention}%
            </span>
            <span className="text-xs font-semibold text-[#0F766E] dark:text-teal-400">
              {recentLogs.length} sessions
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-4 shadow-sm flex flex-col gap-2">
          <span className="text-xs text-[#475569] dark:text-slate-400 font-semibold">Study streak</span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#0A0A0A] dark:text-slate-100">
              {profile.streakDays}d
            </span>
            <span className="text-xs font-semibold text-[#6D28D9] dark:text-violet-400 font-mono tabular-nums">
              {profile.xp.toLocaleString()} XP
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-4 shadow-sm flex flex-col gap-2">
          <span className="text-xs text-[#475569] dark:text-slate-400 font-semibold">Free-tier quota</span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#0A0A0A] dark:text-slate-100">
              {rpmLabel}
            </span>
            <span className="text-xs font-semibold text-[#0560FD] dark:text-blue-400">
              {activeProvider.toUpperCase()} Free
            </span>
          </div>
        </div>
      </section>

      {/* 12-Column Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Primary 8-Column Action Stream */}
        <div className="lg:col-span-8 flex flex-col gap-8">
          {/* Hero Spaced Repetition Queue */}
          <section
            aria-labelledby="srs-heading"
            className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 shadow-sm flex flex-col gap-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-3">
                  <h2 id="srs-heading" className="text-lg font-semibold text-[#0A0A0A] dark:text-slate-100">
                    Spaced repetition queue
                  </h2>
                  <span className="text-xs font-semibold text-[#B45309] dark:text-amber-400 tabular-nums">
                    {dueCards.length} due today
                  </span>
                </div>
                <p className="text-sm text-[#475569] dark:text-slate-300 max-w-prose">
                  {dueCards.length > 0
                    ? `You have ${dueCards.length} flashcards ready for SM-2 active recall.`
                    : 'All scheduled SM-2 flashcards are reviewed. Upload more notes or add custom cards anytime.'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onSpeakSummary(
                      `You have ${dueCards.length} flashcards due today, with ${avgRetention} percent average retention and ${profile.xp} experience points.`,
                    )
                  }
                  aria-label="Read today's summary aloud using browser SpeechSynthesis"
                  className={`inline-flex items-center justify-center w-9 h-9 rounded-md border transition-colors ${
                    isSpeaking
                      ? 'bg-[#EFF6FF] dark:bg-blue-950 border-[#0560FD] text-[#0560FD]'
                      : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#475569] dark:text-slate-300 border-[#E2E8F0] dark:border-slate-700 hover:text-[#0560FD]'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {isSpeaking ? 'stop' : 'volume_up'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('flashcards')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#0560FD] text-white rounded-md font-semibold text-sm hover:bg-[#0551E0] transition-colors whitespace-nowrap"
                >
                  <span>{dueCards.length > 0 ? `Review ${dueCards.length} due cards` : 'Open Flashcards'}</span>
                </button>
              </div>
            </div>

          </section>

          {/* Recent Extracted Documents */}
          <section aria-labelledby="docs-heading" className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 id="docs-heading" className="text-lg font-semibold text-[#0A0A0A] dark:text-slate-100">
                Recent extracted documents
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('documents')}
                className="text-xs font-semibold text-[#0560FD] dark:text-blue-400 hover:underline"
              >
                View all {documents.length} files
              </button>
            </div>

            {documents.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 flex items-center justify-between gap-4">
                <p className="text-sm text-[#475569] dark:text-slate-300">
                  No documents uploaded yet. Upload a PDF, DOCX, or TXT file to extract pages locally.
                </p>
                <button
                  type="button"
                  onClick={onOpenUpload}
                  className="px-3 py-2 bg-[#0560FD] text-white text-xs font-semibold rounded-md hover:bg-[#0551E0] whitespace-nowrap"
                >
                  Upload file
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                {documents.slice(0, 4).map((doc) => {
                  return (
                    <article
                      key={doc.id}
                      className="h-full bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-sm flex flex-col justify-between gap-4"
                    >
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs text-[#64748B] dark:text-slate-400 font-mono">
                          <span className="font-semibold text-[#0560FD] dark:text-blue-400">
                            {doc.fileType}
                          </span>
                          <span className="tabular-nums">{doc.pageCount} pages</span>
                        </div>
                        <h3 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">{doc.title}</h3>
                        <p className="text-sm text-[#475569] dark:text-slate-300 line-clamp-3">
                          {doc.summary || `${doc.wordCount.toLocaleString()} words extracted into ${doc.chunkCount} searchable chunks.`}
                        </p>
                      </div>
                      <footer className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E2E8F0] dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => onOpenRagDoc(doc.id)}
                          className="px-3 py-1.5 bg-[#0560FD] text-white rounded-md font-semibold text-xs hover:bg-[#0551E0] transition-colors"
                        >
                          Ask RAG chat
                        </button>
                        <button
                          type="button"
                          onClick={() => onGenerateQuizFromDoc(doc)}
                          className="px-3 py-1.5 bg-[#F8FAFC] dark:bg-slate-800 text-[#334155] dark:text-slate-200 border border-[#E2E8F0] dark:border-slate-700 rounded-md font-semibold text-xs hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                        >
                          Generate quiz
                        </button>
                      </footer>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right 4-Column Adaptive Schedule & Analytics Rail */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          <section
            aria-labelledby="schedule-heading"
            className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-sm flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="schedule-heading" className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">
                Adaptive schedule
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('schedule')}
                className="text-xs font-mono text-[#0560FD] hover:underline tabular-nums"
              >
                {schedules.length} blocks
              </button>
            </div>

            {schedules.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Open Study schedule to auto-generate adaptive study blocks from your due cards.
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {schedules.slice(0, 4).map((block) => (
                  <li key={block.id}>
                    <button
                      type="button"
                      onClick={() => onToggleScheduleBlock(block.id)}
                      className={`w-full text-left border rounded-lg p-3 flex items-start justify-between gap-3 transition-colors ${
                        block.completed
                          ? 'bg-[#F8FAFC] dark:bg-slate-800/40 border-[#E2E8F0] dark:border-slate-800 opacity-80'
                          : 'bg-[#EFF6FF] dark:bg-blue-950/40 border-[#0560FD]/40'
                      }`}
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="font-mono text-xs font-semibold text-[#0560FD] dark:text-blue-400 tabular-nums">
                          {block.timeSlot} · {block.durationMinutes}m
                        </span>
                        <span className={`text-sm font-semibold text-[#0A0A0A] dark:text-slate-100 truncate ${block.completed ? 'line-through' : ''}`}>
                          {block.title}
                        </span>
                      </div>
                      <span className="material-symbols-outlined text-[18px] text-[#16A085] shrink-0" aria-hidden="true">
                        {block.completed ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 7-Day Weekly Retention Bars */}
          <article className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-sm flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">Weekly retention</h2>
                <p className="text-xs text-[#475569] dark:text-slate-400">7-day recall accuracy</p>
              </div>
              <span className="font-mono text-sm font-semibold text-[#0F766E] dark:text-teal-400 tabular-nums">
                {avgRetention}%
              </span>
            </div>

            <div
              className="grid grid-cols-7 gap-2 items-end h-24 pt-2"
              role="img"
              aria-label={`Weekly retention chart averaging ${avgRetention} percent`}
            >
              {dailyBars.map((bar) => (
                <div key={bar.iso} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <div
                    className={`w-full rounded-sm transition-all ${
                      bar.hasData ? 'bg-[#0560FD]' : 'bg-[#E2E8F0] dark:bg-slate-800'
                    }`}
                    style={{ height: `${Math.max(16, bar.accuracy)}%` }}
                    title={`${bar.iso}: ${bar.accuracy}%`}
                  />
                  <span className="text-xs text-[#64748B] dark:text-slate-400">{bar.weekday}</span>
                </div>
              ))}
            </div>
          </article>

          {/* Service & Free-Tier Status */}
          <section
            aria-labelledby="transparency-heading"
            className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-sm flex flex-col gap-3"
          >
            <h2 id="transparency-heading" className="text-sm font-semibold text-[#0A0A0A] dark:text-slate-100">
              Service &amp; free-tier status
            </h2>
            <ul className="flex flex-col gap-2 text-xs">
              <li className="flex items-center justify-between gap-2">
                <span className="text-[#475569] dark:text-slate-400">PDF/DOCX, TTS &amp; Export</span>
                <span className="font-semibold text-[#0F766E] dark:text-teal-400">Local · Ready</span>
              </li>
              <li className="flex items-center justify-between gap-2">
                <span className="text-[#475569] dark:text-slate-400">AI Summaries &amp; RAG</span>
                <span className="font-semibold text-[#0560FD] dark:text-blue-400">
                  {currentProvider?.configured ? `${activeProvider.toUpperCase()} Free` : 'Key needed / Ollama'}
                </span>
              </li>
              <li className="flex items-center justify-between gap-2">
                <span className="text-[#475569] dark:text-slate-400">Storage &amp; Auth</span>
                <span className="font-semibold text-[#334155] dark:text-slate-200">
                  {storageBackend === 'firestore' ? 'Firestore / JSON' : 'Local JSON'}
                </span>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
