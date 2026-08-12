import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import AuthTopBar from '../../components/layout/AuthTopBar.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

const inputClass =
  'w-full rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-2 text-sm text-ink-900 dark:text-ink-100 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500';

export default function SignupPage() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signup(username.trim(), email.trim(), password);
      navigate('/', { replace: true });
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
              Create an account.
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">
              Turn spreadsheets into PowerPoint decks &amp; PDF reports.
            </p>
          </div>

          {error && (
            <div className="mt-4 flex items-center gap-2 rounded-lg bg-danger/10 p-2.5 text-xs font-medium text-danger">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-700 dark:text-ink-300">
                Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                className={inputClass}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink-700 dark:text-ink-300">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                className={inputClass}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink-700 dark:text-ink-300">
                Password (min. 8 chars)
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !username || !email || !password}
              className="w-full rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-brand-600 disabled:pointer-events-none disabled:opacity-50"
            >
              {submitting ? 'Creating account…' : 'Sign up'}
            </button>
          </form>

          <div className="pt-4 text-center text-xs text-ink-500">
            Already have an account?{' '}
            <Link to="/login" className="font-semibold text-brand-600 hover:underline dark:text-brand-400">
              Log in
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
