import React, { useEffect, useRef } from 'react';
import { Chart, registerables } from 'chart.js';
import { Flashcard, QuizRecord, StudyLog, UserProfile } from '../types/study';

Chart.register(...registerables);

interface AnalyticsViewProps {
  profile: UserProfile;
  flashcards: Flashcard[];
  quizzes: QuizRecord[];
  studyLogs: StudyLog[];
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  profile,
  flashcards,
  quizzes,
  studyLogs,
}) => {
  const retentionCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const level = Math.floor(profile.xp / 250) + 1;
  const nextLevelXp = level * 250;
  const levelProgressPct = Math.min(100, Math.round(((profile.xp % 250) / 250) * 100));

  const completedQuizzes = quizzes.filter((q) => q.status === 'completed');
  const totalMinutes = studyLogs.reduce((acc, l) => acc + l.minutes, 0);

  useEffect(() => {
    const canvas = retentionCanvasRef.current;
    if (!canvas) return;
    const now = new Date();
    const labels: string[] = [];
    const values: number[] = [];

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400_000);
      const iso = d.toISOString().slice(0, 10);
      const dayLogs = studyLogs.filter((l) => l.loggedDate === iso);
      const avg = dayLogs.length > 0 ? Math.round(dayLogs.reduce((a, b) => a + b.accuracy, 0) / dayLogs.length) : 0;
      labels.push(iso.slice(5));
      values.push(avg);
    }

    const chart = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Recall Accuracy (%)',
            data: values,
            borderColor: '#0560FD',
            backgroundColor: 'rgba(5, 96, 253, 0.12)',
            fill: true,
            tension: 0.3,
            pointRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { min: 0, max: 100 },
        },
        plugins: {
          legend: { display: false },
        },
      },
    });

    return () => chart.destroy();
  }, [studyLogs]);

  const milestones = [
    {
      title: 'First Recall Session',
      earned: studyLogs.length >= 1,
      requirement: 'Complete 1 flashcard, quiz, or study block',
    },
    {
      title: 'Active Builder (500 XP)',
      earned: profile.xp >= 500,
      requirement: 'Earn 500 XP through study activities',
    },
    {
      title: 'Deck Collector (10+ Cards)',
      earned: flashcards.length >= 10,
      requirement: 'Create or generate 10 flashcards',
    },
    {
      title: 'Quiz Finisher',
      earned: completedQuizzes.length >= 1,
      requirement: 'Complete and score a practice quiz',
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Gamification & Totals Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-4 shadow-sm flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-[#475569] dark:text-slate-400">Scholar level</span>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#0560FD]">Lvl {level}</span>
            <span className="text-xs font-mono text-[#64748B] tabular-nums">{profile.xp}/{nextLevelXp} XP</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div className="h-full bg-[#0560FD] rounded-full" style={{ width: `${levelProgressPct}%` }} />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-4 shadow-sm flex flex-col gap-1">
          <span className="text-xs font-semibold text-[#475569] dark:text-slate-400">Study streak</span>
          <span className="text-2xl font-bold font-mono tabular-nums text-[#0A0A0A] dark:text-slate-100">
            {profile.streakDays} days
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-4 shadow-sm flex flex-col gap-1">
          <span className="text-xs font-semibold text-[#475569] dark:text-slate-400">Logged study time</span>
          <span className="text-2xl font-bold font-mono tabular-nums text-[#0A0A0A] dark:text-slate-100">
            {totalMinutes} mins
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-4 shadow-sm flex flex-col gap-1">
          <span className="text-xs font-semibold text-[#475569] dark:text-slate-400">Completed quizzes</span>
          <span className="text-2xl font-bold font-mono tabular-nums text-[#0A0A0A] dark:text-slate-100">
            {completedQuizzes.length}
          </span>
        </div>
      </section>

      {/* Chart.js Visualization */}
      <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 shadow-sm flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">
            7-day recall accuracy (Chart.js)
          </h2>
          <span className="text-xs font-mono text-[#64748B] dark:text-slate-400">% correct</span>
        </div>
        <div className="h-64 w-full">
          <canvas ref={retentionCanvasRef} aria-label="7-day recall accuracy line chart" />
        </div>
      </section>

      {/* Gamification Milestones */}
      <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 shadow-sm flex flex-col gap-4">
        <h2 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">Study milestones</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {milestones.map((m) => (
            <div
              key={m.title}
              className={`border rounded-lg p-4 flex flex-col gap-1.5 ${
                m.earned
                  ? 'bg-[#CCFBF1]/40 dark:bg-teal-950/30 border-[#16A085]'
                  : 'bg-[#F8FAFC] dark:bg-slate-800/40 border-[#E2E8F0] dark:border-slate-800 opacity-75'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#0A0A0A] dark:text-slate-100">{m.title}</span>
                <span className="material-symbols-outlined text-[18px] text-[#16A085]" aria-hidden="true">
                  {m.earned ? 'workspace_premium' : 'lock'}
                </span>
              </div>
              <p className="text-xs text-[#475569] dark:text-slate-400">{m.requirement}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
