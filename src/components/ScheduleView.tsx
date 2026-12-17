import React, { useState } from 'react';
import { Flashcard, StudyDocument, StudyScheduleBlock } from '../types/study';
import { sortScheduleBlocks } from '../lib/scheduler';

interface ScheduleViewProps {
  flashcards: Flashcard[];
  documents: StudyDocument[];
  schedules: StudyScheduleBlock[];
  onRegenerateAdaptivePlan: (dailyBudgetMinutes: number) => Promise<void>;
  onAddManualBlock: (block: {
    subjectId: string;
    title: string;
    taskType: StudyScheduleBlock['taskType'];
    timeSlot: string;
    durationMinutes: number;
  }) => Promise<void>;
  onToggleBlock: (blockId: string) => Promise<void>;
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  flashcards,
  documents,
  schedules,
  onRegenerateAdaptivePlan,
  onAddManualBlock,
  onToggleBlock,
}) => {
  const [dailyBudget, setDailyBudget] = useState(60);
  const [generating, setGenerating] = useState(false);

  const [title, setTitle] = useState('');
  const [taskType, setTaskType] = useState<StudyScheduleBlock['taskType']>('flashcards');
  const [timeSlot, setTimeSlot] = useState('04:00 PM');
  const [durationMinutes, setDurationMinutes] = useState(25);

  const sorted = sortScheduleBlocks(schedules);
  const completedCount = sorted.filter((b) => b.completed).length;

  const handleRegenerate = async () => {
    setGenerating(true);
    try {
      await onRegenerateAdaptivePlan(dailyBudget);
    } finally {
      setGenerating(false);
    }
  };

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await onAddManualBlock({
      subjectId: 'general',
      title: title.trim(),
      taskType,
      timeSlot,
      durationMinutes,
    });
    setTitle('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Adaptive Generator & Manual Add */}
      <div className="lg:col-span-5 flex flex-col gap-6">
        <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 shadow-sm flex flex-col gap-4">
          <h2 className="text-lg font-semibold text-[#0A0A0A] dark:text-slate-100">
            Adaptive study planner
          </h2>
          <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
            Automatically prioritizes overdue SM-2 flashcards, practice quizzes, and document reviews—computed locally with zero AI cost.
          </p>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="daily-budget-slider" className="font-semibold text-[#334155] dark:text-slate-300">
                Daily study budget
              </label>
              <span className="font-mono font-semibold text-[#0560FD] tabular-nums">{dailyBudget} minutes</span>
            </div>
            <input
              id="daily-budget-slider"
              type="range"
              min={20}
              max={180}
              step={10}
              value={dailyBudget}
              onChange={(e) => setDailyBudget(Number(e.target.value))}
              className="w-full accent-[#0560FD]"
            />
          </div>

          <button
            type="button"
            disabled={generating || (flashcards.length === 0 && documents.length === 0)}
            onClick={handleRegenerate}
            className="w-full py-2.5 px-4 bg-[#0560FD] text-white text-sm font-semibold rounded-md hover:bg-[#0551E0] transition-colors disabled:opacity-50"
          >
            {generating ? 'Generating plan...' : 'Generate adaptive schedule'}
          </button>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 shadow-sm flex flex-col gap-4">
          <h2 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">Add custom study block</h2>
          <form onSubmit={handleManualAdd} className="flex flex-col gap-3">

            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Session goal (e.g. Review Enzyme Kinetics)"
              className="px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm"
            />

            <div className="grid grid-cols-3 gap-2">
              <select
                aria-label="Activity type"
                value={taskType}
                onChange={(e) => setTaskType(e.target.value as StudyScheduleBlock['taskType'])}
                className="px-2 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs"
              >
                <option value="flashcards">Flashcards</option>
                <option value="quiz">Quiz</option>
                <option value="summary">Summary</option>
                <option value="rag">RAG Q&amp;A</option>
              </select>
              <input
                type="text"
                aria-label="Time slot"
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value)}
                className="px-2 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-mono"
              />
              <input
                type="number"
                aria-label="Duration in minutes"
                min={5}
                max={240}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="px-2 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-mono"
              />
            </div>

            <button
              type="submit"
              className="py-2 px-4 bg-[#F8FAFC] dark:bg-slate-800 text-[#0A0A0A] dark:text-slate-100 border border-[#CBD5E1] dark:border-slate-700 text-sm font-semibold rounded-md hover:bg-slate-100 disabled:opacity-50"
            >
              Add block
            </button>
          </form>
        </section>
      </div>

      {/* Scheduled Blocks List */}
      <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 shadow-sm flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-[#0A0A0A] dark:text-slate-100">Scheduled study blocks</h2>
          <span className="font-mono text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
            {completedCount}/{sorted.length} completed
          </span>
        </div>

        {sorted.length === 0 ? (
          <p className="text-sm text-[#475569] dark:text-slate-300 py-8 text-center">
            No study blocks scheduled yet. Click "Generate adaptive schedule" to build today's plan.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {sorted.map((block) => {
              return (
                <li key={block.id}>
                  <button
                    type="button"
                    onClick={() => onToggleBlock(block.id)}
                    className={`w-full text-left border rounded-lg p-4 flex items-center justify-between gap-4 transition-colors ${
                      block.completed
                        ? 'bg-[#F8FAFC] dark:bg-slate-800/40 border-[#E2E8F0] dark:border-slate-800 opacity-75'
                        : 'bg-[#EFF6FF] dark:bg-blue-950/30 border-[#0560FD]/40'
                    }`}
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs font-mono text-[#0560FD] dark:text-blue-400">
                        <span>{block.scheduledDate}</span>
                        <span>·</span>
                        <span>{block.timeSlot}</span>
                        <span>·</span>
                        <span className="tabular-nums">{block.durationMinutes}m</span>
                      </div>
                      <span className={`text-sm font-semibold text-[#0A0A0A] dark:text-slate-100 ${block.completed ? 'line-through' : ''}`}>
                        {block.title}
                      </span>
                    </div>

                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] dark:text-teal-300 shrink-0">
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                        {block.completed ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                      <span>{block.completed ? 'Done' : 'Complete'}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
