import { Mark } from './Mark.jsx';

// Two-tone lockup: "Fin" (accent) + "Intelligence" (ink), with an optional
// tagline line underneath spelling out what the product actually does.
export function Wordmark({ tagline = true, markSize = 20, className = '' }) {
  return (
    <div className={className}>
      <div className="flex items-center gap-2">
        <Mark size={markSize} />
        <span className="text-lg font-semibold leading-none tracking-tight">
          <span className="text-brand-500">Fin</span>{' '}
          <span className="text-ink-900 dark:text-ink-50">Intelligence</span>
        </span>
      </div>
      {tagline && (
        <p className="mt-1 text-[11px] leading-snug text-ink-500 dark:text-ink-400">
          Reporting &amp; change-tracking, powered by local AI
        </p>
      )}
    </div>
  );
}
