import React, { useRef, useState } from 'react';
import { FreeProviderId, ProviderStatusResponse, StorageBackend, UserProfile, WorkspaceState } from '../types/study';

interface ProviderAdminViewProps {
  profile: UserProfile;
  activeProvider: FreeProviderId;
  providerStatus: ProviderStatusResponse | null;
  storageBackend: StorageBackend;
  workspace: WorkspaceState;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onSelectProvider: (provider: FreeProviderId) => Promise<void>;
  onRefreshProviderStatus: () => Promise<void>;
  onImportWorkspaceJson: (jsonText: string) => Promise<void>;
}

export const ProviderAdminView: React.FC<ProviderAdminViewProps> = ({
  profile,
  activeProvider,
  providerStatus,
  storageBackend,
  workspace,
  getAuthHeaders,
  onSelectProvider,
  onRefreshProviderStatus,
  onImportWorkspaceJson,
}) => {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [testingProvider, setTestingProvider] = useState<FreeProviderId | null>(null);
  const [testFeedback, setTestFeedback] = useState<{
    provider: FreeProviderId;
    ok: boolean;
    message: string;
    instructions?: string;
  } | null>(null);
  const [ollamaEndpoint, setOllamaEndpoint] = useState('http://127.0.0.1:11434');
  const [ollamaModel, setOllamaModel] = useState('llama3.2');
  const [showOllamaConfig, setShowOllamaConfig] = useState(false);

  const handleTestProvider = async (provider: FreeProviderId) => {
    setTestingProvider(provider);
    setTestFeedback(null);
    try {
      const authHeaders = await getAuthHeaders();
      const resp = await fetch('/api/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          provider,
          ...(provider === 'ollama' ? { ollamaEndpoint, ollamaModel } : {}),
        }),
      });
      const data = await resp.json();
      await onRefreshProviderStatus();

      if (!resp.ok) {
        setTestFeedback({
          provider,
          ok: false,
          message: data.error || 'Connection test failed.',
          instructions: data.instructions,
        });
      } else {
        setTestFeedback({
          provider,
          ok: true,
          message: `${provider.toUpperCase()} responded (${data.model}) in ${data.latencyMs}ms.`,
        });
      }
    } catch (err) {
      setTestFeedback({
        provider,
        ok: false,
        message: err instanceof Error ? err.message : 'Network error testing provider.',
      });
    } finally {
      setTestingProvider(null);
    }
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'StudyAI Free-Only Edition',
      profile: {
        displayName: profile.displayName,
        studyTrack: profile.studyTrack,
        xp: profile.xp,
        streakDays: profile.streakDays,
      },
      workspace,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `studyai-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const nvidia = providerStatus?.providers.nvidia;
  const groq = providerStatus?.providers.groq;
  const gemini = providerStatus?.providers.gemini;
  const ollama = providerStatus?.providers.ollama;

  return (
    <div className="flex flex-col gap-6">
      {/* Zero-Billing Policy Banner */}
      <section
        aria-label="Zero unexpected billing guarantee"
        className="bg-[#CCFBF1] dark:bg-teal-950/60 border border-[#16A085] rounded-md p-4 flex flex-wrap items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3">
          <span className="material-symbols-outlined text-[22px] text-[#0F766E] dark:text-teal-300" aria-hidden="true">
            verified_user
          </span>
          <p className="text-sm text-[#0F766E] dark:text-teal-200 font-medium">
            Zero Unexpected Billing active: StudyAI never upgrades to paid providers, blocks paid OpenAI calls, and keeps all API keys strictly in backend environment variables.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            className="px-3 py-1.5 bg-white dark:bg-slate-900 text-[#0F766E] dark:text-teal-300 border border-[#16A085] rounded text-xs font-semibold hover:bg-slate-50"
          >
            Export JSON backup
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                const text = await file.text();
                await onImportWorkspaceJson(text);
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="px-3 py-1.5 bg-[#0F766E] text-white rounded text-xs font-semibold hover:opacity-90"
          >
            Restore JSON
          </button>
        </div>
      </section>

      {testFeedback && (
        <div
          role={testFeedback.ok ? 'status' : 'alert'}
          className={`p-4 rounded-md border text-xs flex flex-col gap-1 ${
            testFeedback.ok
              ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-900 text-teal-900 dark:text-teal-200'
              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100'
          }`}
        >
          <span className="font-semibold">{testFeedback.message}</span>
          {testFeedback.instructions && <span>{testFeedback.instructions}</span>}
        </div>
      )}

      {/* Provider Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6 items-stretch">
        {/* NVIDIA NIM Free Tier */}
        <article
          className={`h-full bg-white dark:bg-slate-900 rounded-md p-5 shadow-sm flex flex-col justify-between gap-4 border ${
            activeProvider === 'nvidia' ? 'border-[#0560FD]' : 'border-[#CBD5E1] dark:border-slate-800'
          }`}
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">NVIDIA NIM Free Tier</h2>
              <span className="text-xs font-semibold text-[#0F766E] dark:text-teal-300">
                {activeProvider === 'nvidia' ? 'Active' : nvidia?.configured ? 'Configured' : 'Key missing'}
              </span>
            </div>
            <p className="text-xs text-[#475569] dark:text-slate-400 leading-relaxed">
              Free developer credits (<code className="font-mono">NVIDIA_API_KEY</code> in backend <code className="font-mono">.env</code>) via <code className="font-mono">{nvidia?.model || 'nvidia/nemotron-3.5-super-vl-120b-a12b'}</code>.
            </p>
            <div className="bg-[#F8FAFC] dark:bg-slate-800/70 rounded p-2.5 flex items-center justify-between text-xs">
              <span className="text-[#475569] dark:text-slate-400">Current usage</span>
              <span className="font-mono font-semibold text-[#0A0A0A] dark:text-slate-100 tabular-nums">
                {nvidia?.rpmUsed ?? 0} / 40 RPM
              </span>
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400">
              Backend key: {nvidia?.configured ? 'Present in env' : 'Not set (free key at build.nvidia.com)'}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {activeProvider !== 'nvidia' && (
              <button
                type="button"
                onClick={() => onSelectProvider('nvidia')}
                className="w-full py-2 px-3 bg-[#0560FD] text-white rounded text-xs font-semibold hover:bg-[#0551E0]"
              >
                Switch to NVIDIA NIM
              </button>
            )}
            <button
              type="button"
              disabled={testingProvider === 'nvidia'}
              onClick={() => handleTestProvider('nvidia')}
              className="w-full py-2 px-3 bg-[#F8FAFC] dark:bg-slate-800 text-[#0A0A0A] dark:text-slate-100 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold hover:bg-slate-100"
            >
              {testingProvider === 'nvidia' ? 'Testing...' : 'Test connection'}
            </button>
          </div>
        </article>

        {/* Groq Free Tier */}
        <article
          className={`h-full bg-white dark:bg-slate-900 rounded-md p-5 shadow-sm flex flex-col justify-between gap-4 border ${
            activeProvider === 'groq' ? 'border-[#0560FD]' : 'border-[#CBD5E1] dark:border-slate-800'
          }`}
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">Groq Free Tier</h2>
              <span className="text-xs font-semibold text-[#0F766E] dark:text-teal-300">
                {activeProvider === 'groq' ? 'Active' : groq?.configured ? 'Configured' : 'Key missing'}
              </span>
            </div>
            <p className="text-xs text-[#475569] dark:text-slate-400 leading-relaxed">
              Initial provider (<code className="font-mono">GROQ_API_KEY</code> in backend <code className="font-mono">.env</code>). Subject to 30 RPM &amp; daily token caps.
            </p>
            <div className="bg-[#F8FAFC] dark:bg-slate-800/70 rounded p-2.5 flex items-center justify-between text-xs">
              <span className="text-[#475569] dark:text-slate-400">Current usage</span>
              <span className="font-mono font-semibold text-[#0A0A0A] dark:text-slate-100 tabular-nums">
                {groq?.rpmUsed ?? 0} / 30 RPM
              </span>
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400">
              Backend key: {groq?.configured ? 'Present in env' : 'Not set (free key at console.groq.com)'}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {activeProvider !== 'groq' && (
              <button
                type="button"
                onClick={() => onSelectProvider('groq')}
                className="w-full py-2 px-3 bg-[#0560FD] text-white rounded text-xs font-semibold hover:bg-[#0551E0]"
              >
                Switch to Groq Free
              </button>
            )}
            <button
              type="button"
              disabled={testingProvider === 'groq'}
              onClick={() => handleTestProvider('groq')}
              className="w-full py-2 px-3 bg-[#F8FAFC] dark:bg-slate-800 text-[#0A0A0A] dark:text-slate-100 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold hover:bg-slate-100"
            >
              {testingProvider === 'groq' ? 'Testing...' : 'Test connection'}
            </button>
          </div>
        </article>

        {/* Gemini Free Tier */}
        <article
          className={`h-full bg-white dark:bg-slate-900 rounded-md p-5 shadow-sm flex flex-col justify-between gap-4 border ${
            activeProvider === 'gemini' ? 'border-[#0560FD]' : 'border-[#CBD5E1] dark:border-slate-800'
          }`}
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">Gemini Free Tier</h2>
              <span className="text-xs font-semibold text-[#475569] dark:text-slate-300">
                {activeProvider === 'gemini' ? 'Active' : gemini?.configured ? 'Configured' : 'Key missing'}
              </span>
            </div>
            <p className="text-xs text-[#475569] dark:text-slate-400 leading-relaxed">
              Optional free alternative (<code className="font-mono">GEMINI_API_KEY</code> via <code className="font-mono">gemini-4-hydrogen</code>). Switch manually if Groq reaches its limit.
            </p>
            <div className="bg-[#F8FAFC] dark:bg-slate-800/70 rounded p-2.5 flex items-center justify-between text-xs">
              <span className="text-[#475569] dark:text-slate-400">Free limit</span>
              <span className="font-mono font-semibold text-[#0A0A0A] dark:text-slate-100 tabular-nums">
                {gemini?.rpmUsed ?? 0} / 15 RPM
              </span>
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400">
              Backend key: {gemini?.configured ? 'Present in env' : 'Not set in Secrets / .env'}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {activeProvider !== 'gemini' && (
              <button
                type="button"
                onClick={() => onSelectProvider('gemini')}
                className="w-full py-2 px-3 bg-[#0560FD] text-white rounded text-xs font-semibold hover:bg-[#0551E0]"
              >
                Switch to Gemini Free
              </button>
            )}
            <button
              type="button"
              disabled={testingProvider === 'gemini'}
              onClick={() => handleTestProvider('gemini')}
              className="w-full py-2 px-3 bg-[#F8FAFC] dark:bg-slate-800 text-[#0A0A0A] dark:text-slate-100 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold hover:bg-slate-100"
            >
              {testingProvider === 'gemini' ? 'Testing...' : 'Test connection'}
            </button>
          </div>
        </article>

        {/* Local Open-Source Ollama */}
        <article
          className={`h-full bg-white dark:bg-slate-900 rounded-md p-5 shadow-sm flex flex-col justify-between gap-4 border ${
            activeProvider === 'ollama' ? 'border-[#0560FD]' : 'border-[#CBD5E1] dark:border-slate-800'
          }`}
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">Local Open-Source</h2>
              <span className="text-xs font-semibold text-[#475569] dark:text-slate-300">
                {activeProvider === 'ollama' ? 'Active' : 'Optional'}
              </span>
            </div>
            <p className="text-xs text-[#475569] dark:text-slate-400 leading-relaxed">
              Run local Ollama models on Windows (<code className="font-mono">127.0.0.1:11434</code>) for 100% offline study with zero external APIs.
            </p>

            {showOllamaConfig ? (
              <div className="flex flex-col gap-2">
                <input
                  type="text"
                  aria-label="Local Ollama endpoint"
                  value={ollamaEndpoint}
                  onChange={(e) => setOllamaEndpoint(e.target.value)}
                  className="px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded"
                />
                <input
                  type="text"
                  aria-label="Local Ollama model"
                  value={ollamaModel}
                  onChange={(e) => setOllamaModel(e.target.value)}
                  className="px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded"
                />
              </div>
            ) : (
              <div className="bg-[#F8FAFC] dark:bg-slate-800/70 rounded p-2.5 flex items-center justify-between text-xs">
                <span className="text-[#475569] dark:text-slate-400">Endpoint</span>
                <span className="font-mono font-semibold text-[#0A0A0A] dark:text-slate-100">
                  {ollama?.endpoint || '127.0.0.1:11434'}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            {activeProvider !== 'ollama' && (
              <button
                type="button"
                onClick={() => onSelectProvider('ollama')}
                className="w-full py-2 px-3 bg-[#0560FD] text-white rounded text-xs font-semibold hover:bg-[#0551E0]"
              >
                Use Local Ollama
              </button>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowOllamaConfig((v) => !v)}
                className="flex-1 py-2 px-2 bg-[#F8FAFC] dark:bg-slate-800 text-[#0A0A0A] dark:text-slate-100 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold hover:bg-slate-100"
              >
                {showOllamaConfig ? 'Done' : 'Configure'}
              </button>
              <button
                type="button"
                disabled={testingProvider === 'ollama'}
                onClick={() => handleTestProvider('ollama')}
                className="flex-1 py-2 px-2 bg-[#F8FAFC] dark:bg-slate-800 text-[#0A0A0A] dark:text-slate-100 border border-[#CBD5E1] dark:border-slate-700 rounded text-xs font-semibold hover:bg-slate-100"
              >
                {testingProvider === 'ollama' ? 'Testing...' : 'Test local'}
              </button>
            </div>
          </div>
        </article>
      </div>

      {/* Section 5 Transparency Matrix */}
      <section
        aria-labelledby="matrix-heading"
        className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-md p-6 shadow-sm flex flex-col gap-4"
      >
        <h2 id="matrix-heading" className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">
          Feature availability &amp; free-tier transparency
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="bg-[#F8FAFC] dark:bg-slate-800/60 rounded p-3.5 flex items-center justify-between gap-3">
            <span className="text-[#0A0A0A] dark:text-slate-200">
              PDF/DOCX extraction, SM-2, Adaptive Schedule, Chart.js, SpeechSynthesis TTS &amp; jsPDF Export
            </span>
            <span className="font-semibold text-[#0F766E] dark:text-teal-300 shrink-0">Fully local</span>
          </div>
          <div className="bg-[#F8FAFC] dark:bg-slate-800/60 rounded p-3.5 flex items-center justify-between gap-3">
            <span className="text-[#0A0A0A] dark:text-slate-200">
              AI Summaries, Flashcards, Quizzes &amp; RAG Synthesis
            </span>
            <span className="font-semibold text-[#0560FD] dark:text-blue-400 shrink-0">Free API key / Ollama</span>
          </div>
          <div className="bg-[#F8FAFC] dark:bg-slate-800/60 rounded p-3.5 flex items-center justify-between gap-3">
            <span className="text-[#0A0A0A] dark:text-slate-200">
              Provider Quotas (NVIDIA 40 RPM · Groq 30 RPM · Gemini 15 RPM · Firestore 50k reads/day)
            </span>
            <span className="font-semibold text-[#B45309] dark:text-amber-400 shrink-0">Free-tier limits</span>
          </div>
          <div className="bg-[#F8FAFC] dark:bg-slate-800/60 rounded p-3.5 flex items-center justify-between gap-3">
            <span className="text-[#0A0A0A] dark:text-slate-200">
              Cross-device sync ({storageBackend === 'firestore' ? 'Active via Firebase' : 'Local JSON mode active'})
            </span>
            <span className="font-semibold text-[#334155] dark:text-slate-300 shrink-0">Optional cloud</span>
          </div>
        </div>
      </section>

      {/* Admin Diagnostics & Windows Setup */}
      <section className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-md p-6 shadow-sm flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#0A0A0A] dark:text-slate-100">
            Admin diagnostics &amp; local Windows deployment
          </h2>
          <span className="text-xs font-mono text-[#64748B] dark:text-slate-400">
            Role: {profile.role} · {profile.authMode}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="bg-[#F8FAFC] dark:bg-slate-800/60 rounded p-3 flex flex-col gap-1">
            <span className="font-semibold text-[#334155] dark:text-slate-300">Workspace records</span>
            <span className="font-mono text-[#0A0A0A] dark:text-slate-100 tabular-nums">
              {workspace.subjects.length} subjects · {workspace.documents.length} docs · {workspace.flashcards.length} cards
            </span>
          </div>
          <div className="bg-[#F8FAFC] dark:bg-slate-800/60 rounded p-3 flex flex-col gap-1">
            <span className="font-semibold text-[#334155] dark:text-slate-300">Zero-billing check</span>
            <span className="font-mono text-[#0F766E] dark:text-teal-300">
              Paid OpenAI blocked · Auto-upgrade disabled
            </span>
          </div>
          <div className="bg-[#F8FAFC] dark:bg-slate-800/60 rounded p-3 flex flex-col gap-1">
            <span className="font-semibold text-[#334155] dark:text-slate-300">Python Flask companion</span>
            <span className="font-mono text-[#0A0A0A] dark:text-slate-100">
              backend/app.py (PyMuPDF + python-docx)
            </span>
          </div>
        </div>

        <p className="text-xs text-[#475569] dark:text-slate-400">
          See <code className="font-mono">WINDOWS_SETUP.md</code> and <code className="font-mono">README.md</code> in the project root for full Windows local setup, Vitest, Pytest, and Firestore rules deployment instructions.
        </p>
      </section>
    </div>
  );
};
