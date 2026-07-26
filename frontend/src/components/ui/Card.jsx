export function Card({ className = '', ...props }) {
  return (
    <div
      className={`rounded-lg bg-white dark:bg-ink-800 shadow-card border border-ink-200 dark:border-ink-700 ${className}`}
      {...props}
    />
  );
}
