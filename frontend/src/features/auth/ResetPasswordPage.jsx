import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import AuthTopBar from '../../components/layout/AuthTopBar.jsx';
import { api } from '../../lib/api.js';

const inputClass =
  'w-full rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-2 text-sm text-ink-900 dark:text-ink-100 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500';

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.resetPassword(token, password);
      navigate('/login', { replace: true, state: { resetDone: true } });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-ink-50 dark:bg-ink-900">
      <AuthTopBar />
      <main className="flex flex-1 items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-sm rounded-xl border border-ink-200 border-b-4 border-b-brand-500 bg-white p-6 shadow-card dark:border-ink-700 dark:border-b-brand-500 dark:bg-ink-800">
          <div>
            <h2 className="text-lg font-semibold text-ink-900 dark:text-ink-50">
              Set a new password
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">
              Choose a strong password for your Fin Intelligence account.
            </p>
          </div>

          {!token ? (
            <p className="mt-4 text-sm text-danger">
              This link is missing its reset token. Request a new one from the{' '}
              <Link to="/forgot-password" className="text-brand-500 hover:underline">
                forgot password
              </Link>{' '}
              page.
            </p>
          ) : (
            <>
              {error && (
                <div className="mt-4 flex items-center gap-2 rounded-lg bg-danger/10 p-2.5 text-xs font-medium text-danger">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-4 space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-700 dark:text-ink-300">
                    New Password
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="••••••••"
                    className={inputClass}
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || !password}
                  className="w-full rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-brand-600 disabled:pointer-events-none disabled:opacity-50"
                >
                  {submitting ? 'Updating…' : 'Set new password'}
                </button>
              </form>
            </>
          )}

          <div className="pt-4 text-center text-xs text-ink-500">
            <Link to="/login" className="text-brand-600 hover:underline dark:text-brand-400">
              Back to log in
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
