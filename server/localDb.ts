import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface LocalUserRecord {
  uid: string;
  email: string;
  displayName: string;
  studyTrack: string;
  role: 'student' | 'admin';
  passwordHash: string;
  salt: string;
  xp: number;
  streakDays: number;
  lastStudyDate: string;
  preferredProvider: 'groq' | 'gemini' | 'nvidia' | 'ollama';
  createdAt: string;
  updatedAt: string;
}

export interface LocalWorkspaceData {
  subjects: Record<string, unknown>[];
  documents: Record<string, unknown>[];
  chunks: Record<string, unknown>[];
  flashcards: Record<string, unknown>[];
  flashcardReviews: Record<string, unknown>[];
  quizzes: Record<string, unknown>[];
  quizAttempts: Record<string, unknown>[];
  ragConversations: Record<string, unknown>[];
  ragMessages: Record<string, unknown>[];
  schedules: Record<string, unknown>[];
  reminders: Record<string, unknown>[];
  studyLogs: Record<string, unknown>[];
}

export interface ServerQuizAnswerKeyItem {
  questionIndex: number;
  questionType: 'MCQ' | 'True/False' | 'Short Answer' | 'Descriptive';
  difficulty: 'Easy' | 'Medium' | 'Hard';
  topic: string;
  prompt: string;
  options: string[];
  correctIndex?: number;
  correctAnswer: string;
  explanation: string;
  pageNumber: number;
  sectionTitle?: string;
}

export interface ServerQuizAnswerKeyRecord {
  quizId: string;
  ownerId: string;
  subjectId: string;
  documentId: string;
  title: string;
  questions: ServerQuizAnswerKeyItem[];
  createdAt: string;
  submitted?: boolean;
  submittedAt?: string;
  lastResult?: Record<string, unknown>;
}

interface LocalDbSchema {
  users: Record<string, LocalUserRecord>;
  workspaces: Record<string, LocalWorkspaceData>;
  quizAnswerKeys: Record<string, ServerQuizAnswerKeyRecord>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'studyai-local.json');

// In-memory Bearer session store (never written to disk or client localStorage)
const activeSessions = new Map<string, { uid: string; expiresAt: number }>();

function ensureDbFile(): LocalDbSchema {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const empty: LocalDbSchema = { users: {}, workspaces: {}, quizAnswerKeys: {} };
    fs.writeFileSync(DB_FILE, JSON.stringify(empty, null, 2), 'utf-8');
    return empty;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<LocalDbSchema>;
    return {
      users: parsed.users ?? {},
      workspaces: parsed.workspaces ?? {},
      quizAnswerKeys: parsed.quizAnswerKeys ?? {},
    };
  } catch {
    return { users: {}, workspaces: {}, quizAnswerKeys: {} };
  }
}

function saveDb(db: LocalDbSchema): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function createEmptyWorkspace(): LocalWorkspaceData {
  return {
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
}

export function sanitizeUser(user: LocalUserRecord) {
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    studyTrack: user.studyTrack,
    role: user.role,
    xp: user.xp,
    streakDays: user.streakDays,
    lastStudyDate: user.lastStudyDate,
    preferredProvider: user.preferredProvider,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function registerLocalUser(params: {
  email: string;
  password: string;
  displayName: string;
  studyTrack?: string;
}): { token: string; user: ReturnType<typeof sanitizeUser> } {
  const db = ensureDbFile();
  const normalizedEmail = params.email.trim().toLowerCase();
  const existing = Object.values(db.users).find((u) => u.email === normalizedEmail);
  if (existing) {
    throw new Error('ACCOUNT_EXISTS');
  }

  const isFirstUser = Object.keys(db.users).length === 0;
  const uid = `local_${crypto.randomBytes(8).toString('hex')}`;
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(params.password, salt);
  const now = new Date().toISOString();

  const user: LocalUserRecord = {
    uid,
    email: normalizedEmail,
    displayName: params.displayName.trim().slice(0, 80),
    studyTrack: (params.studyTrack || 'General Studies').trim().slice(0, 120),
    role: isFirstUser ? 'admin' : 'student',
    passwordHash,
    salt,
    xp: 0,
    streakDays: 0,
    lastStudyDate: '',
    preferredProvider: 'groq',
    createdAt: now,
    updatedAt: now,
  };

  db.users[uid] = user;
  db.workspaces[uid] = createEmptyWorkspace();
  saveDb(db);

  const token = issueSessionToken(uid);
  return { token, user: sanitizeUser(user) };
}

export function loginLocalUser(email: string, password: string): { token: string; user: ReturnType<typeof sanitizeUser> } {
  const db = ensureDbFile();
  const normalizedEmail = email.trim().toLowerCase();
  const user = Object.values(db.users).find((u) => u.email === normalizedEmail);
  if (!user) {
    throw new Error('INVALID_CREDENTIALS');
  }

  const candidateHash = hashPassword(password, user.salt);
  const valid = crypto.timingSafeEqual(Buffer.from(candidateHash, 'hex'), Buffer.from(user.passwordHash, 'hex'));
  if (!valid) {
    throw new Error('INVALID_CREDENTIALS');
  }

  const token = issueSessionToken(user.uid);
  return { token, user: sanitizeUser(user) };
}

export function issueSessionToken(uid: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, {
    uid,
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 7,
  });
  return token;
}

export function verifySessionToken(token: string | undefined): LocalUserRecord | null {
  if (!token) return null;
  const session = activeSessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    return null;
  }
  const db = ensureDbFile();
  return db.users[session.uid] ?? null;
}

export function revokeSessionToken(token: string | undefined): void {
  if (token) activeSessions.delete(token);
}

