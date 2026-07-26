import { useNavigate } from 'react-router-dom';
import { toggleTheme } from '../../lib/theme.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Button } from '../ui/Button.jsx';
import Breadcrumbs from './Breadcrumbs.jsx';

export default function TopBar({ onMenuClick }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const initial = user?.username?.[0]?.toUpperCase();

  return (
    <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-ink-200 dark:border-ink-800 bg-ink-50/90 dark:bg-ink-900/90 backdrop-blur px-4 sm:px-6 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <Button
          variant="ghost"
          className="lg:hidden px-2"
          onClick={onMenuClick}
          aria-label="Toggle navigation"
        >
          ☰
        </Button>
        <Breadcrumbs />
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {user && (
          <>
            <span className="hidden items-center gap-2 sm:flex">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-500 text-xs font-semibold text-white">
                {initial}
              </span>
              <span className="text-sm text-ink-600 dark:text-ink-300">{user.username}</span>
            </span>
            <Button variant="ghost" onClick={handleLogout}>
              Logout
            </Button>
          </>
        )}
        <Button variant="ghost" onClick={() => toggleTheme()} aria-label="Toggle theme">
          🌗
        </Button>
      </div>
    </header>
  );
}
