import { useEffect, useState } from 'react';
import { Users, UserPlus, Trash2 } from 'lucide-react';
import { Card } from '../../components/ui/Card.jsx';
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
    <Card className="space-y-4 p-6">
      <div className="flex items-center justify-between border-b border-ink-200/80 pb-3 dark:border-ink-700/80">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-ink-50">
          <Users className="h-4 w-4 text-brand-500" />
          <span>Collaborators ({collaborators?.length ?? 0})</span>
        </h2>
      </div>

      {isLoading && <Spinner />}
      {error && <p className="text-sm text-danger">{error.message}</p>}
      {collaborators?.length === 0 && (
        <p className="text-xs text-ink-500">
          {isOwner ? 'No collaborators yet — invite someone below.' : 'No other collaborators.'}
        </p>
      )}

      {collaborators?.length > 0 && (
        <div className="divide-y divide-ink-100 dark:divide-ink-700/50">
          {collaborators.map((c) => (
            <div key={c.user_id} className="flex items-center justify-between py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink-300 text-[10px] font-semibold text-ink-800">
                  {c.username?.[0]?.toUpperCase()}
                </span>
                <span className="text-ink-800 dark:text-ink-200">{c.username}</span>
                <span className="text-ink-400">
                  ({c.role === 'write' ? 'read & write' : 'read only'})
                </span>
              </div>
              {isOwner && (
                <button
                  onClick={() => remove.mutate(c.user_id)}
                  disabled={remove.isPending}
                  className="p-1 text-ink-400 transition-colors hover:text-danger"
                  title="Remove collaborator"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {isOwner && (
        <form
          onSubmit={handleInvite}
          className="flex flex-col gap-2 border-t border-ink-100 pt-3 sm:flex-row dark:border-ink-700/50"
        >
          {availableLoading ? (
            <Spinner />
          ) : available?.length ? (
            <>
              <select
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-brand-500 dark:border-ink-700 dark:bg-ink-900"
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
                className="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-brand-500 dark:border-ink-700 dark:bg-ink-900"
              >
                <option value="read">Read only</option>
                <option value="write">Read &amp; write</option>
              </select>
              <button
                type="submit"
                disabled={add.isPending || !username}
                className="flex items-center justify-center gap-1 rounded-lg bg-ink-100 px-3 py-1.5 text-xs font-medium text-ink-800 transition-colors hover:bg-brand-500 hover:text-white disabled:opacity-50 dark:bg-ink-700 dark:text-ink-100"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{add.isPending ? 'Inviting…' : 'Invite'}</span>
              </button>
            </>
          ) : (
            <p className="text-xs text-ink-500">
              No other users to invite yet — they need to sign up first.
            </p>
          )}
        </form>
      )}
      {add.isError && <p className="text-sm text-danger">{add.error.message}</p>}
    </Card>
  );
}
