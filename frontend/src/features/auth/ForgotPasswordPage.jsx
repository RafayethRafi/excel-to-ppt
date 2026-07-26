import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../../components/ui/Card.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { api } from '../../lib/api.js';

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
    <div className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-xl font-semibold tracking-tight">Reset your password</h1>
        {sent ? (
          <p className="mt-3 text-sm text-ink-600 dark:text-ink-300">
            If that email has an account, a reset link was sent. Check your inbox.
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-ink-500">
              Enter your account email and we'll send you a reset link.
            </p>
            <form onSubmit={handleSubmit} className="mt-5 space-y-3">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                autoComplete="email"
                className="w-full rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-2 text-sm outline-none focus:border-brand-500"
              />
              <Button type="submit" className="w-full" disabled={submitting || !email.trim()}>
                {submitting ? 'Sending…' : 'Send reset link'}
              </Button>
              {error && <p className="text-sm text-danger">{error}</p>}
            </form>
          </>
        )}
        <p className="mt-4 text-center text-sm text-ink-500">
          <Link to="/login" className="text-brand-500 hover:underline">Back to log in</Link>
        </p>
      </Card>
    </div>
  );
}
