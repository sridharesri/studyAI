import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, signOut } from 'firebase/auth';
import { auth, testConnection } from './lib/firebase';
import {
  DifficultyLevel,
  DocumentChunk,
  DocumentProcessingSteps,
  Flashcard,
  FlashcardReviewRecord,
  FreeProviderId,
  NavTab,
  ProviderStatusResponse,
  QuizAttemptRecord,
  QuizQuestion,
  QuizRecord,
  RagConversation,
  RagMessage,
  StorageBackend,
  StudyDocument,
  StudyLog,
  StudyReminder,
  StudyScheduleBlock,
  TopicPerformance,
  UserProfile,
  WorkspaceState,
} from './types/study';
import {
  firestoreAddFlashcardReview,
  firestoreAddQuizAttempt,
  firestoreAddRagMessage,
  firestoreAddStudyLogAndXp,
  firestoreClearRagMessages,
  firestoreCompleteQuiz,
  firestoreCreateDocumentWithChunks,
  firestoreCreateFlashcards,
  firestoreCreateQuiz,
  firestoreDeleteDocument,
  firestoreDeleteFlashcard,
  firestoreDeleteReminder,
  firestoreEditFlashcard,
  firestoreSaveRagConversation,
  firestoreSaveReminder,
  firestoreSaveScheduleBlock,
  firestoreUpdateDocumentProcessing,
  firestoreUpdateDocumentSummary,
  firestoreUpdateFlashcardSm2,
  firestoreUpdatePreferredProvider,
  loadFirestoreUserProfile,
  loadFirestoreWorkspace,
  makeSafeId,
  syncLocalWorkspaceToServer,
} from './services/storageService';
import { calculateSm2NextReview, isCardDue, Sm2Rating } from './lib/sm2';
import { generateAdaptiveSchedule } from './lib/scheduler';
import { buildSampleStudyDataset } from './lib/sampleData';
import { exportFlashcardsPdf, exportSummaryPdf } from './lib/pdfExport';
import { useSpeechSynthesis } from './hooks/useSpeechSynthesis';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthView } from './components/AuthView';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { DocumentsRagView } from './components/DocumentsRagView';
import { FlashcardsQuizView } from './components/FlashcardsQuizView';
import { ScheduleView } from './components/ScheduleView';
import { AnalyticsView } from './components/AnalyticsView';
import { ProviderAdminView } from './components/ProviderAdminView';
import { RemindersDrawer } from './components/RemindersDrawer';
import { UploadPdfModal } from './components/UploadPdfModal';

const EMPTY_WORKSPACE: WorkspaceState = {
  subjects: [],
  documents: [],
  chunks: [],
  flashcards: [],
  flashcardReviews: [],
  quizzes: [],
  quizAttempts: [],
  ragConversations: [],
  ragMessages: [],
  schedules: [],
  reminders: [],
  studyLogs: [],
};

const TAB_TITLES: Record<NavTab, { title: string; subtitle: string }> = {
  dashboard: { title: "Today's study plan", subtitle: 'Free-tier AI workspace · Local extraction & spaced repetition' },
  documents: { title: 'Documents & RAG learning', subtitle: 'Post-submission flashcards, cited RAG Q&A, practice quizzes & progress' },
  flashcards: { title: 'Flashcards & practice quiz', subtitle: 'Spaced repetition (SM-2) + Browser SpeechSynthesis TTS' },
  schedule: { title: 'Adaptive study schedule', subtitle: 'Prioritized daily blocks built from due cards & documents' },
  analytics: { title: 'Study analytics & XP', subtitle: 'Chart.js retention tracking, streaks, and milestones' },
  admin: { title: 'Free-tier AI & Admin', subtitle: 'Provider quota guardrails, JSON backup, and transparency matrix' },
};

function StudyAppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [localToken, setLocalToken] = useState<string | null>(null);
  const [storageBackend, setStorageBackend] = useState<StorageBackend>('firestore');
  const [workspace, setWorkspace] = useState<WorkspaceState>(EMPTY_WORKSPACE);
  const workspaceRef = useRef<WorkspaceState>(EMPTY_WORKSPACE);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);

  const [providerStatus, setProviderStatus] = useState<ProviderStatusResponse | null>(null);
  const [activeProvider, setActiveProvider] = useState<FreeProviderId>('groq');
  const userSelectedProviderRef = useRef(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [dueReminderNotice, setDueReminderNotice] = useState<string | null>(null);
  const firedRemindersRef = useRef<Set<string>>(new Set());
  const quizTextSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const tts = useSpeechSynthesis();

  const updateWorkspaceState = useCallback((next: WorkspaceState) => {
    workspaceRef.current = next;
    setWorkspace(next);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    if (!profile) return;
    const checkReminders = () => {
      const now = new Date();
      const today = now.toISOString().slice(0, 10);
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      for (const rem of workspaceRef.current.reminders) {
        if (!rem.enabled) continue;
        const key = `${rem.id}_${today}_${hhmm}`;
        if (rem.remindAt === hhmm && !firedRemindersRef.current.has(key)) {
          firedRemindersRef.current.add(key);
          setDueReminderNotice(`Study Reminder (${hhmm}): ${rem.title}`);
          if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
            new Notification('StudyAI Reminder', { body: rem.title });
          }
        }
      }
    };
    checkReminders();
    const timer = setInterval(checkReminders, 30000);
    return () => clearInterval(timer);
  }, [profile]);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    if (storageBackend === 'local' && localToken) {
      return { Authorization: `Bearer ${localToken}` };
    }
    if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken();
      return { Authorization: `Bearer ${idToken}` };
    }
    return {};
  }, [storageBackend, localToken]);

  const refreshProviderStatus = useCallback(async (pref?: FreeProviderId) => {
    try {
      const q = pref ? `?provider=${pref}` : '';
      const resp = await fetch(`/api/providers/status${q}`);
      if (resp.ok) {
        const data = (await resp.json()) as ProviderStatusResponse;
        setProviderStatus(data);
        if (!userSelectedProviderRef.current) {
          setActiveProvider((prev) => {
            if (!data.providers[prev]?.configured && data.providers[data.activeProvider]?.configured) {
              return data.activeProvider;
            }
            return prev;
          });
        }
      }
    } catch {
      // Ignore transient status poll errors
    }
  }, []);

  useEffect(() => {
    testConnection();
    refreshProviderStatus();
  }, [refreshProviderStatus]);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (localToken) {
        setAuthReady(true);
        return;
      }
      if (!fbUser) {
        setProfile(null);
        updateWorkspaceState(EMPTY_WORKSPACE);
        setAuthReady(true);
        return;
      }

      setLoadingWorkspace(true);
      setBannerError(null);
      try {
        const loadedProfile = await loadFirestoreUserProfile(
          fbUser.uid,
          fbUser.email || '',
          fbUser.displayName || 'Student',
          fbUser.emailVerified,
        );
        setProfile(loadedProfile);
        setActiveProvider(loadedProfile.preferredProvider);
        void refreshProviderStatus(loadedProfile.preferredProvider);
        setStorageBackend('firestore');

        if (fbUser.emailVerified) {
          const ws = await loadFirestoreWorkspace(fbUser.uid);
          updateWorkspaceState(ws);
          if (ws.documents[0]) setSelectedDocId(ws.documents[0].id);
        }
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Unable to load Firestore workspace.');
      } finally {
        setLoadingWorkspace(false);
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, [localToken, updateWorkspaceState]);

  const handleLocalAuthenticated = async (token: string, user: UserProfile) => {
    setLocalToken(token);
    setStorageBackend('local');
    setProfile(user);
    setActiveProvider(user.preferredProvider);
    void refreshProviderStatus(user.preferredProvider);
    setLoadingWorkspace(true);
    try {
      const resp = await fetch('/api/local/workspace', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        const ws: WorkspaceState = {
          ...EMPTY_WORKSPACE,
          ...(data.workspace || {}),
        };
        updateWorkspaceState(ws);
        if (ws.documents[0]) setSelectedDocId(ws.documents[0].id);
      }
    } finally {
      setLoadingWorkspace(false);
      setAuthReady(true);
    }
  };

  const handleSignOut = async () => {
    tts.stop();
    if (storageBackend === 'local' && localToken) {
      await fetch('/api/local/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${localToken}` },
      }).catch(() => undefined);
      setLocalToken(null);
      setProfile(null);
      updateWorkspaceState(EMPTY_WORKSPACE);
    } else {
      await signOut(auth);
    }
  };

  const persistLocal = useCallback(
    async (
      nextWs: WorkspaceState,
      profilePatch?: Partial<
        Pick<UserProfile, 'displayName' | 'studyTrack' | 'xp' | 'streakDays' | 'lastStudyDate' | 'preferredProvider'>
      >,
    ) => {
      if (storageBackend === 'local' && localToken) {
        await syncLocalWorkspaceToServer(localToken, nextWs, profilePatch);
      }
    },
    [storageBackend, localToken],
  );

  const awardStudyProgress = async (
    subjectId: string,
    activityType: StudyLog['activityType'],
    minutes: number,
    accuracy: number,
    xpEarned: number,
  ) => {
    if (!profile) return;
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);

    let nextStreak = profile.streakDays;
    if (profile.lastStudyDate !== today) {
      nextStreak = profile.lastStudyDate === yesterday ? profile.streakDays + 1 : Math.max(1, profile.streakDays);
    }
    const nextXp = profile.xp + xpEarned;

    const newLog: StudyLog = {
      id: makeSafeId('log'),
      ownerId: profile.uid,
      subjectId,
      activityType,
      minutes,
      accuracy,
      xpEarned,
      loggedDate: today,
      createdAt: new Date().toISOString(),
    };

    const current = workspaceRef.current;
    const nextWs: WorkspaceState = {
      ...current,
      studyLogs: [...current.studyLogs, newLog],
    };
    updateWorkspaceState(nextWs);
    setProfile({ ...profile, xp: nextXp, streakDays: nextStreak, lastStudyDate: today });

    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreAddStudyLogAndXp(profile.uid, newLog, nextXp, nextStreak, today);
    } else {
      await persistLocal(nextWs, { xp: nextXp, streakDays: nextStreak, lastStudyDate: today });
    }
  };

  const handleLoadSampleData = async () => {
    if (!profile) return;
    setLoadingSample(true);
    setBannerError(null);
    try {
      const sample = { ...buildSampleStudyDataset(profile.uid), subjects: [] };
      if (storageBackend === 'firestore' && profile.emailVerified) {
        for (const docItem of sample.documents) {
          const docChunks = sample.chunks.filter((c) => c.documentId === docItem.id);
          await firestoreCreateDocumentWithChunks(profile.uid, docItem, docChunks);
        }
        await firestoreCreateFlashcards(profile.uid, sample.flashcards);
        for (const q of sample.quizzes) {
          await firestoreCreateQuiz(profile.uid, q);
        }
        for (const sch of sample.schedules) {
          await firestoreSaveScheduleBlock(profile.uid, sch, true);
        }
        for (const rem of sample.reminders) {
          await firestoreSaveReminder(profile.uid, rem, true);
        }
        for (const log of sample.studyLogs) {
          await firestoreAddStudyLogAndXp(profile.uid, log, 185, 5, new Date().toISOString().slice(0, 10));
        }
        setProfile({ ...profile, xp: 185, streakDays: 5, lastStudyDate: new Date().toISOString().slice(0, 10) });
      } else {
        await persistLocal(sample, { xp: 185, streakDays: 5, lastStudyDate: new Date().toISOString().slice(0, 10) });
        setProfile({ ...profile, xp: 185, streakDays: 5, lastStudyDate: new Date().toISOString().slice(0, 10) });
      }
      updateWorkspaceState(sample);
      setSelectedDocId(sample.documents[0]?.id || null);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load sample materials.');
    } finally {
      setLoadingSample(false);
    }
  };


  const handleDeleteDocument = async (docId: string) => {
    if (!profile) return;
    const current = workspaceRef.current;
    const chunkIds = current.chunks.filter((c) => c.documentId === docId).map((c) => c.id);
    const flashcardIds = current.flashcards.filter((f) => f.documentId === docId).map((f) => f.id);
    const flashcardReviewIds = current.flashcardReviews.filter((r) => r.documentId === docId).map((r) => r.id);
    const quizIds = current.quizzes.filter((q) => q.documentId === docId).map((q) => q.id);
    const quizAttemptIds = current.quizAttempts.filter((a) => a.documentId === docId).map((a) => a.id);
    const ragMessageIds = current.ragMessages.filter((m) => m.documentId === docId).map((m) => m.id);
    const ragConversationIds = current.ragConversations.filter((c) => c.documentId === docId).map((c) => c.id);
    const remainingDocs = current.documents.filter((d) => d.id !== docId);
    const nextWs: WorkspaceState = {
      ...current,
      documents: remainingDocs,
      chunks: current.chunks.filter((c) => c.documentId !== docId),
      flashcards: current.flashcards.filter((f) => f.documentId !== docId),
      flashcardReviews: current.flashcardReviews.filter((r) => r.documentId !== docId),
      quizzes: current.quizzes.filter((q) => q.documentId !== docId),
      quizAttempts: current.quizAttempts.filter((a) => a.documentId !== docId),
      ragConversations: current.ragConversations.filter((c) => c.documentId !== docId),
      ragMessages: current.ragMessages.filter((m) => m.documentId !== docId),
    };
    updateWorkspaceState(nextWs);
    if (selectedDocId === docId) {
      setSelectedDocId(remainingDocs[0]?.id || null);
    }

    // Cascade delete server-side local vectors, answer keys, and stored document records
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/documents/${encodeURIComponent(docId)}`, {
        method: 'DELETE',
        headers,
      });
    } catch {
      // Non-fatal server cleanup error
    }

    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreDeleteDocument(profile.uid, docId, chunkIds, {
        flashcardIds,
        flashcardReviewIds,
        quizIds,
        quizAttemptIds,
        ragMessageIds,
        ragConversationIds,
      });
    } else {
      await persistLocal(nextWs);
    }
  };

  const runDocumentPostProcessing = useCallback(
    async (
      studyDoc: StudyDocument,
      docChunks: DocumentChunk[],
      options?: {
        flashcardCount?: number;
        quizCount?: number;
        stage?: 'all' | 'embeddings' | 'flashcards' | 'questions';
      },
    ) => {
      if (!profile) return;
      const stage = options?.stage || 'all';
      const prevSteps = studyDoc.processingSteps;
      const nowProcessingSteps: DocumentProcessingSteps = {
        extraction: prevSteps?.extraction || {
          status: 'completed',
          message: `Extracted ${studyDoc.pageCount} page(s) cleanly.`,
        },
        embeddings:
          stage === 'all' || stage === 'embeddings'
            ? { status: 'processing', message: 'Generating chunk vector embeddings...' }
            : prevSteps?.embeddings || { status: 'processing', message: 'Pending embeddings...' },
        flashcards:
          stage === 'all' || stage === 'flashcards'
            ? { status: 'processing', message: 'Generating grounded flashcards...' }
            : prevSteps?.flashcards || { status: 'pending', message: 'Pending flashcards...' },
        questions:
          stage === 'all' || stage === 'questions'
            ? { status: 'processing', message: 'Building practice questions...' }
            : prevSteps?.questions || { status: 'pending', message: 'Pending quiz generation...' },
      };

      const markProcessingWs: WorkspaceState = {
        ...workspaceRef.current,
        documents: workspaceRef.current.documents.map((d) =>
          d.id === studyDoc.id
            ? {
                ...d,
                processingStatus: 'processing',
                pipelineStage: stage === 'embeddings' ? 'Embedding' : 'Generating Learning Content',
                processingSteps: nowProcessingSteps,
              }
            : d,
        ),
      };
      updateWorkspaceState(markProcessingWs);

      try {
        const headers = await getAuthHeaders();
        const resp = await fetch(`/api/documents/${encodeURIComponent(studyDoc.id)}/process`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({
            documentId: studyDoc.id,
            subjectId: studyDoc.subjectId,
            title: studyDoc.title,
            contentHash: studyDoc.contentHash || studyDoc.id,
            provider: activeProvider,
            stage,
            flashcardCount: options?.flashcardCount ?? 15,
            quizCount: options?.quizCount ?? 15,
            chunks: docChunks.map((c) => ({
              documentId: studyDoc.id,
              documentTitle: studyDoc.title,
              pageNumber: c.pageNumber,
              sectionTitle: c.sectionTitle,
              chunkIndex: c.chunkIndex,
              text: c.text,
            })),
          }),
        });
        const data = await resp.json();
        await refreshProviderStatus(activeProvider);

        if (!resp.ok) {
          throw new Error(data.error || 'Document post-processing failed.');
        }

        const now = new Date().toISOString();
        const returnedSteps = data.steps as DocumentProcessingSteps;
        const mergedSteps: DocumentProcessingSteps = {
          extraction: returnedSteps.extraction || nowProcessingSteps.extraction,
          embeddings:
            stage === 'all' || stage === 'embeddings'
              ? returnedSteps.embeddings
              : prevSteps?.embeddings || returnedSteps.embeddings,
          flashcards:
            stage === 'all' || stage === 'flashcards'
              ? returnedSteps.flashcards
              : prevSteps?.flashcards || returnedSteps.flashcards,
          questions:
            stage === 'all' || stage === 'questions'
              ? returnedSteps.questions
              : prevSteps?.questions || returnedSteps.questions,
        };
        const fullyDone =
          mergedSteps.embeddings.status === 'completed' &&
          mergedSteps.flashcards.status === 'completed' &&
          mergedSteps.questions.status === 'completed';
        const nextStatus: StudyDocument['processingStatus'] = fullyDone
          ? 'completed'
          : mergedSteps.embeddings.status === 'completed'
            ? 'partial'
            : 'failed';
        const nextPipelineStage: StudyDocument['pipelineStage'] = fullyDone
          ? 'Completed'
          : mergedSteps.embeddings.status === 'completed'
            ? 'Generating Learning Content'
            : 'Failed';

        const createdCards: Flashcard[] = Array.isArray(data.flashcards)
          ? (
              data.flashcards as Array<{
                front: string;
                back: string;
                difficulty?: DifficultyLevel;
                pageNumber?: number;
                sectionTitle?: string;
                topic?: string;
              }>
            ).map((c) => ({
              id: makeSafeId('fc'),
              ownerId: profile.uid,
              subjectId: studyDoc.subjectId,
              documentId: studyDoc.id,
              front: c.front,
              back: c.back,
              difficulty: c.difficulty || 'Medium',
              pageNumber: c.pageNumber || 1,
              sectionTitle: c.sectionTitle || `Page ${c.pageNumber || 1}`,
              topic: c.topic || studyDoc.title,
              reviewStatus: 'unreviewed',
              easeFactor: 2.5,
              intervalDays: 0,
              repetitions: 0,
              nextReviewAt: now,
              createdAt: now,
              updatedAt: now,
            }))
          : [];

        let createdQuiz: QuizRecord | null = null;
        if (data.quiz && Array.isArray(data.quiz.questions) && data.quiz.questions.length > 0) {
          createdQuiz = {
            id: String(data.quiz.quizId),
            ownerId: profile.uid,
            subjectId: studyDoc.subjectId,
            documentId: studyDoc.id,
            title: String(data.quiz.title),
            score: 0,
            totalQuestions: data.quiz.questions.length,
            status: 'in_progress',
            questions: data.quiz.questions,
            createdAt: now,
            updatedAt: now,
          };
        }

        const current = workspaceRef.current;
        const nextWs: WorkspaceState = {
          ...current,
          documents: current.documents.map((d) =>
            d.id === studyDoc.id
              ? {
                  ...d,
                  processingStatus: nextStatus,
                  pipelineStage: nextPipelineStage,
                  processingSteps: mergedSteps,
                  embeddingEngine: data.embeddingEngine || d.embeddingEngine,
                  vectorStore: data.vectorIndex?.store || d.vectorStore,
                  vectorDimensions: data.vectorIndex?.dimensions || d.vectorDimensions,
                  updatedAt: now,
                }
              : d,
          ),
          flashcards: createdCards.length > 0 ? [...createdCards, ...current.flashcards] : current.flashcards,
          quizzes: createdQuiz ? [createdQuiz, ...current.quizzes] : current.quizzes,
        };
        updateWorkspaceState(nextWs);

        if (storageBackend === 'firestore' && profile.emailVerified) {
          await firestoreUpdateDocumentProcessing(profile.uid, studyDoc.id, {
            processingStatus: nextStatus,
            pipelineStage: nextPipelineStage,
            processingSteps: mergedSteps,
            embeddingEngine: data.embeddingEngine,
            vectorStore: data.vectorIndex?.store,
            vectorDimensions: data.vectorIndex?.dimensions,
          });
          if (createdCards.length > 0) {
            await firestoreCreateFlashcards(profile.uid, createdCards);
          }
          if (createdQuiz) {
            await firestoreCreateQuiz(profile.uid, createdQuiz);
          }
        } else {
          await persistLocal(nextWs);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Post-processing failed.';
        const failSteps: DocumentProcessingSteps = {
          extraction: { status: 'completed', message: 'Text extracted cleanly.' },
          embeddings: stage === 'all' || stage === 'embeddings' ? { status: 'failed', message: msg } : nowProcessingSteps.embeddings,
          flashcards: stage === 'all' || stage === 'flashcards' ? { status: 'failed', message: msg } : nowProcessingSteps.flashcards,
          questions: stage === 'all' || stage === 'questions' ? { status: 'failed', message: msg } : nowProcessingSteps.questions,
        };
        const current = workspaceRef.current;
        const failWs: WorkspaceState = {
          ...current,
          documents: current.documents.map((d) =>
            d.id === studyDoc.id ? { ...d, processingStatus: 'failed', pipelineStage: 'Failed', processingSteps: failSteps } : d,
          ),
        };
        updateWorkspaceState(failWs);
        if (storageBackend === 'local') {
          await persistLocal(failWs);
        }
      }
    },
    [profile, activeProvider, getAuthHeaders, refreshProviderStatus, storageBackend, persistLocal, updateWorkspaceState],
  );

  const handleUploadExtractedDoc = async (params: {
    subjectId: string;
    title: string;
    fileType: StudyDocument['fileType'];
    pageCount: number;
    wordCount: number;
    contentHash?: string;
    extractedChunks: Array<{ pageNumber: number; sectionTitle?: string; chunkIndex: number; text: string }>;
    flashcardCount?: number;
    quizCount?: number;
  }): Promise<StudyDocument> => {
    if (!profile) throw new Error('Not signed in');
    if (params.contentHash) {
      const duplicate = workspaceRef.current.documents.find(
        (d) => d.contentHash && d.contentHash === params.contentHash,
      );
      if (duplicate) {
        throw new Error(
          `This file matches an already uploaded document ("${duplicate.title}"). Duplicate upload was prevented.`,
        );
      }
    }
    const resolvedSubjectId = params.subjectId || 'general';

    const now = new Date().toISOString();
    const docId = makeSafeId('doc');
    const initialSteps: DocumentProcessingSteps = {
      extraction: { status: 'completed', message: `Extracted ${params.pageCount} page(s) cleanly.` },
      embeddings: { status: 'processing', message: 'Indexing vector embeddings...' },
      flashcards: { status: 'processing', message: `Preparing ${params.flashcardCount ?? 15} flashcards...` },
      questions: { status: 'processing', message: `Preparing ${params.quizCount ?? 15} quiz questions...` },
    };

    const newDoc: StudyDocument = {
      id: docId,
      ownerId: profile.uid,
      subjectId: resolvedSubjectId,
      title: (params.title.trim() || 'Untitled Document').slice(0, 160),
      fileType: params.fileType,
      pageCount: Math.max(1, Math.round(Number(params.pageCount) || 1)),
      wordCount: Math.max(0, Math.round(Number(params.wordCount) || 0)),
      chunkCount: params.extractedChunks.filter((c) => c.text && c.text.trim().length > 0).length,
      summary: '',
      summaryProvider: '',
      contentHash: params.contentHash,
      processingStatus: 'processing',
      pipelineStage: 'Embedding',
      processingSteps: initialSteps,
      createdAt: now,
      updatedAt: now,
    };

    const newChunks: DocumentChunk[] = params.extractedChunks
      .filter((c) => c.text && c.text.trim().length > 0)
      .slice(0, 100)
      .map((c) => ({
        id: makeSafeId('chk'),
        ownerId: profile.uid,
        documentId: docId,
        pageNumber: Math.max(1, Math.round(Number(c.pageNumber) || 1)),
        sectionTitle: c.sectionTitle,
        chunkIndex: Math.max(0, Math.round(Number(c.chunkIndex) || 0)),
        text: c.text.trim(),
        createdAt: now,
      }));

    const previousWs = workspaceRef.current;
    const nextWs: WorkspaceState = {
      ...previousWs,
      documents: [newDoc, ...previousWs.documents],
      chunks: [...previousWs.chunks, ...newChunks],
    };
    updateWorkspaceState(nextWs);

    try {
      if (storageBackend === 'firestore' && profile.emailVerified) {
        await firestoreCreateDocumentWithChunks(profile.uid, newDoc, newChunks);
      } else {
        await persistLocal(nextWs);
      }
    } catch (err) {
      updateWorkspaceState(previousWs);
      throw err;
    }

    // Trigger post-submission processing immediately (embeddings + flashcards + quiz)
    void runDocumentPostProcessing(newDoc, newChunks, {
      flashcardCount: params.flashcardCount ?? 15,
      quizCount: params.quizCount ?? 15,
      stage: 'all',
    });
    return newDoc;
  };

  const handleRetryDocumentProcessing = async (
    docObj: StudyDocument,
    stage: 'all' | 'embeddings' | 'flashcards' | 'questions' = 'all',
  ) => {
    const docChunks = workspaceRef.current.chunks.filter((c) => c.documentId === docObj.id);
    if (docChunks.length === 0) return;
    await runDocumentPostProcessing(docObj, docChunks, { stage });
  };

  const handleSaveSummary = async (docId: string, summary: string, providerLabel: string) => {
    if (!profile) return;
    const now = new Date().toISOString();
    const current = workspaceRef.current;
    const docObj = current.documents.find((d) => d.id === docId);
    const nextDocs = current.documents.map((d) =>
      d.id === docId ? { ...d, summary, summaryProvider: providerLabel, updatedAt: now } : d,
    );
    const nextWs = { ...current, documents: nextDocs };
    updateWorkspaceState(nextWs);

    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreUpdateDocumentSummary(profile.uid, docId, summary, providerLabel);
    } else {
      await persistLocal(nextWs);
    }

    if (docObj) {
      await awardStudyProgress(docObj.subjectId, 'summary', 5, 100, 15);
    }
    await refreshProviderStatus(activeProvider);
  };

  const handleGenerateFlashcardsFromDoc = async (docObj: StudyDocument, text: string, count = 15): Promise<number> => {
    if (!profile) return 0;
    const headers = await getAuthHeaders();
    const resp = await fetch('/api/ai/flashcards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        provider: activeProvider,
        title: docObj.title,
        text,
        count,
      }),
    });
    const data = await resp.json();
    await refreshProviderStatus(activeProvider);
    if (!resp.ok) {
      throw new Error(`${data.error || 'Flashcard generation failed.'}${data.instructions ? ` ${data.instructions}` : ''}`);
    }

    const now = new Date().toISOString();
    const created: Flashcard[] = (
      data.flashcards as Array<{
        front: string;
        back: string;
        difficulty?: DifficultyLevel;
        pageNumber?: number;
        sectionTitle?: string;
        topic?: string;
      }>
    ).map((c) => ({
      id: makeSafeId('fc'),
      ownerId: profile.uid,
      subjectId: docObj.subjectId,
      documentId: docObj.id,
      front: c.front,
      back: c.back,
      difficulty: c.difficulty || 'Medium',
      pageNumber: c.pageNumber || 1,
      sectionTitle: c.sectionTitle || `Page ${c.pageNumber || 1}`,
      topic: c.topic || docObj.title,
      reviewStatus: 'unreviewed',
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      nextReviewAt: now,
      createdAt: now,
      updatedAt: now,
    }));

    const current = workspaceRef.current;
    const prevSteps = docObj.processingSteps || {
      extraction: { status: 'completed', message: 'Text extracted cleanly.' },
      embeddings: { status: 'completed', message: 'Vector index ready.' },
      flashcards: { status: 'completed', message: '' },
      questions: { status: 'pending', message: 'Pending quiz generation.' },
    };
    const nextSteps: DocumentProcessingSteps = {
      ...prevSteps,
      flashcards: { status: 'completed', message: `Generated ${created.length} flashcards.` },
    };
    const nextWs: WorkspaceState = {
      ...current,
      flashcards: [...created, ...current.flashcards],
      documents: current.documents.map((d) =>
        d.id === docObj.id ? { ...d, processingSteps: nextSteps, updatedAt: now } : d,
      ),
    };
    updateWorkspaceState(nextWs);
    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreCreateFlashcards(profile.uid, created);
      await firestoreUpdateDocumentProcessing(profile.uid, docObj.id, {
        processingStatus:
          nextSteps.embeddings.status === 'completed' && nextSteps.questions.status === 'completed'
            ? 'completed'
            : 'partial',
        processingSteps: nextSteps,
      });
    } else {
      await persistLocal(nextWs);
    }
    return created.length;
  };

  const handleGenerateQuizFromDoc = async (
    docObj: StudyDocument,
    options?: {
      text?: string;
      count?: number;
      questionType?: string;
      difficulty?: string;
      stayOnCurrentTab?: boolean;
    },
  ): Promise<QuizRecord | null> => {
    if (!profile) return null;
    setGeneratingQuiz(true);
    setBannerError(null);
    try {
      const current = workspaceRef.current;
      const sourceText =
        options?.text ||
        current.chunks
          .filter((c) => c.documentId === docObj.id)
          .map((c) => `[Page ${c.pageNumber}${c.sectionTitle ? ` · ${c.sectionTitle}` : ''}] ${c.text}`)
          .join('\n\n');

      if (!sourceText.trim()) {
        throw new Error('This document has no extracted text chunks to generate a quiz from.');
      }

      const headers = await getAuthHeaders();
      const resp = await fetch('/api/quizzes/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          provider: activeProvider,
          subjectId: docObj.subjectId,
          documentId: docObj.id,
          title: docObj.title,
          text: sourceText,
          count: options?.count ?? 15,
          questionType: options?.questionType ?? 'Mixed',
          difficulty: options?.difficulty ?? 'Mixed',
        }),
      });
      const data = await resp.json();
      await refreshProviderStatus(activeProvider);
      if (!resp.ok) {
        throw new Error(`${data.error || 'Quiz generation failed.'} ${data.instructions || ''}`.trim());
      }

      const now = new Date().toISOString();
      const newQuiz: QuizRecord = {
        id: String(data.quizId || makeSafeId('quiz')),
        ownerId: profile.uid,
        subjectId: docObj.subjectId,
        documentId: docObj.id,
        title: String(data.title || `${docObj.title.slice(0, 48)} Practice Quiz`),
        score: 0,
        totalQuestions: data.questions.length,
        status: 'in_progress',
        questions: data.questions,
        createdAt: now,
        updatedAt: now,
      };

      const latest = workspaceRef.current;
      const prevSteps = docObj.processingSteps || {
        extraction: { status: 'completed', message: 'Text extracted cleanly.' },
        embeddings: { status: 'completed', message: 'Vector index ready.' },
        flashcards: { status: 'pending', message: 'Pending flashcards.' },
        questions: { status: 'completed', message: '' },
      };
      const nextSteps: DocumentProcessingSteps = {
        ...prevSteps,
        questions: { status: 'completed', message: `Generated ${newQuiz.totalQuestions} quiz questions.` },
      };
      const nextWs: WorkspaceState = {
        ...latest,
        quizzes: [newQuiz, ...latest.quizzes],
        documents: latest.documents.map((d) =>
          d.id === docObj.id ? { ...d, processingSteps: nextSteps, updatedAt: now } : d,
        ),
      };
      updateWorkspaceState(nextWs);
      if (storageBackend === 'firestore' && profile.emailVerified) {
        await firestoreCreateQuiz(profile.uid, newQuiz);
        await firestoreUpdateDocumentProcessing(profile.uid, docObj.id, {
          processingStatus:
            nextSteps.embeddings.status === 'completed' && nextSteps.flashcards.status === 'completed'
              ? 'completed'
              : 'partial',
          processingSteps: nextSteps,
        });
      } else {
        await persistLocal(nextWs);
      }
      if (!options?.stayOnCurrentTab) {
        setActiveTab('flashcards');
      }
      return newQuiz;
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to generate quiz.');
      throw err;
    } finally {
      setGeneratingQuiz(false);
    }
  };

  const handleAskDocumentRag = async (params: {
    docObj: StudyDocument | null;
    question: string;
    searchScope: 'current' | 'all';
  }): Promise<RagMessage> => {
    if (!profile) throw new Error('Not signed in');
    const cleanQuestion = params.question.trim();
    const docId = params.docObj?.id || 'global';
    const current = workspaceRef.current;

    let conv = current.ragConversations.find((c) => c.documentId === docId);
    const now = new Date().toISOString();
    let nextConversations = current.ragConversations;
    let isNewConv = false;
    if (!conv && params.docObj) {
      isNewConv = true;
      conv = {
        id: makeSafeId('conv'),
        ownerId: profile.uid,
        documentId: docId,
        title: `${params.docObj.title.slice(0, 80)} Q&A`,
        createdAt: now,
        updatedAt: now,
      };
      nextConversations = [conv, ...current.ragConversations];
    }

    const conversationId = conv?.id || makeSafeId('conv');
    const studentMsg: RagMessage = {
      id: makeSafeId('rmsg'),
      ownerId: profile.uid,
      conversationId,
      documentId: docId,
      role: 'student',
      content: cleanQuestion,
      createdAt: now,
    };

    const existingHistory = current.ragMessages
      .filter((m) => m.documentId === docId && (m.role === 'student' || m.role === 'assistant'))
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    const poolChunks = (
      params.searchScope === 'current' && params.docObj
        ? current.chunks.filter((c) => c.documentId === params.docObj!.id)
        : current.chunks
    ).map((c) => ({
      documentId: c.documentId,
      documentTitle: current.documents.find((d) => d.id === c.documentId)?.title || 'Study Document',
      pageNumber: c.pageNumber,
      sectionTitle: c.sectionTitle,
      chunkIndex: c.chunkIndex,
      text: c.text,
    }));

    const withStudentWs: WorkspaceState = {
      ...current,
      ragConversations: nextConversations,
      ragMessages: [...current.ragMessages, studentMsg],
    };
    updateWorkspaceState(withStudentWs);

    const headers = await getAuthHeaders();
    const useDocEndpoint = Boolean(params.docObj && params.searchScope === 'current');
    const endpoint = useDocEndpoint
      ? `/api/documents/${encodeURIComponent(params.docObj!.id)}/ask`
      : '/api/ai/rag-chat';
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        provider: activeProvider,
        question: cleanQuestion,
        documentId: params.searchScope === 'current' && params.docObj ? params.docObj.id : undefined,
        chunks: poolChunks,
        history: existingHistory,
      }),
    });
    const data = await resp.json();
    await refreshProviderStatus(activeProvider);

    const replyMsg: RagMessage = !resp.ok
      ? {
          id: makeSafeId('rmsg'),
          ownerId: profile.uid,
          conversationId,
          documentId: docId,
          role: 'error',
          content: data.error || 'Failed to answer question from document.',
          instructions: data.instructions,
          citations: data.retrievedExcerpts,
          createdAt: new Date().toISOString(),
        }
      : {
          id: makeSafeId('rmsg'),
          ownerId: profile.uid,
          conversationId,
          documentId: docId,
          role: 'assistant',
          content: data.answer,
          citations: data.citations || data.sourceReferences,
          mode: data.mode,
          provider: data.provider,
          model: data.model,
          latencyMs: data.latencyMs,
          providerNotice: data.providerNotice,
          createdAt: new Date().toISOString(),
        };

    const latest = workspaceRef.current;
    const finalWs: WorkspaceState = {
      ...latest,
      ragMessages: [...latest.ragMessages, replyMsg],
    };
    updateWorkspaceState(finalWs);

    if (storageBackend === 'firestore' && profile.emailVerified && params.docObj) {
      if (isNewConv && conv) {
        await firestoreSaveRagConversation(profile.uid, conv);
      }
      await firestoreAddRagMessage(profile.uid, studentMsg);
      await firestoreAddRagMessage(profile.uid, replyMsg);
    } else {
      await persistLocal(finalWs);
    }

    if (params.docObj && replyMsg.role === 'assistant') {
      await awardStudyProgress(params.docObj.subjectId, 'rag', 3, 100, 10);
    }
    return replyMsg;
  };

  const handleClearDocumentChat = async (docId: string) => {
    if (!profile) return;
    const current = workspaceRef.current;
    const msgIds = current.ragMessages.filter((m) => m.documentId === docId).map((m) => m.id);
    const nextWs: WorkspaceState = {
      ...current,
      ragMessages: current.ragMessages.filter((m) => m.documentId !== docId),
      ragConversations: current.ragConversations.filter((c) => c.documentId !== docId),
    };
    updateWorkspaceState(nextWs);

    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/documents/${encodeURIComponent(docId)}/chat-history`, {
        method: 'DELETE',
        headers,
      });
    } catch {
      // Non-fatal server chat history clear
    }

    if (storageBackend === 'firestore' && profile.emailVerified) {
      if (msgIds.length > 0) {
        await firestoreClearRagMessages(profile.uid, msgIds);
      }
    } else {
      await persistLocal(nextWs);
    }
  };

  const handleRateFlashcard = async (cardId: string, rating: Sm2Rating) => {
    if (!profile) return;
    const current = workspaceRef.current;
    const card = current.flashcards.find((c) => c.id === cardId);
    if (!card) return;

    const sm2 = calculateSm2NextReview(card, rating);
    const outcome: 'correct' | 'incorrect' = rating === 'again' ? 'incorrect' : 'correct';
    const now = new Date().toISOString();

    const updatedCard: Flashcard = {
      ...card,
      reviewStatus: outcome,
      easeFactor: sm2.easeFactor,
      intervalDays: sm2.intervalDays,
      repetitions: sm2.repetitions,
      nextReviewAt: sm2.nextReviewAt,
      updatedAt: now,
    };

    const reviewRecord: FlashcardReviewRecord = {
      id: makeSafeId('fcrev'),
      ownerId: profile.uid,
      flashcardId: card.id,
      documentId: card.documentId,
      subjectId: card.subjectId,
      rating,
      outcome,
      reviewedAt: now,
    };

    const nextWs: WorkspaceState = {
      ...current,
      flashcards: current.flashcards.map((c) => (c.id === cardId ? updatedCard : c)),
      flashcardReviews: [...current.flashcardReviews, reviewRecord],
    };
    updateWorkspaceState(nextWs);

    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreUpdateFlashcardSm2(profile.uid, updatedCard);
      await firestoreAddFlashcardReview(profile.uid, reviewRecord);
    } else {
      await persistLocal(nextWs);
    }

    const accuracy = rating === 'again' ? 40 : rating === 'hard' ? 75 : rating === 'good' ? 92 : 100;
    await awardStudyProgress(card.subjectId, 'flashcard', 2, accuracy, 10);
  };

  const handleEditFlashcard = async (
    cardId: string,
    patch: { front: string; back: string; difficulty?: DifficultyLevel; topic?: string },
  ) => {
    if (!profile) return;
    const current = workspaceRef.current;
    const target = current.flashcards.find((c) => c.id === cardId);
    if (!target) return;

    const updated: Flashcard = {
      ...target,
      front: patch.front.trim().slice(0, 1000),
      back: patch.back.trim().slice(0, 2000),
      difficulty: patch.difficulty || target.difficulty || 'Medium',
      topic: patch.topic !== undefined ? patch.topic.trim().slice(0, 120) : target.topic,
      updatedAt: new Date().toISOString(),
    };

    const nextWs: WorkspaceState = {
      ...current,
      flashcards: current.flashcards.map((c) => (c.id === cardId ? updated : c)),
    };
    updateWorkspaceState(nextWs);

    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreEditFlashcard(profile.uid, updated);
    } else {
      await persistLocal(nextWs);
    }
  };

  const handleDeleteFlashcard = async (cardId: string) => {
    if (!profile) return;
    const current = workspaceRef.current;
    const nextWs: WorkspaceState = {
      ...current,
      flashcards: current.flashcards.filter((c) => c.id !== cardId),
    };
    updateWorkspaceState(nextWs);

    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreDeleteFlashcard(profile.uid, cardId);
    } else {
      await persistLocal(nextWs);
    }
  };

  const handleAddManualFlashcard = async (
    subjectId: string,
    front: string,
    back: string,
    options?: { difficulty?: DifficultyLevel; documentId?: string; pageNumber?: number; topic?: string },
  ) => {
    if (!profile) return;
    const now = new Date().toISOString();
    const card: Flashcard = {
      id: makeSafeId('fc'),
      ownerId: profile.uid,
      subjectId,
      documentId: options?.documentId || '',
      front,
      back,
      difficulty: options?.difficulty || 'Medium',
      pageNumber: options?.pageNumber || 1,
      topic: options?.topic || '',
      reviewStatus: 'unreviewed',
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      nextReviewAt: now,
      createdAt: now,
      updatedAt: now,
    };
    const current = workspaceRef.current;
    const nextWs = { ...current, flashcards: [card, ...current.flashcards] };
    updateWorkspaceState(nextWs);
    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreCreateFlashcards(profile.uid, [card]);
    } else {
      await persistLocal(nextWs);
    }
  };

  const handleSelectQuizAnswer = async (
    quizId: string,
    questionIndex: number,
    patch: { selectedIndex?: number; textAnswer?: string },
  ) => {
    const current = workspaceRef.current;
    const quiz = current.quizzes.find((q) => q.id === quizId);
    if (!quiz || quiz.status === 'completed') return;
    const updatedQuestions = quiz.questions.map((q, idx) =>
      idx === questionIndex
        ? {
            ...q,
            ...(patch.selectedIndex !== undefined ? { selectedIndex: patch.selectedIndex } : {}),
            ...(patch.textAnswer !== undefined ? { textAnswer: patch.textAnswer } : {}),
          }
        : q,
    );
    const updatedQuiz: QuizRecord = {
      ...quiz,
      questions: updatedQuestions,
      updatedAt: new Date().toISOString(),
    };
    const nextWs = {
      ...current,
      quizzes: current.quizzes.map((q) => (q.id === quizId ? updatedQuiz : q)),
    };
    updateWorkspaceState(nextWs);
    if (patch.textAnswer !== undefined) {
      if (quizTextSaveTimerRef.current) clearTimeout(quizTextSaveTimerRef.current);
      quizTextSaveTimerRef.current = setTimeout(() => {
        void persistLocal(workspaceRef.current);
      }, 350);
    } else {
      await persistLocal(nextWs);
    }
  };

  const handleCompleteQuiz = async (quizId: string) => {
    if (!profile) return;
    const current = workspaceRef.current;
    const quiz = current.quizzes.find((q) => q.id === quizId);
    if (!quiz || quiz.status === 'completed') return;

    const answersPayload = quiz.questions.map((q, idx) => ({
      questionIndex: idx,
      selectedIndex: q.selectedIndex,
      textAnswer: q.textAnswer,
    }));

    let score = 0;
    let pct = 0;
    let strongTopics: string[] = [];
    let weakTopics: string[] = [];
    let topicBreakdown: TopicPerformance[] = [];
    let recommendedPages: number[] = [];
    let recommendedFlashcardIds: string[] = [];
    let gradedQuestions: QuizQuestion[] = quiz.questions;

    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/quizzes/${encodeURIComponent(quizId)}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ answers: answersPayload }),
      });

      if (resp.ok) {
        const result = await resp.json();
        score = Number(result.score || 0);
        pct = Number(result.percentage || 0);
        strongTopics = Array.isArray(result.strongTopics) ? result.strongTopics : [];
        weakTopics = Array.isArray(result.weakTopics) ? result.weakTopics : [];
        topicBreakdown = Array.isArray(result.topicBreakdown) ? result.topicBreakdown : [];
        recommendedPages = Array.isArray(result.recommendedPages) ? result.recommendedPages : [];
        recommendedFlashcardIds = Array.isArray(result.recommendedFlashcardIds) ? result.recommendedFlashcardIds : [];
        gradedQuestions = Array.isArray(result.gradedQuestions) ? result.gradedQuestions : quiz.questions;
      } else if (resp.status === 404 && quiz.questions.every((q) => typeof q.correctIndex === 'number')) {
        // Fallback only for pre-seeded local sample quiz that has no backend answer key
        gradedQuestions = quiz.questions.map((q) => ({
          ...q,
          isCorrect: q.selectedIndex === q.correctIndex,
        }));
        score = gradedQuestions.filter((q) => q.isCorrect).length;
        pct = Math.round((score / Math.max(1, quiz.totalQuestions)) * 100);
        recommendedPages = Array.from(new Set(gradedQuestions.filter((q) => !q.isCorrect).map((q) => q.pageNumber)));
      } else {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || 'Quiz grading failed.');
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to submit quiz for grading.');
      return;
    }

    const now = new Date().toISOString();
    const completedQuiz: QuizRecord = {
      ...quiz,
      score,
      status: 'completed',
      strongTopics,
      weakTopics,
      topicBreakdown,
      recommendedPages,
      recommendedFlashcardIds,
      questions: gradedQuestions,
      updatedAt: now,
    };

    const attempt: QuizAttemptRecord = {
      id: makeSafeId('att'),
      ownerId: profile.uid,
      quizId: quiz.id,
      documentId: quiz.documentId,
      subjectId: quiz.subjectId,
      title: quiz.title,
      score,
      totalQuestions: quiz.totalQuestions,
      percentage: pct,
      strongTopics,
      weakTopics,
      topicBreakdown,
      recommendedPages,
      submittedAt: now,
    };

    const latest = workspaceRef.current;
    const nextWs: WorkspaceState = {
      ...latest,
      quizzes: latest.quizzes.map((q) => (q.id === quizId ? completedQuiz : q)),
      quizAttempts: [attempt, ...latest.quizAttempts],
    };
    updateWorkspaceState(nextWs);

    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreCompleteQuiz(profile.uid, completedQuiz);
      await firestoreAddQuizAttempt(profile.uid, attempt);
    } else {
      await persistLocal(nextWs);
    }

    await awardStudyProgress(quiz.subjectId, 'quiz', 10, pct, 25);
  };

  const handleRegenerateAdaptivePlan = async (dailyBudgetMinutes: number) => {
    if (!profile) return;
    const current = workspaceRef.current;
    const drafts = generateAdaptiveSchedule({
      subjects: current.subjects,
      flashcards: current.flashcards,
      documents: current.documents,
      dailyBudgetMinutes,
    });
    const now = new Date().toISOString();
    const newBlocks: StudyScheduleBlock[] = drafts.map((d) => ({
      id: makeSafeId('sch'),
      ownerId: profile.uid,
      subjectId: d.subjectId,
      title: d.title,
      taskType: d.taskType,
      timeSlot: d.timeSlot,
      durationMinutes: d.durationMinutes,
      completed: false,
      scheduledDate: d.scheduledDate,
      createdAt: now,
      updatedAt: now,
    }));

    const nextWs = { ...current, schedules: [...newBlocks, ...current.schedules].slice(0, 30) };
    updateWorkspaceState(nextWs);

    if (storageBackend === 'firestore' && profile.emailVerified) {
      for (const block of newBlocks) {
        await firestoreSaveScheduleBlock(profile.uid, block, true);
      }
    } else {
      await persistLocal(nextWs);
    }
  };

  const handleAddManualScheduleBlock = async (blockDraft: {
    subjectId: string;
    title: string;
    taskType: StudyScheduleBlock['taskType'];
    timeSlot: string;
    durationMinutes: number;
  }) => {
    if (!profile) return;
    const now = new Date().toISOString();
    const block: StudyScheduleBlock = {
      id: makeSafeId('sch'),
      ownerId: profile.uid,
      subjectId: blockDraft.subjectId,
      title: blockDraft.title,
      taskType: blockDraft.taskType,
      timeSlot: blockDraft.timeSlot,
      durationMinutes: blockDraft.durationMinutes,
      completed: false,
      scheduledDate: now.slice(0, 10),
      createdAt: now,
      updatedAt: now,
    };
    const current = workspaceRef.current;
    const nextWs = { ...current, schedules: [block, ...current.schedules] };
    updateWorkspaceState(nextWs);
    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreSaveScheduleBlock(profile.uid, block, true);
    } else {
      await persistLocal(nextWs);
    }
  };

  const handleToggleScheduleBlock = async (blockId: string) => {
    if (!profile) return;
    const current = workspaceRef.current;
    const target = current.schedules.find((b) => b.id === blockId);
    if (!target) return;
    const updated: StudyScheduleBlock = {
      ...target,
      completed: !target.completed,
      updatedAt: new Date().toISOString(),
    };
    const nextWs = {
      ...current,
      schedules: current.schedules.map((b) => (b.id === blockId ? updated : b)),
    };
    updateWorkspaceState(nextWs);
    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreSaveScheduleBlock(profile.uid, updated, false);
    } else {
      await persistLocal(nextWs);
    }
    if (updated.completed) {
      await awardStudyProgress(updated.subjectId, 'summary', updated.durationMinutes, 95, 15);
    }
  };

  const handleAddReminder = async (title: string, remindAt: string) => {
    if (!profile) return;
    const now = new Date().toISOString();
    const reminder: StudyReminder = {
      id: makeSafeId('rem'),
      ownerId: profile.uid,
      title,
      remindAt,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    const current = workspaceRef.current;
    const nextWs = { ...current, reminders: [reminder, ...current.reminders] };
    updateWorkspaceState(nextWs);
    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreSaveReminder(profile.uid, reminder, true);
    } else {
      await persistLocal(nextWs);
    }
  };

  const handleToggleReminder = async (reminderId: string) => {
    if (!profile) return;
    const current = workspaceRef.current;
    const target = current.reminders.find((r) => r.id === reminderId);
    if (!target) return;
    const updated = { ...target, enabled: !target.enabled, updatedAt: new Date().toISOString() };
    const nextWs = {
      ...current,
      reminders: current.reminders.map((r) => (r.id === reminderId ? updated : r)),
    };
    updateWorkspaceState(nextWs);
    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreSaveReminder(profile.uid, updated, false);
    } else {
      await persistLocal(nextWs);
    }
  };

  const handleDeleteReminder = async (reminderId: string) => {
    if (!profile) return;
    const current = workspaceRef.current;
    const nextWs = {
      ...current,
      reminders: current.reminders.filter((r) => r.id !== reminderId),
    };
    updateWorkspaceState(nextWs);
    if (storageBackend === 'firestore' && profile.emailVerified) {
      await firestoreDeleteReminder(profile.uid, reminderId);
    } else {
      await persistLocal(nextWs);
    }
  };

  const handleSelectProvider = async (provider: FreeProviderId) => {
    userSelectedProviderRef.current = true;
    setActiveProvider(provider);
    await refreshProviderStatus(provider);
    if (profile) {
      setProfile({ ...profile, preferredProvider: provider });
      if (storageBackend === 'firestore' && profile.emailVerified) {
        await firestoreUpdatePreferredProvider(profile.uid, provider, profile.displayName, profile.studyTrack);
      } else {
        await persistLocal(workspaceRef.current, { preferredProvider: provider });
      }
    }
  };

  const handleCycleProvider = () => {
    const order: FreeProviderId[] = ['nvidia', 'groq', 'gemini', 'ollama'];
    const next = order[(order.indexOf(activeProvider) + 1) % order.length];
    handleSelectProvider(next);
  };

  const handleImportWorkspaceJson = async (jsonText: string) => {
    const parsed = JSON.parse(jsonText) as { workspace?: WorkspaceState };
    if (!parsed.workspace) {
      setBannerError('Invalid backup JSON: missing workspace object.');
      return;
    }
    const merged: WorkspaceState = { ...EMPTY_WORKSPACE, ...parsed.workspace };
    updateWorkspaceState(merged);
    await persistLocal(merged);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F1F5F9] dark:bg-slate-950 flex items-center justify-center p-6">
        <span className="text-sm font-medium text-[#475569] dark:text-slate-300">Loading StudyAI workspace...</span>
      </div>
    );
  }

  if (!profile) {
    return <AuthView onLocalAuthenticated={handleLocalAuthenticated} />;
  }

  const dueCardsCount = workspace.flashcards.filter((c) => isCardDue(c.nextReviewAt)).length;
  const activeRemindersCount = workspace.reminders.filter((r) => r.enabled).length;
  const tabMeta = TAB_TITLES[activeTab];

  return (
    <div className="min-h-screen bg-[#F1F5F9] dark:bg-slate-950 text-[#0A0A0A] dark:text-slate-100 flex flex-col lg:flex-row">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        documentsCount={workspace.documents.length}
        dueCardsCount={dueCardsCount}
        activeProvider={activeProvider}
        providerStatus={providerStatus}
        onCycleProvider={handleCycleProvider}
        storageBackend={storageBackend}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onSignOut={handleSignOut}
        userEmail={profile.email}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="bg-white dark:bg-slate-900 border-b border-[#E2E8F0] dark:border-slate-800 px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1 min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-[#0A0A0A] dark:text-slate-100 text-balance">
              {tabMeta.title}
            </h1>
            <p className="text-sm text-[#475569] dark:text-slate-400 truncate">
              {profile.displayName} · {profile.studyTrack} · {tabMeta.subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setRemindersOpen(true)}
              aria-label={`Study reminders (${activeRemindersCount} active)`}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-md bg-[#F8FAFC] dark:bg-slate-800 text-[#475569] dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700 hover:text-[#0560FD] transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">notifications</span>
              <span className="font-mono text-xs font-semibold tabular-nums">{activeRemindersCount}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (workspace.documents[0]) {
                  exportSummaryPdf(workspace.documents[0]);
                } else if (workspace.flashcards.length > 0) {
                  exportFlashcardsPdf(workspace.flashcards);
                } else {
                  setActiveTab('documents');
                }
              }}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2 bg-white dark:bg-slate-900 text-[#334155] dark:text-slate-200 border border-[#CBD5E1] dark:border-slate-700 rounded-md font-semibold text-sm hover:bg-[#F8FAFC] dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">picture_as_pdf</span>
              <span>Export PDF</span>
            </button>

            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#0560FD] text-white rounded-md font-semibold text-sm hover:bg-[#0551E0] transition-colors whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">upload_file</span>
              <span>Upload PDF</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-6 lg:p-8 max-w-[1360px] w-full mx-auto flex flex-col gap-6">
          {storageBackend === 'firestore' && !profile.emailVerified && (
            <div role="alert" className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-100">
              <span>
                Your Firebase account email is not verified yet. Firestore cloud writes require email verification, or you can sign out and switch to Local JSON Offline mode.
              </span>
              <button
                type="button"
                onClick={() => auth.currentUser && sendEmailVerification(auth.currentUser)}
                className="px-3 py-1.5 bg-amber-900 text-white rounded font-semibold"
              >
                Resend verification
              </button>
            </div>
          )}

          {dueReminderNotice && (
            <div role="status" className="p-4 rounded-lg bg-[#EFF6FF] dark:bg-blue-950/60 border border-[#BFDBFE] dark:border-blue-800 flex items-center justify-between gap-3 text-xs text-[#0560FD] dark:text-blue-200">
              <span className="font-semibold">{dueReminderNotice}</span>
              <button type="button" onClick={() => setDueReminderNotice(null)} className="font-semibold underline">
                Dismiss
              </button>
            </div>
          )}

          {bannerError && (
            <div role="alert" className="p-4 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-center justify-between gap-3 text-xs text-red-800 dark:text-red-200">
              <span>{bannerError}</span>
              <button type="button" onClick={() => setBannerError(null)} className="font-semibold underline">
                Dismiss
              </button>
            </div>
          )}

          {loadingWorkspace ? (
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-8 text-sm text-[#475569] dark:text-slate-300">
              Loading your documents and spaced repetition deck...
            </div>
          ) : activeTab === 'dashboard' ? (
            <DashboardView
              profile={profile}
              documents={workspace.documents}
              flashcards={workspace.flashcards}
              schedules={workspace.schedules}
              studyLogs={workspace.studyLogs}
              activeProvider={activeProvider}
              providerStatus={providerStatus}
              storageBackend={storageBackend}
              onNavigate={setActiveTab}
              onOpenUpload={() => setUploadModalOpen(true)}
              onOpenRagDoc={(docId) => {
                setSelectedDocId(docId);
                setActiveTab('documents');
              }}
              onGenerateQuizFromDoc={(docObj) => void handleGenerateQuizFromDoc(docObj)}
              onToggleScheduleBlock={handleToggleScheduleBlock}
              onSpeakSummary={(text) => tts.speak(text, 'dashboard_summary')}
              isSpeaking={tts.speaking && tts.activeId === 'dashboard_summary'}
              onLoadSampleData={handleLoadSampleData}
              loadingSample={loadingSample}
            />
          ) : activeTab === 'documents' ? (
            <DocumentsRagView
              documents={workspace.documents}
              chunks={workspace.chunks}
              flashcards={workspace.flashcards}
              quizzes={workspace.quizzes}
              quizAttempts={workspace.quizAttempts}
              ragMessages={workspace.ragMessages}
              storageBackend={storageBackend}
              selectedDocId={selectedDocId}
              onSelectDoc={setSelectedDocId}
              activeProvider={activeProvider}
              providerStatus={providerStatus}
              onSwitchProvider={handleSelectProvider}
              getAuthHeaders={getAuthHeaders}
              onUploadExtractedDoc={handleUploadExtractedDoc}
              onRetryProcessing={handleRetryDocumentProcessing}
              onDeleteDoc={handleDeleteDocument}
              onSaveSummary={handleSaveSummary}
              onAskDocumentRag={handleAskDocumentRag}
              onClearChat={handleClearDocumentChat}
              onGenerateFlashcardsFromDoc={handleGenerateFlashcardsFromDoc}
              onRateFlashcard={handleRateFlashcard}
              onEditFlashcard={handleEditFlashcard}
              onDeleteFlashcard={handleDeleteFlashcard}
              onAddManualFlashcard={handleAddManualFlashcard}
              onGenerateQuizFromDoc={handleGenerateQuizFromDoc}
              onSelectQuizAnswer={handleSelectQuizAnswer}
              onCompleteQuiz={handleCompleteQuiz}
              onSpeakText={(text, id) => tts.speak(text, id)}
              speakingId={tts.speaking ? tts.activeId : null}
            />
          ) : activeTab === 'flashcards' ? (
            <FlashcardsQuizView
              documents={workspace.documents}
              flashcards={workspace.flashcards}
              quizzes={workspace.quizzes}
              onRateFlashcard={handleRateFlashcard}
              onEditFlashcard={handleEditFlashcard}
              onDeleteFlashcard={handleDeleteFlashcard}
              onAddManualFlashcard={handleAddManualFlashcard}
              onSelectQuizAnswer={handleSelectQuizAnswer}
              onCompleteQuiz={handleCompleteQuiz}
              onGenerateNewQuiz={async (docObj) => {
                await handleGenerateQuizFromDoc(docObj);
              }}
              onSpeakText={(text, id) => tts.speak(text, id)}
              speakingId={tts.speaking ? tts.activeId : null}
              generatingQuiz={generatingQuiz}
            />
          ) : activeTab === 'schedule' ? (
            <ScheduleView
              flashcards={workspace.flashcards}
              documents={workspace.documents}
              schedules={workspace.schedules}
              onRegenerateAdaptivePlan={handleRegenerateAdaptivePlan}
              onAddManualBlock={handleAddManualScheduleBlock}
              onToggleBlock={handleToggleScheduleBlock}
            />
          ) : activeTab === 'analytics' ? (
            <AnalyticsView
              profile={profile}
              flashcards={workspace.flashcards}
              quizzes={workspace.quizzes}
              studyLogs={workspace.studyLogs}
            />
          ) : (
            <ProviderAdminView
              profile={profile}
              activeProvider={activeProvider}
              providerStatus={providerStatus}
              storageBackend={storageBackend}
              workspace={workspace}
              getAuthHeaders={getAuthHeaders}
              onSelectProvider={handleSelectProvider}
              onRefreshProviderStatus={() => refreshProviderStatus(activeProvider)}
              onImportWorkspaceJson={handleImportWorkspaceJson}
            />
          )}
        </main>
      </div>

      <RemindersDrawer
        open={remindersOpen}
        onClose={() => setRemindersOpen(false)}
        reminders={workspace.reminders}
        dueCardsCount={dueCardsCount}
        onAddReminder={handleAddReminder}
        onToggleReminder={handleToggleReminder}
        onDeleteReminder={handleDeleteReminder}
      />

      <UploadPdfModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        getAuthHeaders={getAuthHeaders}
        onUploadExtractedDoc={handleUploadExtractedDoc}
        onUploadSuccess={(savedDoc) => {
          setSelectedDocId(savedDoc.id);
          setActiveTab('documents');
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StudyAppShell />
    </ErrorBoundary>
  );
}
