import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { auth } from '../lib/firebase';
import { StorageBackend, UserProfile } from '../types/study';

interface AuthViewProps {
  onLocalAuthenticated: (token: string, user: UserProfile) => void;
}

export const AuthView: React.FC<AuthViewProps> = ({ onLocalAuthenticated }) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [authBackend, setAuthBackend] = useState<StorageBackend>('firestore');
  const [displayName, setDisplayName] = useState('');
  const [studyTrack, setStudyTrack] = useState('Pre-Med & STEM Studies');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }
    if (mode === 'signup' && password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setLoading(true);
    try {
      if (authBackend === 'local') {
        const endpoint = mode === 'signup' ? '/api/local/auth/register' : '/api/local/auth/login';
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email.trim(),
            password,
            displayName: displayName.trim() || email.split('@')[0],
            studyTrack: studyTrack.trim(),
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          setError(data.error || 'Local authentication failed.');
          return;
        }
        onLocalAuthenticated(data.token, {
          ...data.user,
          emailVerified: true,
          authMode: 'local',
        });
        return;
      }

      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (displayName.trim()) {
          await updateProfile(cred.user, { displayName: displayName.trim() });
        }
        await sendEmailVerification(cred.user).catch(() => undefined);
        setNotice('Account created. Please check your inbox to verify your email for Firestore sync, or switch to Local JSON Storage.');
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'Email/Password sign-in is not yet enabled in the Firebase Console. Use "Continue with Google (Free Tier)" above, or switch to Local JSON Storage below.',
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError('Enter your email address first so we can send a reset link.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setNotice('Password reset instructions sent if the account exists in Firebase Auth.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F1F5F9] dark:bg-slate-950 text-[#0A0A0A] dark:text-slate-100 flex flex-col items-center justify-center p-6">
      <main className="w-full max-w-md flex flex-col gap-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center gap-3">
          <div className="w-11 h-11 rounded-md bg-[#0560FD] text-white flex items-center justify-center">
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">menu_book</span>
          </div>
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-bold tracking-tight text-balance">
              {mode === 'signin' ? 'Sign in to StudyAI' : 'Create your StudyAI account'}
            </h1>
            <p className="text-sm text-[#475569] dark:text-slate-400">
              Free-only study workspace · Firebase Auth &amp; Local JSON fallback
            </p>
          </div>
        </div>

        {/* Auth Card */}
        <section
          aria-label={mode === 'signin' ? 'Sign in form' : 'Sign up form'}
          className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-md p-6 shadow-sm flex flex-col gap-4"
        >
          {/* Interactive Storage Backend Switch */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md" role="group" aria-label="Authentication backend">
            <button
              type="button"
              onClick={() => {
                setAuthBackend('firestore');
                setError(null);
              }}
              className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                authBackend === 'firestore'
                  ? 'bg-white dark:bg-slate-900 text-[#0560FD] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Firebase Cloud (Free)
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthBackend('local');
                setError(null);
              }}
              className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                authBackend === 'local'
                  ? 'bg-white dark:bg-slate-900 text-[#0560FD] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Local JSON Offline
            </button>
          </div>

          {error && (
            <div role="alert" className="p-3 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200">
              {error}
            </div>
          )}

          {notice && (
            <div role="status" className="p-3 rounded bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-900 text-xs text-teal-800 dark:text-teal-200">
              {notice}
            </div>
          )}

          {authBackend === 'firestore' && (
            <>
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleSignIn}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white dark:bg-slate-800 text-[#0560FD] dark:text-blue-400 border border-[#CBD5E1] dark:border-slate-700 rounded-md font-semibold text-sm transition-colors hover:bg-slate-50 dark:hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-[#0560FD] disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">account_circle</span>
                <span>Continue with Google (Free Tier)</span>
              </button>

              <div className="flex items-center gap-2">
                <div className="flex-1 h-px bg-[#CBD5E1] dark:bg-slate-800" />
                <span className="text-xs text-[#64748B] dark:text-slate-400">or use email</span>
                <div className="flex-1 h-px bg-[#CBD5E1] dark:bg-slate-800" />
              </div>
            </>
          )}

          <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            {mode === 'signup' && (
              <>
                <div className="flex flex-col gap-1">
                  <label htmlFor="auth-name" className="text-xs font-semibold text-[#0A0A0A] dark:text-slate-200">
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Maya Patel"
                    autoComplete="name"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm focus:border-[#0560FD] focus:outline-none focus:ring-1 focus:ring-[#0560FD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="auth-track" className="text-xs font-semibold text-[#0A0A0A] dark:text-slate-200">
                    Primary study track
                  </label>
                  <input
                    id="auth-track"
                    type="text"
                    value={studyTrack}
                    onChange={(e) => setStudyTrack(e.target.value)}
                    placeholder="Pre-Med Biology & Organic Chemistry"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm focus:border-[#0560FD] focus:outline-none focus:ring-1 focus:ring-[#0560FD]"
                  />
                </div>
              </>
            )}

            <div className="flex flex-col gap-1">
              <label htmlFor="auth-email" className="text-xs font-semibold text-[#0A0A0A] dark:text-slate-200">
                {mode === 'signup' ? 'Student email' : 'Email address'}
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@university.edu"
                autoComplete="email"
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm focus:border-[#0560FD] focus:outline-none focus:ring-1 focus:ring-[#0560FD]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="text-xs font-semibold text-[#0A0A0A] dark:text-slate-200">
                  {mode === 'signup' ? 'Password (min 8 characters)' : 'Password'}
                </label>
                {mode === 'signin' && authBackend === 'firestore' && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-xs font-semibold text-[#0560FD] hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative flex items-center">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  className="w-full pl-3 pr-10 py-2 bg-white dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-700 rounded text-sm focus:border-[#0560FD] focus:outline-none focus:ring-1 focus:ring-[#0560FD]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 inline-flex items-center justify-center w-8 h-8 rounded text-slate-500 hover:text-[#0560FD]"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0560FD] text-white rounded-md font-semibold text-sm transition-colors hover:bg-[#0551E0] focus-visible:outline-2 focus-visible:outline-[#0560FD] disabled:opacity-60"
            >
              <span>
                {loading
                  ? 'Working...'
                  : mode === 'signin'
                    ? authBackend === 'local'
                      ? 'Sign in locally (JSON)'
                      : 'Sign in with Firebase Auth'
                    : authBackend === 'local'
                      ? 'Create local JSON account'
                      : 'Create free StudyAI account'}
              </span>
            </button>
          </form>

          <div className="pt-3 border-t border-[#CBD5E1] dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
            <span className="text-[#475569] dark:text-slate-400">
              {mode === 'signin' ? 'New to StudyAI?' : 'Already have an account?'}
            </span>
            <button
              type="button"
              onClick={() => {
                setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
                setError(null);
                setNotice(null);
              }}
              className="font-semibold text-[#0560FD] hover:underline"
            >
              {mode === 'signin' ? 'Create free account' : 'Sign in'}
            </button>
          </div>
        </section>

        <p className="text-center text-xs text-[#64748B] dark:text-slate-400">
          Zero unexpected billing · Local JSON fallback works completely offline without cloud accounts.
        </p>
      </main>
    </div>
  );
};
