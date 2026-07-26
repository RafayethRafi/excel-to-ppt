const LABELS = {
  owner: 'Owner',
  write: 'Shared with you (read & write)',
  read: 'Shared with you (read only)',
};

export function RoleBadge({ role }) {
  if (!role) return null;
  return (
    <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-600 dark:bg-ink-700 dark:text-ink-200">
      {LABELS[role] ?? role}
    </span>
  );
}
