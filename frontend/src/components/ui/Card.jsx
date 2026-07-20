export function Card({ className = '', ...props }) {
  return (
    <div
      className={`rounded-xl bg-white dark:bg-ink-800 shadow-card border border-ink-100 dark:border-ink-700 ${className}`}
      {...props}
    />
  );
}
