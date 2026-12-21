import { useState } from 'react';
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase.ts';
import { AnimatedShieldCore } from './CyberShieldLogo.tsx';

export function AuthView({
  onBack,
  onSuccess,
}: {
  onBack: () => void;
  onSuccess: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogle();
      onSuccess();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign-in could not be completed.';
      if (msg.includes('popup-closed-by-user')) {
        setError('Sign-in window was closed before completing.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050914] text-slate-100 flex flex-col">
      <header className="px-6 h-16 flex items-center justify-between border-b border-slate-800/80">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Overview
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md glass-surface rounded-xl p-8 space-y-7">
          <div className="flex flex-col items-center text-center space-y-3">
            <AnimatedShieldCore />
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Access Zentrix Cyber Shield AI
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              Sign in securely with your Google account to run live threat scans, save PDF security reports, and manage personal or business workspaces.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 text-xs text-red-300">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full py-3 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors disabled:opacity-60 flex items-center justify-center gap-2.5 cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            <span>{loading ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          <div className="pt-4 border-t border-slate-800 space-y-2 text-xs text-slate-400">
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                Zero raw password storage. Sessions are verified cryptographically on the server using short-lived tokens.
              </span>
            </div>
            <p className="text-[11px] text-slate-500 pl-6">
              Developed by Zentrix Digital Solutions. Sensitive OTPs and card numbers are redacted before saving scan summaries.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
