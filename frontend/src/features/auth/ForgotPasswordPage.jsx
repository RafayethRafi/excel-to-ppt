import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import AuthTopBar from '../../components/layout/AuthTopBar.jsx';
import { api } from '../../lib/api.js';

const inputClass =
  'w-full rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-2 text-sm text-ink-900 dark:text-ink-100 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      // Backend always returns the same generic response, whether or not the
      // email exists — nothing here should reveal which one happened.
      await api.forgotPassword(email.trim());
      setSent(true);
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
              Reset your password
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">
              We will send you a secure link to reset your credentials.
            </p>
          </div>

          {sent ? (
            <div className="mt-4 space-y-4">
              <div className="flex items-start gap-2 rounded-lg bg-[#E6EEE8] p-3 text-xs leading-relaxed text-[#2F5C3D] dark:bg-[#1E3326] dark:text-[#A3D9B1]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>If that email has an account, a reset link was sent. Check your inbox.</span>
              </div>
              <Link
                to="/login"
                className="block w-full rounded-lg bg-ink-100 px-4 py-2 text-center text-xs font-medium text-ink-800 hover:bg-ink-200 dark:bg-ink-700 dark:text-ink-100"
              >
                Back to log in
              </Link>
            </div>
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
                    Email address
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    className={inputClass}
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || !email.trim()}
                  className="w-full rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-brand-600 disabled:pointer-events-none disabled:opacity-50"
                >
                  {submitting ? 'Sending link…' : 'Send reset link'}
                </button>

                <div className="text-center text-xs">
                  <Link
                    to="/login"
                    className="text-ink-500 hover:text-ink-800 hover:underline dark:hover:text-ink-200"
                  >
                    Back to log in
                  </Link>
                </div>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
