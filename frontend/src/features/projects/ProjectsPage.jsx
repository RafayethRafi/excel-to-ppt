import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Folder, ArrowRight, Search, AlertCircle } from 'lucide-react';
import { Card } from '../../components/ui/Card.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import { formatDate } from '../../utils/format.js';
import { useProjects, useCreateProject } from './useProjects.js';
import { RoleBadge } from './RoleBadge.jsx';

const inputClass =
  'w-full rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-2 text-sm text-ink-900 dark:text-ink-100 outline-none focus:border-brand-500';

export default function ProjectsPage() {
  const { data: projects, isLoading, error } = useProjects();
  const create = useCreateProject();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [search, setSearch] = useState('');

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

  const filtered = (projects ?? []).filter((p) => {
    const q = search.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      (p.description ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-12">
      <div className="space-y-1 border-b border-ink-200 pb-5 dark:border-ink-800">
        <h1 className="text-2xl font-bold tracking-tight text-ink-900 dark:text-ink-50">Projects</h1>
        <p className="text-sm text-ink-500">
          Create a project, upload spreadsheets, and turn each version into a deck.
        </p>
      </div>

      <Card className="space-y-4 p-6">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-ink-50">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-brand-50 text-brand-600 dark:bg-brand-900/50 dark:text-brand-300">
            <Plus className="h-4 w-4" />
          </span>
          <h2>New project</h2>
        </div>

        {create.isError && (
          <div className="flex items-center gap-2 rounded-lg bg-danger/10 p-2.5 text-xs font-medium text-danger">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{create.error.message}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-700 dark:text-ink-300">
              Project name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Q4 Revenue Models & Board Summary"
              className={inputClass}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-700 dark:text-ink-300">
              Description (optional)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief overview of spreadsheets and target reporting audience…"
              className={`${inputClass} resize-none`}
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={create.isPending || !name.trim()}
              className="flex items-center gap-1.5 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-brand-600 disabled:opacity-50 disabled:pointer-events-none"
            >
              <Plus className="h-4 w-4" />
              <span>{create.isPending ? 'Creating…' : 'Create project'}</span>
            </button>
          </div>
        </form>
      </Card>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-500">
            All Projects ({projects?.length ?? 0})
          </h2>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter projects…"
              className="w-full rounded-lg border border-ink-200 bg-white py-1.5 pl-8 pr-3 text-xs text-ink-800 outline-none focus:border-brand-500 dark:border-ink-700 dark:bg-ink-800 dark:text-ink-200"
            />
          </div>
        </div>

        {isLoading && <Spinner />}
        {error && <p className="text-sm text-danger">{error.message}</p>}

        {!isLoading && filtered.length === 0 && (
          <div className="rounded-xl border border-dashed border-ink-300 bg-white p-12 text-center text-sm text-ink-500 dark:border-ink-700 dark:bg-ink-800">
            <Folder className="mx-auto mb-2 h-8 w-8 text-ink-300" />
            <p className="font-medium">
              {projects?.length ? 'No projects match your filter.' : 'No projects yet — create one above to get started.'}
            </p>
          </div>
        )}

        <div className="grid gap-4">
          {filtered.map((p) => (
            <Link
              key={p.slug}
              to={`/projects/${p.slug}`}
              className="group flex flex-col justify-between gap-4 rounded-xl border border-ink-200 bg-white p-5 shadow-card transition-all hover:border-brand-300 sm:flex-row sm:items-center dark:border-ink-700 dark:bg-ink-800 dark:hover:border-ink-600"
            >
              <div className="flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-base font-semibold text-ink-900 group-hover:text-brand-600 group-hover:underline dark:text-ink-50 dark:group-hover:text-brand-400">
                    {p.name}
                  </span>
                  <RoleBadge role={p.viewer_role} />
                </div>
                {p.description && (
                  <p className="line-clamp-2 text-xs text-ink-600 dark:text-ink-300">{p.description}</p>
                )}
                <div className="pt-1 text-[11px] text-ink-500">Updated {formatDate(p.updated_at)}</div>
              </div>

              <div className="flex items-center gap-2 self-start text-xs font-semibold text-brand-600 transition-transform group-hover:translate-x-1 sm:self-center dark:text-brand-400">
                <span>Open</span>
                <ArrowRight className="h-4 w-4" />
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
