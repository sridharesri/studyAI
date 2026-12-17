import React, { useState } from 'react';
import { StudyReminder } from '../types/study';

interface RemindersDrawerProps {
  open: boolean;
  onClose: () => void;
  reminders: StudyReminder[];
  dueCardsCount: number;
  onAddReminder: (title: string, remindAt: string) => Promise<void>;
  onToggleReminder: (reminderId: string) => Promise<void>;
  onDeleteReminder: (reminderId: string) => Promise<void>;
}

export const RemindersDrawer: React.FC<RemindersDrawerProps> = ({
  open,
  onClose,
  reminders,
  dueCardsCount,
  onAddReminder,
  onToggleReminder,
  onDeleteReminder,
}) => {
  const [title, setTitle] = useState('');
  const [remindAt, setRemindAt] = useState('19:00');
  const [notifStatus, setNotifStatus] = useState<string | null>(null);

  if (!open) return null;

  const handleEnableBrowserNotifications = async () => {
    if (!('Notification' in window)) {
      setNotifStatus('Browser notifications are unavailable in this browser.');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifStatus(
      perm === 'granted'
        ? 'Browser notifications enabled for study reminders.'
        : 'Notification permission declined; in-app reminders remain active.',
    );
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await onAddReminder(title.trim(), remindAt);
    setTitle('');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" role="dialog" aria-modal="true" aria-label="Study reminders">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 h-full border-l border-[#E2E8F0] dark:border-slate-800 p-6 flex flex-col gap-5 overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
          <div className="flex flex-col">
            <h2 className="text-lg font-bold text-[#0A0A0A] dark:text-slate-100">Study reminders</h2>
            <span className="text-xs text-[#475569] dark:text-slate-400">
              {dueCardsCount} SM-2 flashcards due right now
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reminders"
            className="w-8 h-8 rounded flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleEnableBrowserNotifications}
          className="py-2 px-3 bg-[#EFF6FF] dark:bg-blue-950/50 text-[#0560FD] dark:text-blue-300 rounded text-xs font-semibold hover:bg-blue-100 text-left"
        >
          Enable browser desktop alerts (optional)
        </button>

        {notifStatus && (
          <p className="text-xs text-[#475569] dark:text-slate-300">{notifStatus}</p>
        )}

        <form onSubmit={handleAdd} className="flex flex-col gap-2 bg-[#F8FAFC] dark:bg-slate-800/50 p-3 rounded-lg border border-[#E2E8F0] dark:border-slate-700">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Reminder title (e.g. Biology review)"
            className="px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm"
          />
          <div className="flex items-center gap-2">
            <input
              type="time"
              aria-label="Reminder time"
              value={remindAt}
              onChange={(e) => setRemindAt(e.target.value)}
              className="flex-1 px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm font-mono"
            />
            <button
              type="submit"
              className="px-4 py-2 bg-[#0560FD] text-white text-xs font-semibold rounded hover:bg-[#0551E0]"
            >
              Add
            </button>
          </div>
        </form>

        <ul className="flex flex-col gap-2.5">
          {reminders.length === 0 ? (
            <li className="text-xs text-[#64748B] dark:text-slate-400 text-center py-6">
              No reminders scheduled yet.
            </li>
          ) : (
            reminders.map((rem) => (
              <li
                key={rem.id}
                className="border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-3 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onToggleReminder(rem.id)}
                  className="flex items-center gap-3 text-left min-w-0 flex-1"
                >
                  <span className={`material-symbols-outlined text-[20px] ${rem.enabled ? 'text-[#0560FD]' : 'text-slate-400'}`}>
                    {rem.enabled ? 'notifications_active' : 'notifications_off'}
                  </span>
                  <div className="flex flex-col min-w-0">
                    <span className={`text-sm font-semibold truncate ${rem.enabled ? 'text-[#0A0A0A] dark:text-slate-100' : 'text-slate-400 line-through'}`}>
                      {rem.title}
                    </span>
                    <span className="font-mono text-xs text-[#64748B] dark:text-slate-400">{rem.remindAt}</span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteReminder(rem.id)}
                  aria-label="Delete reminder"
                  className="p-1 text-slate-400 hover:text-red-600"
                >
                  <span className="material-symbols-outlined text-[18px]">delete</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
};