export function getLocalWorkspace(uid: string): LocalWorkspaceData {
  const db = ensureDbFile();
  if (!db.workspaces[uid]) {
    db.workspaces[uid] = createEmptyWorkspace();
    saveDb(db);
  }
  return db.workspaces[uid];
}

export function saveLocalWorkspace(
  uid: string,
  workspace: Partial<LocalWorkspaceData>,
  profilePatch?: Partial<Pick<LocalUserRecord, 'displayName' | 'studyTrack' | 'xp' | 'streakDays' | 'lastStudyDate' | 'preferredProvider'>>,
): { user: ReturnType<typeof sanitizeUser>; workspace: LocalWorkspaceData } {
  const db = ensureDbFile();
  const user = db.users[uid];
  if (!user) {
    throw new Error('USER_NOT_FOUND');
  }

  const current = db.workspaces[uid] ?? createEmptyWorkspace();
  const updated: LocalWorkspaceData = {
    subjects: Array.isArray(workspace.subjects) ? workspace.subjects : current.subjects,
    documents: Array.isArray(workspace.documents) ? workspace.documents : current.documents,
    chunks: Array.isArray(workspace.chunks) ? workspace.chunks : current.chunks,
    flashcards: Array.isArray(workspace.flashcards) ? workspace.flashcards : current.flashcards,
    flashcardReviews: Array.isArray(workspace.flashcardReviews) ? workspace.flashcardReviews : (current.flashcardReviews || []),
    quizzes: Array.isArray(workspace.quizzes) ? workspace.quizzes : current.quizzes,
    quizAttempts: Array.isArray(workspace.quizAttempts) ? workspace.quizAttempts : (current.quizAttempts || []),
    ragConversations: Array.isArray(workspace.ragConversations) ? workspace.ragConversations : (current.ragConversations || []),
    ragMessages: Array.isArray(workspace.ragMessages) ? workspace.ragMessages : (current.ragMessages || []),
    schedules: Array.isArray(workspace.schedules) ? workspace.schedules : current.schedules,
    reminders: Array.isArray(workspace.reminders) ? workspace.reminders : current.reminders,
    studyLogs: Array.isArray(workspace.studyLogs) ? workspace.studyLogs : current.studyLogs,
  };
  db.workspaces[uid] = updated;

  if (profilePatch) {
    if (typeof profilePatch.displayName === 'string') user.displayName = profilePatch.displayName.slice(0, 80);
    if (typeof profilePatch.studyTrack === 'string') user.studyTrack = profilePatch.studyTrack.slice(0, 120);
    if (typeof profilePatch.xp === 'number') user.xp = Math.max(0, Math.floor(profilePatch.xp));
    if (typeof profilePatch.streakDays === 'number') user.streakDays = Math.max(0, Math.floor(profilePatch.streakDays));
    if (typeof profilePatch.lastStudyDate === 'string') user.lastStudyDate = profilePatch.lastStudyDate.slice(0, 20);
    if (profilePatch.preferredProvider && ['groq', 'gemini', 'nvidia', 'ollama'].includes(profilePatch.preferredProvider)) {
      user.preferredProvider = profilePatch.preferredProvider;
    }
    user.updatedAt = new Date().toISOString();
  }

  saveDb(db);
  return { user: sanitizeUser(user), workspace: updated };
}

export function saveServerQuizAnswerKey(record: ServerQuizAnswerKeyRecord): void {
  const db = ensureDbFile();
  db.quizAnswerKeys[record.quizId] = record;
  saveDb(db);
}

export function getServerQuizAnswerKey(quizId: string, ownerId: string): ServerQuizAnswerKeyRecord | null {
  const db = ensureDbFile();
  const rec = db.quizAnswerKeys[quizId];
  if (!rec || rec.ownerId !== ownerId) return null;
  return rec;
}

export function markServerQuizSubmitted(
  quizId: string,
  ownerId: string,
  submittedAt: string,
  lastResult: Record<string, unknown>,
): boolean {
  const db = ensureDbFile();
  const rec = db.quizAnswerKeys[quizId];
  if (!rec || rec.ownerId !== ownerId || rec.submitted) return false;
  rec.submitted = true;
  rec.submittedAt = submittedAt;
  rec.lastResult = lastResult;
  saveDb(db);
  return true;
}

export function deleteServerQuizAnswerKeysByDocument(ownerId: string, documentId: string): void {
  const db = ensureDbFile();
  let changed = false;
  for (const [quizId, rec] of Object.entries(db.quizAnswerKeys)) {
    if (rec.ownerId === ownerId && rec.documentId === documentId) {
      delete db.quizAnswerKeys[quizId];
      changed = true;
    }
  }
  if (changed) saveDb(db);
}

export function mutateUserWorkspace(
  uid: string,
  mutator: (ws: LocalWorkspaceData) => LocalWorkspaceData,
): LocalWorkspaceData {
  const db = ensureDbFile();
  const current = db.workspaces[uid] ?? createEmptyWorkspace();
  const next = mutator({
    subjects: current.subjects || [],
    documents: current.documents || [],
    chunks: current.chunks || [],
    flashcards: current.flashcards || [],
    flashcardReviews: current.flashcardReviews || [],
    quizzes: current.quizzes || [],
    quizAttempts: current.quizAttempts || [],
    ragConversations: current.ragConversations || [],
    ragMessages: current.ragMessages || [],
    schedules: current.schedules || [],
    reminders: current.reminders || [],
    studyLogs: current.studyLogs || [],
  });
  db.workspaces[uid] = next;
  saveDb(db);
  return next;
}

export function getLocalUserCount(): number {
  const db = ensureDbFile();
  return Object.keys(db.users).length;
}
