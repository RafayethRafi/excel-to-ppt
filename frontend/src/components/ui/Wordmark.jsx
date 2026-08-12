import { Mark } from './Mark.jsx';

// Two-tone lockup: "Fin" (accent) + "Intelligence" (ink), with an optional
// tagline line underneath spelling out what the product actually does. The
// glyph sits in a boxed brand chip to read as a small ledger stamp.
export function Wordmark({ tagline = true, markSize = 20, className = '' }) {
  return (
    <div className={`flex items-center gap-2.5 select-none ${className}`}>
      <span className="flex shrink-0 items-center justify-center rounded-md border border-brand-200 bg-brand-50 p-1 dark:border-brand-700 dark:bg-brand-900/30">
        <Mark size={markSize} />
      </span>
      <div className="flex flex-col">
        <span className="flex items-center gap-1 text-base font-semibold leading-none tracking-tight">
          <span className="text-brand-500 dark:text-brand-400">Fin</span>
          <span className="text-ink-900 dark:text-ink-50">Intelligence</span>
        </span>
        {tagline && (
          <p className="mt-1 text-[11px] leading-snug text-ink-500 dark:text-ink-400">
            Reporting &amp; change-tracking, powered by local AI
          </p>
        )}
      </div>
    </div>
  );
}
