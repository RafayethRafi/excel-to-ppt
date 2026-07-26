// Status badge with color per conversion/change status.
const TONES = {
  pending: 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300',
  processing: 'bg-brand-100 text-brand-700 dark:bg-brand-700/40 dark:text-brand-200',
  completed: 'bg-[#E6EEE8] text-[#2F5C3D] dark:bg-[#2F5C3D]/30 dark:text-[#8FC29E]',
  failed: 'bg-[#F5E4DC] text-[#8B3A24] dark:bg-[#8B3A24]/30 dark:text-[#E4A188]',
  cancelled: 'bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400',
  initial: 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300',
  modified: 'bg-edit-100 text-edit-600 dark:bg-edit-600/30 dark:text-edit-100',
  structural: 'bg-ink-200 text-ink-700 dark:bg-ink-700 dark:text-ink-200',
  no_change: 'bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400',
};

export function Badge({ tone = 'pending', children }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone] ?? TONES.pending}`}>
      {children ?? tone}
    </span>
  );
}
