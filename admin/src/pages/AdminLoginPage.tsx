import { useState, type FormEvent } from 'react';
import { AlertTriangle, Lock, LogIn, ShieldCheck } from 'lucide-react';
import { adminSupabase, isAdminSupabaseConfigured } from '../lib/supabase';

interface AdminLoginPageProps {
  accessError?: string | null;
  onSignedIn: () => void;
}

export function AdminLoginPage({ accessError, onSignedIn }: AdminLoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePasswordLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminSupabase) {
      setError('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in admin/.env.');
      return;
    }
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Enter both email and password.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const { error: signInErr } = await adminSupabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (signInErr) {
        setError(signInErr.message);
        return;
      }
      onSignedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (!adminSupabase) return;
    setSubmitting(true);
    setError(null);
    try {
      const { error: oauthErr } = await adminSupabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (oauthErr) setError(oauthErr.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const shownError = error || accessError || null;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAFAF9] px-4 py-8 text-[#1C1917]">
      <div className="w-full max-w-md rounded-md border border-[#E7E5E4] bg-white p-6">
        <div className="flex items-center gap-3 border-b border-[#E7E5E4] pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded bg-[#C2410C] text-sm font-bold text-white">
            DD
          </div>
          <div>
            <h1 className="text-lg font-bold text-[#1C1917]">
              Dhaba Dost Admin
            </h1>
            <p className="text-xs text-[#57534E]">
              Platform Control Plane &middot; Active admins only
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2 rounded border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-xs font-semibold text-[#15803D]">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>Access verified against platform_admins on every request</span>
        </div>

        {!isAdminSupabaseConfigured && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-sm text-[#B91C1C]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <div className="font-semibold">Missing Supabase configuration</div>
              <div className="mt-0.5 text-xs">
                Copy <code className="font-mono">admin/.env.example</code> to{' '}
                <code className="font-mono">admin/.env</code> with your project URL and publishable anon key.
              </div>
            </div>
          </div>
        )}

        {shownError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-sm font-medium text-[#B91C1C]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{shownError}</span>
          </div>
        )}

        <form onSubmit={handlePasswordLogin} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="admin-email"
              className="mb-1 block text-sm font-semibold text-[#1C1917]"
            >
              Admin Email
            </label>
            <input
              id="admin-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@dhabadost.in"
              className="min-h-[48px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:border-[#C2410C]"
            />
          </div>

          <div>
            <label
              htmlFor="admin-password"
              className="mb-1 block text-sm font-semibold text-[#1C1917]"
            >
              Password
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="min-h-[48px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:border-[#C2410C]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || !isAdminSupabaseConfigured}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded bg-[#C2410C] px-4 text-sm font-semibold text-white hover:bg-[#9A3412] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogIn className="h-4 w-4" />
            <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
          </button>
        </form>

        <div className="my-4 flex items-center gap-3 text-xs text-[#78716C]">
          <div className="h-px flex-1 bg-[#E7E5E4]" />
          <span>OR</span>
          <div className="h-px flex-1 bg-[#E7E5E4]" />
        </div>

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={submitting || !isAdminSupabaseConfigured}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded border border-[#D6D3D1] bg-white px-4 text-sm font-semibold text-[#1C1917] hover:bg-[#F5F5F4] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Lock className="h-4 w-4 text-[#57534E]" />
          <span>Continue with Google</span>
        </button>
      </div>
    </div>
  );
}
