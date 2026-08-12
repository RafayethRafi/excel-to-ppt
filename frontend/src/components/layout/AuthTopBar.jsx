import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Sun, Moon } from 'lucide-react';
import { toggleTheme, isDark } from '../../lib/theme.js';
import { Mark } from '../ui/Mark.jsx';

// Slim header for the signed-out pages: brand lockup + theme toggle only
// (no breadcrumbs / user / logout — there's no session yet). Mirrors the
// in-app TopBar so signing in doesn't feel like a different product.
export default function AuthTopBar() {
  const [dark, setDark] = useState(() => isDark());

  return (
    <header className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-ink-200 dark:border-ink-800 bg-white/80 dark:bg-ink-900/80 px-4 backdrop-blur-md sm:px-6">
      <Link to="/login" className="flex select-none items-center gap-2" aria-label="Fin Intelligence — home">
        <span className="flex items-center justify-center rounded-md border border-brand-200 bg-brand-50 p-1 dark:border-brand-700 dark:bg-brand-900/30">
          <Mark size={20} />
        </span>
        <span className="flex items-center gap-1 text-base font-semibold leading-none tracking-tight">
          <span className="text-brand-500 dark:text-brand-400">Fin</span>
          <span className="text-ink-900 dark:text-ink-50">Intelligence</span>
        </span>
      </Link>

      <button
        onClick={() => setDark(toggleTheme())}
        className="rounded-lg p-1.5 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-100"
        title={`Switch to ${dark ? 'light' : 'dark'} mode`}
        aria-label="Toggle theme"
      >
        {dark ? <Sun className="h-4 w-4 text-edit-500" /> : <Moon className="h-4 w-4 text-brand-600" />}
      </button>
    </header>
  );
}
