import {
  collection,
  deleteDoc,
  doc,
  FieldValue,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DocumentChunk,
  DocumentProcessingSteps,
  Flashcard,
  FlashcardReviewRecord,
  FreeProviderId,
  QuizAttemptRecord,
  QuizRecord,
  RagConversation,
  RagMessage,
  StudyDocument,
  StudyLog,
  StudyReminder,
  StudyScheduleBlock,
  Subject,
  UserProfile,
  WorkspaceState,
} from '../types/study';

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function stripUndefined<T>(value: T): T {
  if (
    value === null ||
    value === undefined ||
    value instanceof FieldValue ||
    value instanceof Timestamp ||
    value instanceof Date
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.filter((item) => item !== undefined).map((item) => stripUndefined(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function loadFirestoreUserProfile(
  uid: string,
  fallbackEmail: string,
  fallbackName: string,
  emailVerified: boolean,
): Promise<UserProfile> {
  const userPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/info`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid,
        email: fallbackEmail,
        displayName: String(data.displayName || fallbackName || 'Student'),
        studyTrack: String(data.studyTrack || 'General Studies'),
        role: fallbackEmail === 'sridharesri7@gmail.com' ? 'admin' : 'student',
        xp: Number(data.xp || 0),
        streakDays: Number(data.streakDays || 0),
        lastStudyDate: String(data.lastStudyDate || ''),
        preferredProvider:
          data.preferredProvider === 'groq' ||
          data.preferredProvider === 'gemini' ||
          data.preferredProvider === 'nvidia' ||
          data.preferredProvider === 'ollama'
            ? data.preferredProvider
            : 'groq',
        emailVerified,
        authMode: 'firestore',
      };
    }

    const initialProfile: UserProfile = {
      uid,
      email: fallbackEmail,
      displayName: (fallbackName || fallbackEmail.split('@')[0] || 'Student').slice(0, 80),
      studyTrack: 'Pre-Med & STEM Studies',
      role: fallbackEmail === 'sridharesri7@gmail.com' ? 'admin' : 'student',
      xp: 0,
      streakDays: 0,
      lastStudyDate: '',
      preferredProvider: 'groq',
      emailVerified,
      authMode: 'firestore',
    };

    if (emailVerified) {
      await setDoc(doc(db, 'users', uid), {
        uid,
        displayName: initialProfile.displayName,
        studyTrack: initialProfile.studyTrack,
        xp: 0,
        streakDays: 0,
        lastStudyDate: '',
        preferredProvider: 'groq',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (fallbackEmail) {
        await setDoc(doc(db, 'users', uid, 'private', 'info'), {
          uid,
          email: fallbackEmail.slice(0, 254),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    return initialProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${userPath} / ${privatePath}`);
  }
}

export async function loadFirestoreWorkspace(uid: string): Promise<WorkspaceState> {
  try {
    const [
      subSnap,
      docSnap,
      fcSnap,
      fcRevSnap,
      quizSnap,
      attemptSnap,
      convSnap,
      ragMsgSnap,
      schSnap,
      remSnap,
      logSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, 'users', uid, 'subjects'), where('ownerId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'users', uid, 'documents'), where('ownerId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'users', uid, 'flashcards'), where('ownerId', '==', uid), limit(200))),
      getDocs(query(collection(db, 'users', uid, 'flashcardReviews'), where('ownerId', '==', uid), limit(200))),
      getDocs(query(collection(db, 'users', uid, 'quizzes'), where('ownerId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'users', uid, 'quizAttempts'), where('ownerId', '==', uid), limit(80))),
      getDocs(query(collection(db, 'users', uid, 'ragConversations'), where('ownerId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'users', uid, 'ragMessages'), where('ownerId', '==', uid), limit(200))),
      getDocs(query(collection(db, 'users', uid, 'schedules'), where('ownerId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'users', uid, 'reminders'), where('ownerId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'users', uid, 'studyLogs'), where('ownerId', '==', uid), limit(100))),
    ]);

    const subjects: Subject[] = subSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        code: String(x.code),
        title: String(x.title),
        color: (x.color as Subject['color']) || 'brand',
        mastery: Number(x.mastery || 0),
        examDate: String(x.examDate || ''),
        createdAt: tsToIso(x.createdAt),
        updatedAt: tsToIso(x.updatedAt),
      };
    });

    const documents: StudyDocument[] = docSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        subjectId: String(x.subjectId),
        title: String(x.title),
        fileType: (x.fileType as StudyDocument['fileType']) || 'PDF',
        pageCount: Number(x.pageCount || 1),
        wordCount: Number(x.wordCount || 0),
        chunkCount: Number(x.chunkCount || 0),
        summary: String(x.summary || ''),
        summaryProvider: String(x.summaryProvider || ''),
        contentHash: x.contentHash ? String(x.contentHash) : undefined,
        processingStatus: (x.processingStatus as StudyDocument['processingStatus']) || 'completed',
        pipelineStage: x.pipelineStage ? (String(x.pipelineStage) as StudyDocument['pipelineStage']) : undefined,
        processingSteps: x.processingSteps as DocumentProcessingSteps | undefined,
        embeddingEngine: x.embeddingEngine ? String(x.embeddingEngine) : undefined,
        vectorStore: x.vectorStore ? String(x.vectorStore) : undefined,
        vectorDimensions: typeof x.vectorDimensions === 'number' ? x.vectorDimensions : undefined,
        createdAt: tsToIso(x.createdAt),
        updatedAt: tsToIso(x.updatedAt),
      };
    });

    const chunkResults = await Promise.all(
      documents.slice(0, 20).map((studyDoc) =>
        getDocs(
          query(
            collection(db, 'users', uid, 'documents', studyDoc.id, 'chunks'),
            where('ownerId', '==', uid),
            limit(80),
          ),
        ),
      ),
    );
    const chunks: DocumentChunk[] = chunkResults.flatMap((snap) =>
      snap.docs.map((d) => {
        const x = d.data();
        return {
          id: d.id,
          ownerId: String(x.ownerId),
          documentId: String(x.documentId),
          pageNumber: Number(x.pageNumber || 1),
          sectionTitle: x.sectionTitle ? String(x.sectionTitle) : undefined,
          chunkIndex: Number(x.chunkIndex || 0),
          text: String(x.text || ''),
          createdAt: tsToIso(x.createdAt),
        };
      }),
    );

    const flashcards: Flashcard[] = fcSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        subjectId: String(x.subjectId),
        documentId: String(x.documentId || ''),
        front: String(x.front),
        back: String(x.back),
        difficulty: (x.difficulty as Flashcard['difficulty']) || 'Medium',
        pageNumber: typeof x.pageNumber === 'number' ? x.pageNumber : undefined,
        sectionTitle: x.sectionTitle ? String(x.sectionTitle) : undefined,
        topic: x.topic ? String(x.topic) : undefined,
        reviewStatus: (x.reviewStatus as Flashcard['reviewStatus']) || 'unreviewed',
        easeFactor: Number(x.easeFactor || 2.5),
        intervalDays: Number(x.intervalDays || 0),
        repetitions: Number(x.repetitions || 0),
        nextReviewAt: String(x.nextReviewAt),
        createdAt: tsToIso(x.createdAt),
        updatedAt: tsToIso(x.updatedAt),
      };
    });

    const flashcardReviews: FlashcardReviewRecord[] = fcRevSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        flashcardId: String(x.flashcardId),
        documentId: String(x.documentId || ''),
        subjectId: String(x.subjectId),
        rating: (x.rating as FlashcardReviewRecord['rating']) || 'good',
        outcome: (x.outcome as FlashcardReviewRecord['outcome']) || 'correct',
        reviewedAt: String(x.reviewedAt || tsToIso(x.createdAt)),
      };
    });

    const quizzes: QuizRecord[] = quizSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        subjectId: String(x.subjectId),
        documentId: String(x.documentId || ''),
        title: String(x.title),
        score: Number(x.score || 0),
        totalQuestions: Number(x.totalQuestions || 1),
        status: (x.status as QuizRecord['status']) || 'in_progress',
        strongTopics: Array.isArray(x.strongTopics) ? x.strongTopics.map(String) : undefined,
        weakTopics: Array.isArray(x.weakTopics) ? x.weakTopics.map(String) : undefined,
        topicBreakdown: Array.isArray(x.topicBreakdown) ? x.topicBreakdown : undefined,
        recommendedPages: Array.isArray(x.recommendedPages) ? x.recommendedPages.map(Number) : undefined,
        recommendedFlashcardIds: Array.isArray(x.recommendedFlashcardIds) ? x.recommendedFlashcardIds.map(String) : undefined,
        questions: Array.isArray(x.questions) ? x.questions : [],
        createdAt: tsToIso(x.createdAt),
        updatedAt: tsToIso(x.updatedAt),
      };
    });

    const quizAttempts: QuizAttemptRecord[] = attemptSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        quizId: String(x.quizId),
        documentId: String(x.documentId || ''),
        subjectId: String(x.subjectId),
        title: String(x.title),
        score: Number(x.score || 0),
        totalQuestions: Number(x.totalQuestions || 1),
        percentage: Number(x.percentage || 0),
        strongTopics: Array.isArray(x.strongTopics) ? x.strongTopics.map(String) : [],
        weakTopics: Array.isArray(x.weakTopics) ? x.weakTopics.map(String) : [],
        topicBreakdown: Array.isArray(x.topicBreakdown) ? x.topicBreakdown : undefined,
        recommendedPages: Array.isArray(x.recommendedPages) ? x.recommendedPages.map(Number) : [],
        submittedAt: String(x.submittedAt || tsToIso(x.createdAt)),
      };
    });

    const ragConversations: RagConversation[] = convSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        documentId: String(x.documentId),
        title: String(x.title),
        createdAt: tsToIso(x.createdAt),
        updatedAt: tsToIso(x.updatedAt),
      };
    });

    const ragMessages: RagMessage[] = ragMsgSnap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          ownerId: String(x.ownerId),
          conversationId: String(x.conversationId),
          documentId: String(x.documentId),
          role: (x.role as RagMessage['role']) || 'assistant',
          content: String(x.content || ''),
          citations: Array.isArray(x.citations) ? x.citations : undefined,
          mode: x.mode ? (String(x.mode) as RagMessage['mode']) : undefined,
          provider: x.provider ? String(x.provider) : undefined,
          createdAt: tsToIso(x.createdAt),
        };
      })
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

    const schedules: StudyScheduleBlock[] = schSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        subjectId: String(x.subjectId),
        title: String(x.title),
        taskType: (x.taskType as StudyScheduleBlock['taskType']) || 'flashcards',
        timeSlot: String(x.timeSlot),
        durationMinutes: Number(x.durationMinutes || 20),
        completed: Boolean(x.completed),
        scheduledDate: String(x.scheduledDate),
        createdAt: tsToIso(x.createdAt),
        updatedAt: tsToIso(x.updatedAt),
      };
    });

    const reminders: StudyReminder[] = remSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        title: String(x.title),
        remindAt: String(x.remindAt),
        enabled: Boolean(x.enabled),
        createdAt: tsToIso(x.createdAt),
        updatedAt: tsToIso(x.updatedAt),
      };
    });

    const studyLogs: StudyLog[] = logSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        subjectId: String(x.subjectId),
        activityType: (x.activityType as StudyLog['activityType']) || 'flashcard',
        minutes: Number(x.minutes || 0),
        accuracy: Number(x.accuracy || 0),
        xpEarned: Number(x.xpEarned || 0),
        loggedDate: String(x.loggedDate),
        createdAt: tsToIso(x.createdAt),
      };
    });

    return {
      subjects,
      documents,
      chunks,
      flashcards,
      flashcardReviews,
      quizzes,
      quizAttempts,
      ragConversations,
      ragMessages,
      schedules,
      reminders,
      studyLogs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}`);
  }
}

export async function firestoreUpsertSubject(uid: string, subject: Subject, isNew: boolean) {
  const path = `users/${uid}/subjects/${subject.id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'users', uid, 'subjects', subject.id), {
        ownerId: uid,
        code: subject.code.slice(0, 24),
        title: subject.title.slice(0, 120),
        color: subject.color,
        mastery: Math.min(100, Math.max(0, Number(subject.mastery))),
        examDate: subject.examDate.slice(0, 20),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid, 'subjects', subject.id), {
        code: subject.code.slice(0, 24),
        title: subject.title.slice(0, 120),
        color: subject.color,
        examDate: subject.examDate.slice(0, 20),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function firestoreUpdateSubjectMastery(uid: string, subjectId: string, mastery: number) {
  const path = `users/${uid}/subjects/${subjectId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'subjects', subjectId), {
      mastery: Math.min(100, Math.max(0, Math.round(mastery))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function firestoreDeleteSubject(uid: string, subjectId: string) {
  const path = `users/${uid}/subjects/${subjectId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'subjects', subjectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function firestoreCreateDocumentWithChunks(
  uid: string,
  studyDoc: StudyDocument,
  chunks: DocumentChunk[],
) {
  const docPath = `users/${uid}/documents/${studyDoc.id}`;
  let currentPath = docPath;
  let docCreated = false;
  try {
    const validChunks = chunks
      .filter((c) => typeof c.text === 'string' && c.text.trim().length > 0)
      .slice(0, 100);

    const safeSubjectId =
      (studyDoc.subjectId || 'general').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || 'general';
    await setDoc(
      doc(db, 'users', uid, 'documents', studyDoc.id),
      stripUndefined({
        ownerId: uid,
        subjectId: safeSubjectId,
        title: (studyDoc.title.trim() || 'Untitled Document').slice(0, 160),
        fileType: studyDoc.fileType,
        pageCount: Math.min(5000, Math.max(1, Math.round(Number(studyDoc.pageCount) || 1))),
        wordCount: Math.min(5000000, Math.max(0, Math.round(Number(studyDoc.wordCount) || 0))),
        chunkCount: Math.min(500, validChunks.length),
        summary: (studyDoc.summary || '').slice(0, 12000),
        summaryProvider: (studyDoc.summaryProvider || '').slice(0, 64),
        ...(studyDoc.contentHash ? { contentHash: studyDoc.contentHash.slice(0, 128) } : {}),
        ...(studyDoc.processingStatus ? { processingStatus: studyDoc.processingStatus } : {}),
        ...(studyDoc.pipelineStage ? { pipelineStage: studyDoc.pipelineStage.slice(0, 40) } : {}),
        ...(studyDoc.processingSteps ? { processingSteps: studyDoc.processingSteps } : {}),
        ...(studyDoc.embeddingEngine ? { embeddingEngine: studyDoc.embeddingEngine.slice(0, 64) } : {}),
        ...(studyDoc.vectorStore ? { vectorStore: studyDoc.vectorStore.slice(0, 32) } : {}),
        ...(typeof studyDoc.vectorDimensions === 'number'
          ? { vectorDimensions: Math.min(4096, Math.max(0, Math.round(studyDoc.vectorDimensions))) }
          : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    docCreated = true;

    // Keep chunk batches <= 5 so security-rule exists()+get() lookups stay well under Firestore's 20-call batch limit.
    currentPath = `${docPath}/chunks`;
    for (let i = 0; i < validChunks.length; i += 5) {
      const batch = writeBatch(db);
      for (const chunk of validChunks.slice(i, i + 5)) {
        const cleanText = chunk.text.trim().slice(0, 4000);
        if (!cleanText) continue;
        const cleanSection = chunk.sectionTitle?.trim().slice(0, 120);
        batch.set(
          doc(db, 'users', uid, 'documents', studyDoc.id, 'chunks', chunk.id),
          stripUndefined({
            ownerId: uid,
            documentId: studyDoc.id,
            pageNumber: Math.min(5000, Math.max(1, Math.round(Number(chunk.pageNumber) || 1))),
            ...(cleanSection ? { sectionTitle: cleanSection } : {}),
            chunkIndex: Math.min(500, Math.max(0, Math.round(Number(chunk.chunkIndex) || 0))),
            text: cleanText,
            createdAt: serverTimestamp(),
          }),
        );
      }
      await batch.commit();
    }
  } catch (error) {
    if (docCreated && currentPath !== docPath) {
      await deleteDoc(doc(db, 'users', uid, 'documents', studyDoc.id)).catch(() => undefined);
    }
    handleFirestoreError(error, OperationType.CREATE, currentPath);
  }
}

export async function firestoreUpdateDocumentSummary(
  uid: string,
  documentId: string,
  summary: string,
  summaryProvider: string,
) {
  const path = `users/${uid}/documents/${documentId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'documents', documentId), {
      summary: summary.slice(0, 12000),
      summaryProvider: summaryProvider.slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function firestoreUpdateDocumentProcessing(
  uid: string,
  documentId: string,
  patch: {
    processingStatus: StudyDocument['processingStatus'];
    pipelineStage?: StudyDocument['pipelineStage'];
    processingSteps: DocumentProcessingSteps;
    embeddingEngine?: string;
    vectorStore?: string;
    vectorDimensions?: number;
  },
) {
  const path = `users/${uid}/documents/${documentId}`;
  try {
    await updateDoc(
      doc(db, 'users', uid, 'documents', documentId),
      stripUndefined({
        processingStatus: patch.processingStatus,
        ...(patch.pipelineStage ? { pipelineStage: patch.pipelineStage.slice(0, 40) } : {}),
        processingSteps: patch.processingSteps,
        ...(patch.embeddingEngine ? { embeddingEngine: patch.embeddingEngine.slice(0, 64) } : {}),
        ...(patch.vectorStore ? { vectorStore: patch.vectorStore.slice(0, 32) } : {}),
        ...(typeof patch.vectorDimensions === 'number'
          ? { vectorDimensions: Math.min(4096, Math.max(0, Math.round(patch.vectorDimensions))) }
          : {}),
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function firestoreDeleteDocument(
  uid: string,
  documentId: string,
  chunkIds: string[],
  related?: {
    flashcardIds?: string[];
    flashcardReviewIds?: string[];
    quizIds?: string[];
    quizAttemptIds?: string[];
    ragMessageIds?: string[];
    ragConversationIds?: string[];
  },
) {
  const path = `users/${uid}/documents/${documentId}`;
  try {
    for (let i = 0; i < chunkIds.length; i += 20) {
      const batch = writeBatch(db);
      for (const chunkId of chunkIds.slice(i, i + 20)) {
        batch.delete(doc(db, 'users', uid, 'documents', documentId, 'chunks', chunkId));
      }
      await batch.commit();
    }
    const extraDeletes = [
      ...(related?.flashcardIds || []).map((id) => doc(db, 'users', uid, 'flashcards', id)),
      ...(related?.flashcardReviewIds || []).map((id) => doc(db, 'users', uid, 'flashcardReviews', id)),
      ...(related?.quizIds || []).map((id) => doc(db, 'users', uid, 'quizzes', id)),
      ...(related?.quizAttemptIds || []).map((id) => doc(db, 'users', uid, 'quizAttempts', id)),
      ...(related?.ragMessageIds || []).map((id) => doc(db, 'users', uid, 'ragMessages', id)),
      ...(related?.ragConversationIds || []).map((id) => doc(db, 'users', uid, 'ragConversations', id)),
    ];
    for (let i = 0; i < extraDeletes.length; i += 20) {
      const batch = writeBatch(db);
      for (const ref of extraDeletes.slice(i, i + 20)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
    await deleteDoc(doc(db, 'users', uid, 'documents', documentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function firestoreCreateFlashcards(uid: string, cards: Flashcard[]) {
  const path = `users/${uid}/flashcards`;
  try {
    const bounded = cards.slice(0, 40);
    // Keep flashcard batches <= 8 so exists(subject) rule checks stay well under Firestore's 20-call batch limit.
    for (let i = 0; i < bounded.length; i += 8) {
      const batch = writeBatch(db);
      for (const card of bounded.slice(i, i + 8)) {
        batch.set(
          doc(db, 'users', uid, 'flashcards', card.id),
          stripUndefined({
            ownerId: uid,
            subjectId: (card.subjectId || 'general').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || 'general',
            documentId: (card.documentId || '').slice(0, 128),
            front: (card.front.trim() || 'Study Question').slice(0, 1000),
            back: (card.back.trim() || 'Study Answer').slice(0, 2000),
            difficulty: card.difficulty || 'Medium',
            pageNumber: Math.min(5000, Math.max(1, Math.round(Number(card.pageNumber) || 1))),
            ...(card.sectionTitle?.trim() ? { sectionTitle: card.sectionTitle.trim().slice(0, 120) } : {}),
            ...(card.topic?.trim() ? { topic: card.topic.trim().slice(0, 120) } : {}),
            reviewStatus: card.reviewStatus || 'unreviewed',
            easeFactor: Math.min(5.0, Math.max(1.3, Number(card.easeFactor) || 2.5)),
            intervalDays: Math.min(3650, Math.max(0, Number(card.intervalDays) || 0)),
            repetitions: Math.min(10000, Math.max(0, Math.round(Number(card.repetitions) || 0))),
            nextReviewAt: (card.nextReviewAt || new Date().toISOString()).slice(0, 40),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function firestoreUpdateFlashcardSm2(uid: string, card: Flashcard) {
  const path = `users/${uid}/flashcards/${card.id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'flashcards', card.id), {
      easeFactor: Math.min(5.0, Math.max(1.3, Number(card.easeFactor) || 2.5)),
      intervalDays: Math.min(3650, Math.max(0, Number(card.intervalDays) || 0)),
      repetitions: Math.min(10000, Math.max(0, Math.round(Number(card.repetitions) || 0))),
      nextReviewAt: (card.nextReviewAt || new Date().toISOString()).slice(0, 40),
      reviewStatus: card.reviewStatus || 'unreviewed',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function firestoreEditFlashcard(uid: string, card: Flashcard) {
  const path = `users/${uid}/flashcards/${card.id}`;
  try {
    await updateDoc(
      doc(db, 'users', uid, 'flashcards', card.id),
      stripUndefined({
        front: (card.front.trim() || 'Study Question').slice(0, 1000),
        back: (card.back.trim() || 'Study Answer').slice(0, 2000),
        difficulty: card.difficulty || 'Medium',
        ...(card.topic?.trim() ? { topic: card.topic.trim().slice(0, 120) } : {}),
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function firestoreDeleteFlashcard(uid: string, flashcardId: string) {
  const path = `users/${uid}/flashcards/${flashcardId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'flashcards', flashcardId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function firestoreAddFlashcardReview(uid: string, review: FlashcardReviewRecord) {
  const path = `users/${uid}/flashcardReviews/${review.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'flashcardReviews', review.id), {
      ownerId: uid,
      flashcardId: review.flashcardId,
      documentId: review.documentId.slice(0, 128),
      subjectId: review.subjectId,
      rating: review.rating,
      outcome: review.outcome,
      reviewedAt: review.reviewedAt.slice(0, 40),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function firestoreCreateQuiz(uid: string, quiz: QuizRecord) {
  const path = `users/${uid}/quizzes/${quiz.id}`;
  try {
    const boundedQuestions = quiz.questions.slice(0, 30);
    await setDoc(
      doc(db, 'users', uid, 'quizzes', quiz.id),
      stripUndefined({
        ownerId: uid,
        subjectId: quiz.subjectId,
        documentId: (quiz.documentId || '').slice(0, 128),
        title: (quiz.title.trim() || 'Practice Quiz').slice(0, 160),
        score: Math.min(30, Math.max(0, Math.round(Number(quiz.score) || 0))),
        totalQuestions: Math.min(30, Math.max(1, boundedQuestions.length)),
        status: quiz.status,
        questions: boundedQuestions,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function firestoreCompleteQuiz(uid: string, quiz: QuizRecord) {
  const path = `users/${uid}/quizzes/${quiz.id}`;
  try {
    await updateDoc(
      doc(db, 'users', uid, 'quizzes', quiz.id),
      stripUndefined({
        score: Math.min(30, Math.max(0, Math.round(Number(quiz.score) || 0))),
        status: quiz.status,
        ...(quiz.strongTopics ? { strongTopics: quiz.strongTopics.slice(0, 30) } : {}),
        ...(quiz.weakTopics ? { weakTopics: quiz.weakTopics.slice(0, 30) } : {}),
        ...(quiz.topicBreakdown ? { topicBreakdown: quiz.topicBreakdown.slice(0, 30) } : {}),
        ...(quiz.recommendedPages ? { recommendedPages: quiz.recommendedPages.slice(0, 50) } : {}),
        ...(quiz.recommendedFlashcardIds ? { recommendedFlashcardIds: quiz.recommendedFlashcardIds.slice(0, 30) } : {}),
        questions: quiz.questions.slice(0, 30),
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function firestoreAddQuizAttempt(uid: string, attempt: QuizAttemptRecord) {
  const path = `users/${uid}/quizAttempts/${attempt.id}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'quizAttempts', attempt.id),
      stripUndefined({
        ownerId: uid,
        quizId: attempt.quizId,
        documentId: attempt.documentId.slice(0, 128),
        subjectId: (attempt.subjectId || 'general').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || 'general',
        title: (attempt.title.trim() || 'Practice Quiz').slice(0, 160),
        score: Math.min(30, Math.max(0, Math.round(Number(attempt.score) || 0))),
        totalQuestions: Math.min(30, Math.max(1, Math.round(Number(attempt.totalQuestions) || 1))),
        percentage: Math.min(100, Math.max(0, Number(attempt.percentage) || 0)),
        ...(attempt.strongTopics ? { strongTopics: attempt.strongTopics.slice(0, 30) } : {}),
        weakTopics: (attempt.weakTopics || []).slice(0, 30),
        ...(attempt.topicBreakdown ? { topicBreakdown: attempt.topicBreakdown.slice(0, 30) } : {}),
        recommendedPages: (attempt.recommendedPages || []).slice(0, 50),
        submittedAt: (attempt.submittedAt || new Date().toISOString()).slice(0, 40),
        createdAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function firestoreSaveRagConversation(uid: string, conv: RagConversation) {
  const path = `users/${uid}/ragConversations/${conv.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'ragConversations', conv.id), {
      ownerId: uid,
      documentId: conv.documentId,
      title: (conv.title.trim() || 'Document Q&A').slice(0, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function firestoreAddRagMessage(uid: string, msg: RagMessage) {
  const path = `users/${uid}/ragMessages/${msg.id}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'ragMessages', msg.id),
      stripUndefined({
        ownerId: uid,
        conversationId: msg.conversationId || '',
        documentId: msg.documentId || '',
        role: msg.role,
        content: (msg.content.trim() || 'No response content.').slice(0, 8000),
        ...(msg.citations ? { citations: msg.citations.slice(0, 10) } : {}),
        ...(msg.mode ? { mode: msg.mode.slice(0, 32) } : {}),
        ...(msg.provider ? { provider: msg.provider.slice(0, 64) } : {}),
        createdAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function firestoreClearRagMessages(uid: string, messageIds: string[]) {
  const path = `users/${uid}/ragMessages`;
  try {
    for (let i = 0; i < messageIds.length; i += 20) {
      const batch = writeBatch(db);
      for (const id of messageIds.slice(i, i + 20)) {
        batch.delete(doc(db, 'users', uid, 'ragMessages', id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function firestoreSaveScheduleBlock(uid: string, block: StudyScheduleBlock, isNew: boolean) {
  const path = `users/${uid}/schedules/${block.id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'users', uid, 'schedules', block.id), {
        ownerId: uid,
        subjectId: block.subjectId,
        title: block.title.slice(0, 140),
        taskType: block.taskType,
        timeSlot: block.timeSlot.slice(0, 24),
        durationMinutes: Math.max(5, Math.min(360, block.durationMinutes)),
        completed: block.completed,
        scheduledDate: block.scheduledDate.slice(0, 20),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid, 'schedules', block.id), {
        completed: block.completed,
        timeSlot: block.timeSlot.slice(0, 24),
        durationMinutes: Math.max(5, Math.min(360, block.durationMinutes)),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function firestoreSaveReminder(uid: string, reminder: StudyReminder, isNew: boolean) {
  const path = `users/${uid}/reminders/${reminder.id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'users', uid, 'reminders', reminder.id), {
        ownerId: uid,
        title: reminder.title.slice(0, 140),
        remindAt: reminder.remindAt.slice(0, 40),
        enabled: reminder.enabled,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid, 'reminders', reminder.id), {
        title: reminder.title.slice(0, 140),
        remindAt: reminder.remindAt.slice(0, 40),
        enabled: reminder.enabled,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function firestoreDeleteReminder(uid: string, reminderId: string) {
  const path = `users/${uid}/reminders/${reminderId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'reminders', reminderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function firestoreAddStudyLogAndXp(
  uid: string,
  log: StudyLog,
  xp: number,
  streakDays: number,
  lastStudyDate: string,
) {
  const logPath = `users/${uid}/studyLogs/${log.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'studyLogs', log.id), {
      ownerId: uid,
      subjectId: log.subjectId,
      activityType: log.activityType,
      minutes: Math.max(0, Math.min(600, log.minutes)),
      accuracy: Math.max(0, Math.min(100, log.accuracy)),
      xpEarned: Math.max(0, Math.min(500, log.xpEarned)),
      loggedDate: log.loggedDate.slice(0, 20),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid), {
      xp: Math.min(10000000, Math.max(0, Math.round(xp))),
      streakDays: Math.min(36500, Math.max(0, Math.round(streakDays))),
      lastStudyDate: lastStudyDate.slice(0, 20),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, logPath);
  }
}

export async function firestoreUpdatePreferredProvider(
  uid: string,
  preferredProvider: FreeProviderId,
  displayName: string,
  studyTrack: string,
) {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: displayName.slice(0, 80),
      studyTrack: studyTrack.slice(0, 120),
      preferredProvider,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Local JSON Storage HTTP Fallback Client (token held in JS memory only)
export async function syncLocalWorkspaceToServer(
  token: string,
  workspace: WorkspaceState,
  profilePatch?: Partial<
    Pick<UserProfile, 'displayName' | 'studyTrack' | 'xp' | 'streakDays' | 'lastStudyDate' | 'preferredProvider'>
  >,
): Promise<void> {
  const resp = await fetch('/api/local/workspace', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ workspace, profilePatch }),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data.error || 'Failed to save workspace to local JSON storage.');
  }
}
