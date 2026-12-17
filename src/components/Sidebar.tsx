import React from 'react';
import { FreeProviderId, NavTab, ProviderStatusResponse, StorageBackend } from '../types/study';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  documentsCount: number;
  dueCardsCount: number;
  activeProvider: FreeProviderId;
  providerStatus: ProviderStatusResponse | null;
  onCycleProvider: () => void;
  storageBackend: StorageBackend;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSignOut: () => void;
  userEmail: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  documentsCount,
  dueCardsCount,
  activeProvider,
  providerStatus,
  onCycleProvider,
  storageBackend,
  darkMode,
  onToggleDarkMode,
  onSignOut,
  userEmail,
}) => {
  const navItems: Array<{ id: NavTab; label: string; icon: string; count?: number; highlightCount?: boolean }> = [
    { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
    { id: 'documents', label: 'Documents & RAG', icon: 'description', count: documentsCount },
    { id: 'flashcards', label: 'Flashcards & Quiz', icon: 'style', count: dueCardsCount, highlightCount: dueCardsCount > 0 },
    { id: 'schedule', label: 'Study schedule', icon: 'calendar_today' },
    { id: 'analytics', label: 'Analytics', icon: 'monitoring' },
    { id: 'admin', label: 'Provider & Admin', icon: 'tune' },
  ];

  const currentProvider = providerStatus?.providers[activeProvider];
  const rpmLimit = currentProvider?.rpmLimit || 0;
  const rpmUsed = currentProvider?.rpmUsed || 0;
  const rpmPct = rpmLimit > 0 ? Math.min(100, Math.round((rpmUsed / rpmLimit) * 100)) : 100;

  return (
    <aside className="w-full lg:w-64 shrink-0 bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-[#E2E8F0] dark:border-slate-800 p-4 flex flex-col justify-between gap-6 lg:min-h-screen">
      <div className="flex flex-col gap-6">
        {/* Brand Mark */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#0560FD] text-white flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">menu_book</span>
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-base font-bold tracking-tight text-[#0A0A0A] dark:text-slate-100 whitespace-nowrap">
                StudyAI
              </span>
              <span className="text-xs text-[#64748B] dark:text-slate-400 truncate">
                Free-Only Edition
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex items-center justify-center w-9 h-9 rounded-md border border-[#E2E8F0] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {darkMode ? 'light_mode' : 'dark_mode'}
            </span>
          </button>
        </div>

        {/* Primary Navigation */}
        <nav aria-label="Primary" className="flex flex-row lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center justify-between gap-3 px-3 py-2 rounded-md text-sm transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#EFF6FF] dark:bg-blue-950/60 text-[#0560FD] dark:text-blue-400 font-semibold'
                    : 'text-[#475569] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 font-medium'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{item.icon}</span>
                  <span>{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      item.highlightCount
                        ? 'font-semibold text-[#B45309] dark:text-amber-400'
                        : 'text-[#64748B] dark:text-slate-400'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Zero-Billing & Provider Safeguard Panel */}
      <div className="flex flex-col gap-3">
        <div className="bg-[#F8FAFC] dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-700 rounded-lg p-3 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] dark:text-teal-300">
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                {currentProvider?.configured ? 'check_circle' : 'info'}
              </span>
              <span>{currentProvider?.name || 'Groq Free Tier'}</span>
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#475569] dark:text-slate-400">Rate limit</span>
              <span className="font-mono font-semibold text-[#0A0A0A] dark:text-slate-100 tabular-nums">
                {rpmLimit > 0 ? `${rpmUsed}/${rpmLimit} RPM` : 'Local · 0 RPM'}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-[#E2E8F0] dark:bg-slate-700 overflow-hidden">
              <div
                className="h-full bg-[#0560FD] rounded-full transition-all"
                style={{ width: `${rpmPct}%` }}
              />
            </div>
            <p className="text-xs text-[#475569] dark:text-slate-400 leading-relaxed">
              No billing attached. Never auto-switches to paid models.
            </p>
          </div>

          <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-700 flex items-center justify-between gap-2">
            <span className="text-xs text-[#64748B] dark:text-slate-400">
              {storageBackend === 'firestore' ? 'Firestore + JSON' : 'Local JSON'}
            </span>
            <button
              type="button"
              onClick={onCycleProvider}
              className="text-xs font-semibold text-[#0560FD] dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Switch free tier
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-1 text-xs text-[#64748B] dark:text-slate-400">
          <span className="truncate">{userEmail}</span>
          <button
            type="button"
            onClick={onSignOut}
            className="font-semibold text-slate-700 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 whitespace-nowrap shrink-0"
          >
            Sign out
          </button>
        </div>
      </div>
    </aside>
  );
};
