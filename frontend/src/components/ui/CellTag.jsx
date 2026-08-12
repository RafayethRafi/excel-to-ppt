// The ledger's signature mark: a version number rendered like a spreadsheet
// cell reference (e.g. a ruled "B3" tag) instead of a generic pill badge.
export function CellTag({ children, className = '' }) {
  return (
    <span
      className={`inline-flex select-none items-center rounded-[3px] border border-ink-300 dark:border-ink-600 bg-ink-100 dark:bg-ink-800 px-1.5 py-0.5 font-mono text-[11px] font-semibold uppercase leading-none tracking-wide text-ink-800 dark:text-ink-100 shadow-sm ${className}`}
    >
      v{children}
    </span>
  );
}
