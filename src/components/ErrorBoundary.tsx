import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          friendly = `Database access error (${parsed.operationType || 'operation'} on ${parsed.path || 'resource'}): ${parsed.error}`;
        }
      } catch {
        // Use plain message
      }

      return (
        <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col gap-4">
            <h2 className="text-lg font-bold text-slate-950 dark:text-slate-100">Something went wrong</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 break-words">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="self-start px-4 py-2 bg-[#0560FD] text-white text-sm font-semibold rounded-md hover:bg-[#0551E0] transition-colors"
            >
              Reload StudyAI
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
