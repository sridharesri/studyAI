import { Flashcard, StudyDocument, StudyScheduleBlock, Subject } from '../types/study';
import { isCardDue } from './sm2';

export interface AdaptiveBlockDraft {
  subjectId: string;
  title: string;
  taskType: 'flashcards' | 'quiz' | 'summary' | 'rag';
  timeSlot: string;
  durationMinutes: number;
  scheduledDate: string;
  priorityScore: number;
  rationale: string;
}

/**
 * Generates a prioritized daily study plan from due SM-2 cards, subject mastery,
 * exam proximity, and unreviewed documents — 100% deterministic and local.
 */
export function generateAdaptiveSchedule(params: {
  subjects: Subject[];
  flashcards: Flashcard[];
  documents: StudyDocument[];
  dailyBudgetMinutes?: number;
  targetDate?: string;
}): AdaptiveBlockDraft[] {
  const budget = Math.max(15, Math.min(360, params.dailyBudgetMinutes ?? 60));
  const scheduledDate = params.targetDate || new Date().toISOString().slice(0, 10);
  const now = new Date();

  const candidates: AdaptiveBlockDraft[] = [];

  if (params.subjects.length === 0) {
    const dueCards = params.flashcards.filter((c) => isCardDue(c.nextReviewAt, now));
    if (dueCards.length > 0) {
      candidates.push({
        subjectId: dueCards[0].subjectId || 'general',
        title: `Active Recall Flashcards (${dueCards.length} due)`,
        taskType: 'flashcards',
        timeSlot: '09:00 AM',
        durationMinutes: Math.min(35, Math.max(15, dueCards.length * 2)),
        scheduledDate,
        priorityScore: 100 + dueCards.length * 5,
        rationale: `${dueCards.length} spaced-repetition cards ready for recall`,
      });
    }

    for (const docItem of params.documents.slice(0, 3)) {
      candidates.push({
        subjectId: docItem.subjectId || 'general',
        title: `${docItem.title.slice(0, 32)} Practice Quiz`,
        taskType: 'quiz',
        timeSlot: '02:30 PM',
        durationMinutes: 25,
        scheduledDate,
        priorityScore: 70,
        rationale: 'Active testing boosts long-term retention',
      });
      candidates.push({
        subjectId: docItem.subjectId || 'general',
        title: `${docItem.title.slice(0, 32)} Summary Review`,
        taskType: 'summary',
        timeSlot: '07:00 PM',
        durationMinutes: 15,
        scheduledDate,
        priorityScore: 50,
        rationale: 'Reinforce key concepts and cited passages',
      });
    }
  } else {
    for (const subject of params.subjects) {
      const dueCards = params.flashcards.filter(
        (c) => c.subjectId === subject.id && isCardDue(c.nextReviewAt, now),
      );
      const subjectDocs = params.documents.filter((d) => d.subjectId === subject.id);

      let examUrgency = 0;
      if (subject.examDate) {
        const daysUntilExam = Math.ceil(
          (new Date(subject.examDate).getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
        );
        if (daysUntilExam >= 0 && daysUntilExam <= 14) {
          examUrgency = (15 - daysUntilExam) * 4;
        }
      }

      const masteryGap = Math.max(0, 100 - subject.mastery);

      if (dueCards.length > 0) {
        candidates.push({
          subjectId: subject.id,
          title: `${subject.code} Flashcards (${dueCards.length} due)`,
          taskType: 'flashcards',
          timeSlot: '09:00 AM',
          durationMinutes: Math.min(35, Math.max(15, dueCards.length * 2)),
          scheduledDate,
          priorityScore: 100 + dueCards.length * 5 + examUrgency,
          rationale: `${dueCards.length} spaced-repetition cards ready for recall`,
        });
      }

      if (subject.mastery < 85 || examUrgency > 0) {
        candidates.push({
          subjectId: subject.id,
          title: `${subject.code} Practice Quiz`,
          taskType: 'quiz',
          timeSlot: '02:30 PM',
          durationMinutes: 25,
          scheduledDate,
          priorityScore: 60 + masteryGap + examUrgency,
          rationale: `Mastery at ${Math.round(subject.mastery)}% — active testing boosts retention`,
        });
      }

      if (subjectDocs.length > 0) {
        const latestDoc = subjectDocs[0];
        candidates.push({
          subjectId: subject.id,
          title: `${latestDoc.title.slice(0, 32)} Review`,
          taskType: 'summary',
          timeSlot: '07:00 PM',
          durationMinutes: 15,
          scheduledDate,
          priorityScore: 40 + Math.round(masteryGap * 0.5),
          rationale: 'Reinforce key concepts and cited passages',
        });
      }
    }
  }

  candidates.sort((a, b) => b.priorityScore - a.priorityScore);

  const timeSlots = ['09:00 AM', '11:30 AM', '02:30 PM', '05:00 PM', '07:00 PM'];
  const selected: AdaptiveBlockDraft[] = [];
  let usedMinutes = 0;

  for (const item of candidates) {
    if (selected.length >= timeSlots.length) break;
    if (usedMinutes + item.durationMinutes > budget && selected.length > 0) continue;
    selected.push({
      ...item,
      timeSlot: timeSlots[selected.length],
    });
    usedMinutes += item.durationMinutes;
  }

  return selected;
}

export function sortScheduleBlocks(blocks: StudyScheduleBlock[]): StudyScheduleBlock[] {
  return [...blocks].sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || a.timeSlot.localeCompare(b.timeSlot));
}
