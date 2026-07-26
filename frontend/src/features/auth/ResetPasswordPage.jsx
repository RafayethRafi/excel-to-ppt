import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Card } from '../../components/ui/Card.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { api } from '../../lib/api.js';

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
    <div className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-xl font-semibold tracking-tight">Set a new password</h1>
        {!token ? (
          <p className="mt-3 text-sm text-danger">
            This link is missing its reset token. Request a new one from the{' '}
            <Link to="/forgot-password" className="text-brand-500 hover:underline">
              forgot password
            </Link>{' '}
            page.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-3">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="New password (min. 8 characters)"
              autoComplete="new-password"
              className="w-full rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-2 text-sm outline-none focus:border-brand-500"
            />
            <Button type="submit" className="w-full" disabled={submitting || !password}>
              {submitting ? 'Saving…' : 'Set new password'}
            </Button>
            {error && <p className="text-sm text-danger">{error}</p>}
          </form>
        )}
        <p className="mt-4 text-center text-sm text-ink-500">
          <Link to="/login" className="text-brand-500 hover:underline">Back to log in</Link>
        </p>
      </Card>
    </div>
  );
}
