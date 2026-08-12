export function Card({ className = '', ...props }) {
  return (
    <div
      className={`rounded-xl bg-white dark:bg-ink-800/60 shadow-card border border-ink-200 dark:border-ink-700/80 ${className}`}
      {...props}
    />
  );
}
