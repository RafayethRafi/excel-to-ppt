export function Spinner({ className = '' }) {
  return (
    <span
      className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-ink-300 border-t-brand-500 ${className}`}
      role="status"
      aria-label="Loading"
    />
  );
}
