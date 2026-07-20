import { toggleTheme } from '../../lib/theme.js';
import { Button } from '../ui/Button.jsx';

export default function TopBar() {
  return (
    <header className="flex items-center justify-end border-b border-ink-100 dark:border-ink-800 px-6 py-3">
      <Button variant="ghost" onClick={() => toggleTheme()} aria-label="Toggle theme">
        🌗
      </Button>
    </header>
  );
}
