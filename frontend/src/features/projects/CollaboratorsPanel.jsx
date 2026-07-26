import { useEffect, useState } from 'react';
import { Card } from '../../components/ui/Card.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import {
  useAddCollaborator,
  useAvailableCollaborators,
  useCollaborators,
  useRemoveCollaborator,
} from './useProjects.js';

// Owners pick an existing user from a dropdown (not a free-text username) as
// a read or write collaborator, and remove one later. Non-owner members see
// a read-only list of who else has access.
export default function CollaboratorsPanel({ slug, isOwner }) {
  const { data: collaborators, isLoading, error } = useCollaborators(slug);
  const { data: available, isLoading: availableLoading } = useAvailableCollaborators(slug, {
    enabled: isOwner,
  });
  const add = useAddCollaborator(slug);
  const remove = useRemoveCollaborator(slug);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState('read');

  // Keep the selection valid as the available list loads/changes.
  useEffect(() => {
    if (!available?.length) {
      setUsername('');
    } else if (!available.some((u) => u.username === username)) {
      setUsername(available[0].username);
    }
  }, [available]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleInvite(e) {
    e.preventDefault();
    if (!username) return;
    add.mutate({ username, role });
  }

  return (
    <Card className="p-4">
      <h2 className="mb-3 text-sm font-semibold text-ink-600 dark:text-ink-300">Collaborators</h2>

      {isLoading && <Spinner />}
      {error && <p className="text-sm text-danger">{error.message}</p>}
      {collaborators?.length === 0 && (
        <p className="text-sm text-ink-500">
          {isOwner ? 'No collaborators yet — invite someone below.' : 'No other collaborators.'}
        </p>
      )}
      <ul className="space-y-1.5">
        {collaborators?.map((c) => (
          <li key={c.user_id} className="flex items-center justify-between text-sm">
            <span>
              {c.username}{' '}
              <span className="text-xs text-ink-500">({c.role === 'write' ? 'read & write' : 'read only'})</span>
            </span>
            {isOwner && (
              <button
                onClick={() => remove.mutate(c.user_id)}
                disabled={remove.isPending}
                className="text-xs text-ink-400 hover:text-danger"
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>

      {isOwner && (
        <form onSubmit={handleInvite} className="mt-4 flex items-center gap-2 border-t border-ink-100 pt-3 dark:border-ink-700">
          {availableLoading ? (
            <Spinner />
          ) : available?.length ? (
            <>
              <select
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-1.5 text-sm outline-none focus:border-brand-500"
              >
                {available.map((u) => (
                  <option key={u.id} value={u.username}>
                    {u.username}
                  </option>
                ))}
              </select>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-900 px-2 py-1.5 text-sm outline-none focus:border-brand-500"
              >
                <option value="read">Read only</option>
                <option value="write">Read &amp; write</option>
              </select>
              <Button type="submit" disabled={add.isPending || !username}>
                {add.isPending ? 'Inviting…' : 'Invite'}
              </Button>
            </>
          ) : (
            <p className="text-sm text-ink-500">
              No other users to invite yet — they need to sign up first.
            </p>
          )}
        </form>
      )}
      {add.isError && <p className="mt-2 text-sm text-danger">{add.error.message}</p>}
    </Card>
  );
}
