const LABELS = {
  owner: 'Owner',
  write: 'Shared with you (read & write)',
  read: 'Shared with you (read only)',
};

export function RoleBadge({ role }) {
  if (!role) return null;
  return (
    <span className="inline-flex items-center rounded-full border border-ink-200 bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-700 dark:border-ink-700 dark:bg-ink-800 dark:text-ink-300">
      {LABELS[role] ?? role}
    </span>
  );
}
