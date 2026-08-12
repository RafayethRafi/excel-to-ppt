// Status badge with color per conversion/change status.
const TONES = {
  pending:
    'bg-edit-50 text-edit-600 border-edit-100 dark:bg-edit-900/30 dark:text-edit-500 dark:border-edit-700 animate-pulse',
  processing:
    'bg-edit-50 text-edit-600 border-edit-100 dark:bg-edit-900/30 dark:text-edit-500 dark:border-edit-700',
  completed:
    'bg-[#E6EEE8] text-[#2F5C3D] border-[#A8C7B0] dark:bg-[#1E3326] dark:text-[#A3D9B1] dark:border-[#2F5C3D]',
  failed:
    'bg-[#F5E4DC] text-[#8B3A24] border-[#E2B3A3] dark:bg-[#3D1E18] dark:text-[#F0A997] dark:border-[#8B3A24]',
  cancelled: 'bg-ink-100 text-ink-500 border-ink-200 dark:bg-ink-800 dark:text-ink-400 dark:border-ink-700',
  initial: 'bg-ink-100 text-ink-600 border-ink-200 dark:bg-ink-800 dark:text-ink-400 dark:border-ink-700',
  modified: 'bg-edit-100 text-edit-600 border-edit-500/30 font-semibold',
  structural: 'bg-brand-50 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-300 dark:border-brand-700',
  no_change: 'bg-ink-100 text-ink-500 border-ink-200 dark:bg-ink-800 dark:text-ink-400 dark:border-ink-700',
};

export function Badge({ tone = 'pending', children }) {
  const styles = TONES[tone] ?? TONES.pending;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${styles}`}
    >
      {tone === 'processing' && (
        <span className="mr-1.5 h-1.5 w-1.5 animate-ping rounded-full bg-edit-500" />
      )}
      {children ?? tone}
    </span>
  );
}
