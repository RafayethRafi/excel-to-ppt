import { Link } from 'react-router-dom';
import { Button } from '../components/ui/Button.jsx';

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <span className="rounded border border-ink-300 dark:border-ink-600 bg-ink-100 dark:bg-ink-800 px-3 py-1 font-mono text-sm text-ink-500 dark:text-ink-400">
        #REF!
      </span>
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-sm text-ink-500">
        Nothing's linked to this address. It may have moved, or never existed.
      </p>
      <Link to="/">
        <Button>Back to projects</Button>
      </Link>
    </div>
  );
}
