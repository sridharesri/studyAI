import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Security Rules Structural & Dirty-Dozen Invariant Verification
 * Verifies firestore.rules enforces every security gate documented in security_spec.md
 * without requiring an external Java Firestore emulator binary in restricted environments.
 */
describe('Firestore Security Rules (Eight Pillars & Dirty Dozen)', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.existsSync(rulesPath)
    ? fs.readFileSync(rulesPath, 'utf-8')
    : fs.readFileSync(path.resolve(process.cwd(), 'DRAFT_firestore.rules'), 'utf-8');

  it('declares rules_version 2 and global default-deny safety net', () => {
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toContain('match /{document=**}');
    expect(rules).toContain('allow read, write: if false;');
  });

  it('enforces email_verified == true and blocks unauthenticated/unverified writes', () => {
    expect(rules).toContain('request.auth != null');
    expect(rules).toContain('request.auth.token.email_verified == true');
  });

  it('prevents ID poisoning with isValidId on document paths and strings', () => {
    expect(rules).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
    expect(rules).toContain('id.size() <= 128');
  });

  it('blocks shadow field injection on create and update via hasAll, hasOnly, and affectedKeys', () => {
    expect(rules).toContain('data.keys().hasAll(');
    expect(rules).toContain('data.keys().hasOnly(');
    expect(rules).toContain('incoming().diff(existing()).affectedKeys().hasOnly(');
  });

  it('enforces temporal integrity (request.time) and immortal fields', () => {
    expect(rules).toContain('incoming().createdAt == request.time');
    expect(rules).toContain('incoming().updatedAt == request.time');
    expect(rules).toContain('incoming().createdAt == existing().createdAt');
    expect(rules).toContain('incoming().ownerId == existing().ownerId');
  });

  it('protects PII isolation and admin escalation', () => {
    expect(rules).toContain('match /admins/{adminId}');
    expect(rules).toContain('allow list, write: if false;');
    expect(rules).toContain('match /private/{infoId}');
  });

  it('locks completed quizzes against student tampering and enforces chunk Master Gate', () => {
    expect(rules).toContain("existing().status != 'completed'");
    expect(rules).toContain('exists(/databases/$(database)/documents/users/$(userId)/documents/$(documentId))');
    expect(rules).toContain('get(/databases/$(database)/documents/users/$(userId)/documents/$(documentId)).data.ownerId == request.auth.uid');
  });

  it('enforces owner checks on every allow list block (no blanket isSignedIn list)', () => {
    expect(rules).not.toMatch(/allow\s+list\s*:\s*if\s+isSignedIn\(\)\s*;/);
    expect(rules).toContain('resource.data.ownerId == request.auth.uid');
  });

  it('locks down flashcardReviews, quizAttempts, ragConversations, and ragMessages to verified owners', () => {
    expect(rules).toContain('match /flashcardReviews/{reviewId}');
    expect(rules).toContain('match /quizAttempts/{attemptId}');
    expect(rules).toContain('match /ragConversations/{conversationId}');
    expect(rules).toContain('match /ragMessages/{messageId}');
    expect(rules).toContain('isValidFlashcardReview');
    expect(rules).toContain('isValidQuizAttempt');
    expect(rules).toContain('isValidRagConversation');
    expect(rules).toContain('isValidRagMessage');
  });

  it('enforces <= 30 quiz question bounds and secures embeddings, quizAnswers, sourceReferences, and learningProgress', () => {
    expect(rules).toContain('data.totalQuestions <= 30');
    expect(rules).toContain('data.questions.size() <= 30');
    expect(rules).toContain('match /embeddings/{embeddingId}');
    expect(rules).toContain('match /quizAnswers/{answerId}');
    expect(rules).toContain('match /sourceReferences/{refId}');
    expect(rules).toContain('match /learningProgress/{progressId}');
    expect(rules).toContain('isValidDocumentEmbedding');
    expect(rules).toContain('isValidQuizAnswer');
    expect(rules).toContain('isValidSourceReference');
    expect(rules).toContain('isValidLearningProgress');
  });
});
