// Status badge with color per conversion/change status.
const TONES = {
  pending: 'bg-ink-100 text-ink-600 dark:bg-ink-700 dark:text-ink-200',
  processing: 'bg-brand-100 text-brand-700',
  completed: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-700',
  cancelled: 'bg-ink-100 text-ink-500',
  initial: 'bg-ink-100 text-ink-600 dark:bg-ink-700 dark:text-ink-200',
  modified: 'bg-amber-100 text-amber-700',
  structural: 'bg-violet-100 text-violet-700',
  no_change: 'bg-ink-100 text-ink-500',
};

export function Badge({ tone = 'pending', children }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone] ?? TONES.pending}`}>
      {children ?? tone}
    </span>
  );
}
