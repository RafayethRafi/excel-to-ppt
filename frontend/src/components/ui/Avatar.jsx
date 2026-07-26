import { Mark } from './Mark.jsx';

// Shared avatar chip: a user's initial in a teal circle, or (variant="ai")
// the product's mark in a matching circle — used in the top bar and chat.
export function Avatar({ variant = 'user', initial, size = 24, className = '' }) {
  const style = { width: size, height: size };
  if (variant === 'ai') {
    return (
      <span
        className={`flex shrink-0 items-center justify-center rounded-full bg-brand-50 dark:bg-brand-700/30 ${className}`}
        style={style}
      >
        <Mark size={Math.round(size * 0.6)} />
      </span>
    );
  }
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full bg-brand-500 text-xs font-semibold text-white ${className}`}
      style={style}
    >
      {initial}
    </span>
  );
}
