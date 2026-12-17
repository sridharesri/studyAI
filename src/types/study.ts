export type FreeProviderId = 'groq' | 'gemini' | 'nvidia' | 'ollama';

export type NavTab =
  | 'dashboard'
  | 'documents'
  | 'flashcards'
  | 'schedule'
  | 'analytics'
  | 'admin';

export type StorageBackend = 'firestore' | 'local';

export type DifficultyLevel = 'Easy' | 'Medium' | 'Hard';

export type QuizQuestionType = 'MCQ' | 'True/False' | 'Short Answer' | 'Descriptive';

export type ProcessingStepStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'requires_key'
  | 'rate_limited'
  | 'failed';

export type DocumentPipelineStage =
  | 'Uploaded'
  | 'Extracting'
  | 'Chunking'
  | 'Embedding'
  | 'Indexing'
  | 'Generating Learning Content'
  | 'Completed'
  | 'Failed';

export interface DocumentProcessingStep {
  status: ProcessingStepStatus;
  message: string;
  instructions?: string;
}

export interface DocumentProcessingSteps {
  extraction: DocumentProcessingStep;
  embeddings: DocumentProcessingStep;
  rag?: DocumentProcessingStep;
  flashcards: DocumentProcessingStep;
  questions: DocumentProcessingStep;
}

export interface TopicPerformance {
  topic: string;
  correct: number;
  total: number;
  accuracy: number;
  status: 'strong' | 'developing' | 'weak';
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  studyTrack: string;
  role: 'student' | 'admin';
  xp: number;
  streakDays: number;
  lastStudyDate: string;
  preferredProvider: FreeProviderId;
  emailVerified: boolean;
  authMode: StorageBackend;
}

export interface Subject {
  id: string;
  ownerId: string;
  code: string;
  title: string;
  color: 'brand' | 'violet' | 'teal' | 'amber';
  mastery: number;
  examDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudyDocument {
  id: string;
  ownerId: string;
  subjectId: string;
  title: string;
  fileType: 'PDF' | 'DOCX' | 'TXT' | 'NOTES';
  pageCount: number;
  wordCount: number;
  chunkCount: number;
  summary: string;
  summaryProvider: string;
  contentHash?: string;
  processingStatus?: 'processing' | 'completed' | 'partial' | 'failed';
  pipelineStage?: DocumentPipelineStage;
  processingSteps?: DocumentProcessingSteps;
  embeddingEngine?: string;
  vectorStore?: string;
  vectorDimensions?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentChunk {
  id: string;
  ownerId: string;
  documentId: string;
  pageNumber: number;
  sectionTitle?: string;
  chunkIndex: number;
  text: string;
  createdAt: string;
}

export interface Flashcard {
  id: string;
  ownerId: string;
  subjectId: string;
  documentId: string;
  front: string;
  back: string;
  difficulty?: DifficultyLevel;
  pageNumber?: number;
  sectionTitle?: string;
  topic?: string;
  reviewStatus?: 'unreviewed' | 'correct' | 'incorrect';
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface FlashcardReviewRecord {
  id: string;
  ownerId: string;
  flashcardId: string;
  documentId: string;
  subjectId: string;
  rating: 'again' | 'hard' | 'good' | 'easy';
  outcome: 'correct' | 'incorrect';
  reviewedAt: string;
}

export interface QuizQuestion {
  questionIndex?: number;
  questionType?: QuizQuestionType;
  difficulty?: DifficultyLevel;
  topic?: string;
  prompt: string;
  options: string[];
  correctIndex?: number;
  correctAnswer?: string;
  explanation?: string;
  pageNumber: number;
  sectionTitle?: string;
  selectedIndex?: number;
  textAnswer?: string;
  studentAnswer?: string;
  isCorrect?: boolean;
}

export interface QuizRecord {
  id: string;
  ownerId: string;
  subjectId: string;
  documentId: string;
  title: string;
  score: number;
  totalQuestions: number;
  status: 'in_progress' | 'completed';
  strongTopics?: string[];
  weakTopics?: string[];
  topicBreakdown?: TopicPerformance[];
  recommendedPages?: number[];
  recommendedFlashcardIds?: string[];
  questions: QuizQuestion[];
  createdAt: string;
  updatedAt: string;
}

export interface QuizAttemptRecord {
  id: string;
  ownerId: string;
  quizId: string;
  documentId: string;
  subjectId: string;
  title: string;
  score: number;
  totalQuestions: number;
  percentage: number;
  strongTopics?: string[];
  weakTopics: string[];
  topicBreakdown?: TopicPerformance[];
  recommendedPages: number[];
  submittedAt: string;
}

export interface StudyScheduleBlock {
  id: string;
  ownerId: string;
  subjectId: string;
  title: string;
  taskType: 'flashcards' | 'quiz' | 'summary' | 'rag';
  timeSlot: string;
  durationMinutes: number;
  completed: boolean;
  scheduledDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudyReminder {
  id: string;
  ownerId: string;
  title: string;
  remindAt: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudyLog {
  id: string;
  ownerId: string;
  subjectId: string;
  activityType: 'flashcard' | 'quiz' | 'summary' | 'rag';
  minutes: number;
  accuracy: number;
  xpEarned: number;
  loggedDate: string;
  createdAt: string;
}

export interface RagCitation {
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  sectionTitle?: string;
  score: number;
  excerpt: string;
}

export interface RagConversation {
  id: string;
  ownerId: string;
  documentId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface RagMessage {
  id: string;
  ownerId?: string;
  conversationId?: string;
  documentId?: string;
  role: 'student' | 'assistant' | 'error';
  content: string;
  citations?: RagCitation[];
  mode?: 'ai' | 'local-extractive' | 'grounded-guard';
  provider?: string;
  model?: string;
  latencyMs?: number;
  instructions?: string;
  providerNotice?: {
    code?: string;
    message: string;
    instructions?: string;
  };
  createdAt?: string;
}

export interface ProviderInfo {
  id: FreeProviderId;
  name: string;
  model: string;
  configured: boolean;
  endpoint?: string;
  rpmUsed: number;
  rpmLimit: number;
  dailyRequests: number;
  lastError: string | null;
  lastLatencyMs: number | null;
  lastTestedAt: string | null;
  limitSummary: string;
  setupInstructions: string;
}

export interface ProviderStatusResponse {
  activeProvider: FreeProviderId;
  localExtractiveReady?: boolean;
  zeroBillingPolicy: {
    autoUpgradeToPaid: boolean;
    silentPaidFallback: boolean;
    paidOpenAiBlocked: boolean;
    keysStoredServerSideOnly: boolean;
  };
  providers: Record<FreeProviderId, ProviderInfo>;
}

export interface WorkspaceState {
  subjects: Subject[];
  documents: StudyDocument[];
  chunks: DocumentChunk[];
  flashcards: Flashcard[];
  flashcardReviews: FlashcardReviewRecord[];
  quizzes: QuizRecord[];
  quizAttempts: QuizAttemptRecord[];
  ragConversations: RagConversation[];
  ragMessages: RagMessage[];
  schedules: StudyScheduleBlock[];
  reminders: StudyReminder[];
  studyLogs: StudyLog[];
}
