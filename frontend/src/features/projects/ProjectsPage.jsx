import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../../components/ui/Card.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import { formatDate } from '../../utils/format.js';
import { useProjects, useCreateProject } from './useProjects.js';
import { RoleBadge } from './RoleBadge.jsx';

export default function ProjectsPage() {
  const { data: projects, isLoading, error } = useProjects();
  const create = useCreateProject();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  function handleSubmit(e) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    create.mutate(
      { name: trimmed, description: description.trim() || undefined },
      {
        onSuccess: () => {
          setName('');
          setDescription('');
        },
      },
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
        <p className="text-sm text-ink-500">
          Create a project, upload spreadsheets, and turn each version into a deck.
        </p>
      </div>

      <Card className="p-4">
        <h2 className="mb-3 text-sm font-semibold text-ink-600 dark:text-ink-300">New project</h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Project name"
            className="w-full rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-2 text-sm outline-none focus:border-brand-500"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optional)"
            rows={2}
            className="w-full rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-2 text-sm outline-none focus:border-brand-500"
          />
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={create.isPending || !name.trim()}>
              {create.isPending ? 'Creating…' : 'Create project'}
            </Button>
            {create.isError && <span className="text-sm text-danger">{create.error.message}</span>}
          </div>
        </form>
      </Card>

      <div className="space-y-2">
        {isLoading && <Spinner />}
        {error && <p className="text-sm text-danger">{error.message}</p>}
        {projects?.length === 0 && (
          <p className="text-sm text-ink-500">No projects yet — create one above to get started.</p>
        )}
        {projects?.map((p) => (
          <Card key={p.slug} className="p-4">
            <div className="flex items-center gap-2">
              <Link to={`/projects/${p.slug}`} className="font-medium hover:underline">
                {p.name}
              </Link>
              <RoleBadge role={p.viewer_role} />
            </div>
            {p.description && (
              <p className="mt-1 text-sm text-ink-600 dark:text-ink-300">{p.description}</p>
            )}
            <div className="mt-1 text-xs text-ink-500">Updated {formatDate(p.updated_at)}</div>
          </Card>
        ))}
      </div>
    </div>
  );
}
