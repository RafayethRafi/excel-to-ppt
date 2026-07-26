// The ledger's signature mark: a version number rendered like a spreadsheet
// cell reference (e.g. a ruled "B3" tag) instead of a generic pill badge.
export function CellTag({ children, className = '' }) {
  return (
    <span
      className={`inline-flex items-center rounded-[3px] border border-ink-300 dark:border-ink-600 bg-ink-50 dark:bg-ink-800 px-1.5 py-0.5 font-mono text-xs font-medium leading-none text-ink-700 dark:text-ink-200 ${className}`}
    >
      v{children}
    </span>
  );
}
