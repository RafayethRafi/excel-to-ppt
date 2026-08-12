const VARIANTS = {
  primary: 'bg-brand-500 hover:bg-brand-600 text-white shadow-sm',
  secondary: 'bg-ink-100 hover:bg-ink-200 text-ink-900 dark:bg-ink-700 dark:text-ink-100 dark:hover:bg-ink-600',
  ghost: 'hover:bg-ink-100 dark:hover:bg-ink-800 text-ink-700 dark:text-ink-200',
  danger: 'bg-danger hover:opacity-90 text-white shadow-sm',
};

export function Button({ variant = 'primary', className = '', ...props }) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-50 disabled:pointer-events-none ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}
