import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Sun, Moon } from 'lucide-react';
import { toggleTheme, isDark } from '../../lib/theme.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Mark } from '../ui/Mark.jsx';
import Breadcrumbs from './Breadcrumbs.jsx';

export default function TopBar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [dark, setDark] = useState(() => isDark());

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const initial = user?.username?.[0]?.toUpperCase();

  return (
    <header className="sticky top-0 z-10 flex h-14 items-center justify-between gap-3 border-b border-ink-200 dark:border-ink-800 bg-white/80 dark:bg-ink-900/80 backdrop-blur-md px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        {/* Brand lockup — links home now that the sidebar is gone. */}
        <Link to="/" className="flex shrink-0 items-center gap-2 select-none" aria-label="Fin Intelligence — home">
          <span className="flex items-center justify-center rounded-md border border-brand-200 bg-brand-50 p-1 dark:border-brand-700 dark:bg-brand-900/30">
            <Mark size={20} />
          </span>
          <span className="hidden items-center gap-1 text-base font-semibold leading-none tracking-tight sm:flex">
            <span className="text-brand-500 dark:text-brand-400">Fin</span>
            <span className="text-ink-900 dark:text-ink-50">Intelligence</span>
          </span>
        </Link>

        <span className="hidden h-5 w-px shrink-0 bg-ink-200 dark:bg-ink-700 sm:block" />

        <Breadcrumbs />
      </div>

      <div className="flex shrink-0 items-center gap-3">
        {user && (
          <span className="hidden items-center gap-2 rounded-full border border-ink-200/60 bg-ink-100/70 px-2 py-1 sm:flex dark:border-ink-700/60 dark:bg-ink-800/70">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-500 text-xs font-semibold text-white">
              {initial}
            </span>
            <span className="text-xs font-medium text-ink-700 dark:text-ink-200">
              {user.username}
            </span>
          </span>
        )}

        <button
          onClick={() => setDark(toggleTheme())}
          className="rounded-lg p-1.5 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-100"
          title={`Switch to ${dark ? 'light' : 'dark'} mode`}
          aria-label="Toggle theme"
        >
          {dark ? (
            <Sun className="h-4 w-4 text-edit-500" />
          ) : (
            <Moon className="h-4 w-4 text-brand-600" />
          )}
        </button>

        {user && (
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-600 transition-colors hover:bg-ink-100 hover:text-danger dark:text-ink-400 dark:hover:bg-ink-800"
            title="Log out"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Log out</span>
          </button>
        )}
      </div>
    </header>
  );
}
