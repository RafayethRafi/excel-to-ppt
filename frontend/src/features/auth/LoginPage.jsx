import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, FileSpreadsheet, Sparkles, GitCompare, Network } from 'lucide-react';
import AuthTopBar from '../../components/layout/AuthTopBar.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

const inputClass =
  'w-full rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-2 text-sm text-ink-900 dark:text-ink-100 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500';

const FEATURES = [
  {
    Icon: FileSpreadsheet,
    title: 'Decks & reports, automatically',
    desc: 'Upload an .xlsx or .csv and get an AI-designed PowerPoint deck plus a PDF analysis report.',
  },
  {
    Icon: Sparkles,
    title: 'Edit by chatting',
    desc: 'Ask the assistant to restyle slides, reword sections, or adjust figures — no manual formatting.',
  },
  {
    Icon: GitCompare,
    title: 'Version-aware change tracking',
    desc: 'Re-upload a file and see exactly what changed, with an automatic variance analysis.',
  },
  {
    Icon: Network,
    title: 'Insight knowledge graph',
    desc: 'Explore how insights, sheets, and charts connect across every version of your data.',
  },
];

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(username.trim(), password);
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
        <div className="grid w-full max-w-5xl items-center gap-10 lg:grid-cols-2 lg:gap-16">
          {/* Product story — beside the form on desktop, below it on mobile. */}
          <div className="order-2 space-y-6 lg:order-1">
            <div className="space-y-3">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-brand-700 dark:border-brand-700 dark:bg-brand-900/30 dark:text-brand-300">
                <Sparkles className="h-3 w-3" />
                Powered by a local AI engine
              </span>
              <h1 className="text-3xl font-bold leading-tight tracking-tight text-ink-900 dark:text-ink-50">
                From spreadsheet to boardroom in minutes.
              </h1>
              <p className="text-sm text-ink-600 dark:text-ink-300">
                Fin Intelligence turns your Excel and CSV files into AI-designed decks and analysis
                reports — then keeps every version in sync.
              </p>
            </div>

            <ul className="space-y-4">
              {FEATURES.map(({ Icon, title, desc }) => (
                <li key={title} className="flex gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-900/40 dark:text-brand-300">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-ink-900 dark:text-ink-50">{title}</p>
                    <p className="text-xs leading-relaxed text-ink-600 dark:text-ink-400">{desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* Login form — first on mobile, right column on desktop. */}
          <div className="order-1 flex justify-center lg:order-2 lg:justify-end">
            <div className="w-full max-w-sm rounded-xl border border-ink-200 border-b-4 border-b-brand-500 bg-white p-6 shadow-card dark:border-ink-700 dark:border-b-brand-500 dark:bg-ink-800">
              <div>
                <h2 className="text-lg font-semibold text-ink-900 dark:text-ink-50">
                  Log in to your projects.
                </h2>
                <p className="mt-0.5 text-xs text-ink-500">
                  Access reporting decks &amp; automated change tracking.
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
                    placeholder="your_username"
                    className={inputClass}
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="block text-xs font-medium text-ink-700 dark:text-ink-300">
                      Password
                    </label>
                    <Link
                      to="/forgot-password"
                      className="text-xs text-brand-600 hover:underline dark:text-brand-400"
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    className={inputClass}
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || !username || !password}
                  className="flex w-full items-center justify-center rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-brand-600 disabled:pointer-events-none disabled:opacity-50"
                >
                  {submitting ? 'Logging in…' : 'Log in'}
                </button>
              </form>

              <div className="pt-4 text-center text-xs text-ink-500">
                No account?{' '}
                <Link to="/signup" className="font-semibold text-brand-600 hover:underline dark:text-brand-400">
                  Sign up
                </Link>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
