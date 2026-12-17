export type Sm2Rating = 'again' | 'hard' | 'good' | 'easy';

export interface Sm2State {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
}

export interface Sm2Result extends Sm2State {
  nextReviewAt: string;
  displayLabel: string;
}

const RATING_QUALITY: Record<Sm2Rating, number> = {
  again: 1,
  hard: 3,
  good: 4,
  easy: 5,
};

/**
 * SuperMemo-2 (SM-2) Spaced Repetition Algorithm
 */
export function calculateSm2NextReview(
  current: Sm2State,
  rating: Sm2Rating,
  now = new Date(),
): Sm2Result {
  const quality = RATING_QUALITY[rating];
  let easeFactor = current.easeFactor || 2.5;
  let repetitions = current.repetitions || 0;
  let intervalDays = current.intervalDays || 0;

  if (quality < 3) {
    repetitions = 0;
    intervalDays = 0.0007; // ~1 minute re-queue
  } else {
    if (repetitions === 0) {
      intervalDays = rating === 'hard' ? 0.5 : rating === 'easy' ? 4 : 1;
    } else if (repetitions === 1) {
      intervalDays = rating === 'hard' ? 2 : rating === 'easy' ? 7 : 3;
    } else {
      const multiplier = rating === 'hard' ? 1.2 : rating === 'easy' ? easeFactor * 1.3 : easeFactor;
      intervalDays = Math.max(1, Math.round(intervalDays * multiplier));
    }
    repetitions += 1;
  }

  easeFactor = easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  easeFactor = Number(Math.max(1.3, Math.min(5.0, easeFactor)).toFixed(2));
  intervalDays = Number(Math.min(3650, intervalDays).toFixed(4));

  const nextDate = new Date(now.getTime() + intervalDays * 24 * 60 * 60 * 1000);

  return {
    easeFactor,
    intervalDays,
    repetitions,
    nextReviewAt: nextDate.toISOString(),
    displayLabel: formatIntervalLabel(intervalDays),
  };
}

export function formatIntervalLabel(intervalDays: number): string {
  if (intervalDays < 0.01) return '1m';
  if (intervalDays < 1) {
    const hours = Math.max(1, Math.round(intervalDays * 24));
    return `${hours}h`;
  }
  return `${Math.round(intervalDays)}d`;
}

export function isCardDue(nextReviewAt: string, now = new Date()): boolean {
  const due = new Date(nextReviewAt).getTime();
  if (Number.isNaN(due)) return true;
  return due <= now.getTime();
}

export function computeNextReviewPreviews(current: Sm2State): Record<Sm2Rating, string> {
  return {
    again: calculateSm2NextReview(current, 'again').displayLabel,
    hard: calculateSm2NextReview(current, 'hard').displayLabel,
    good: calculateSm2NextReview(current, 'good').displayLabel,
    easy: calculateSm2NextReview(current, 'easy').displayLabel,
  };
}
