# StudyAI Security Specification & Threat Model

## 1. Data Invariants
1. **Owner Isolation**: Every user document, subject, study document, document chunk, flashcard, flashcard review, quiz, quiz attempt, RAG conversation/message, schedule block, reminder, and study log belongs strictly to a single authenticated and email-verified user (`request.auth.uid`), matching both the path `{userId}` and the payload `ownerId` / `uid`. Backend API endpoints verify Bearer tokens (`localToken` or Firebase RS256 ID token) and isolate local vector storage to `data/vectors/<uid>.json`.
2. **PII Isolation**: Student email addresses are stored exclusively in `/users/{userId}/private/info` and are readable/writable only by the verified owner or verified admin (`sridharesri7@gmail.com`).
3. **Referential Integrity**: Child records (`DocumentChunk`, `FlashcardReview`, `RagConversation`, `RagMessage`) require an existing parent document owned by the same user (`exists` + `get` Master Gate).
4. **Immutable Audit & Terminal Locking**:
   - `createdAt` and `ownerId` / `uid` are immutable after document creation.
   - `StudyLog`, `FlashcardReview`, `QuizAttempt`, and `RagMessage` records are append-only (`allow update: if false`).
   - `QuizRecord` transitions from `in_progress` to `completed`; once `completed`, students cannot mutate scores or answers. Blind quizzes withhold correct answers from the client until `POST /api/quizzes/:quizId/submit` grades them server-side.
5. **Temporal Integrity & Bounded Payloads**: `createdAt` and `updatedAt` must equal `request.time` on create/update. Every string and array field has strict upper length bounds to prevent resource exhaustion.
6. **Privilege Escalation & Prompt Injection Prevention**: Clients cannot write to `/admins/{userId}` or inject arbitrary shadow fields (`hasAll` + `hasOnly` + `affectedKeys().hasOnly()`). Extracted document passages are treated as untrusted data, sanitized, and delimited with `<document_passage>` tags before LLM prompting.

## 2. The "Dirty Dozen" Adversarial Payloads
Every payload below MUST result in `PERMISSION_DENIED` (or HTTP `401`/`404` on backend):
1. **Unauthenticated Create / API Access**: Creating `/users/u1/subjects/sub1` with `request.auth == null` or calling `/api/documents/extract` without Bearer auth.
2. **Unverified Email Write**: Creating `/users/u1/subjects/sub1` with `email_verified: false`.
3. **Identity Spoofing**: User `u1` creating `/users/u1/subjects/sub1` with `ownerId: "u2"`.
4. **Cross-Tenant Access**: User `u1` reading `/users/u2/private/info` or submitting User `u2`'s quiz via `/api/quizzes/:quizId/submit`.
5. **Path Variable ID Poisoning**: Creating `/users/u1/subjects/invalid$id!@#` or >128 char ID.
6. **Shadow Field Injection (Create)**: Creating a `Subject` or `Flashcard` with extra field `isAdmin: true` or `tier: "paid"`.
7. **Shadow Field Injection (Update)**: Updating `Subject` `title` while sneaking `mastery: 100` or `ghostField: 1`.
8. **Immortal Field Tampering**: Updating a `Flashcard` to modify `ownerId` or `createdAt`.
9. **Client Timestamp Forgery**: Creating a `StudyDocument` with backdated `createdAt` instead of `request.time`.
10. **Terminal State Mutation**: Student updating a `QuizRecord` whose `status` is already `'completed'`.
11. **Unbounded String / Array Poisoning**: Submitting a `Flashcard` `front` > 1000 chars or `RagMessage` `content` > 8000 chars.
12. **Admin Self-Assignment**: Student attempting to create `/admins/{uid}` to gain admin privileges.
