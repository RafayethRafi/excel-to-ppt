import { NavLink, useParams } from 'react-router-dom';
import { useProject } from '../../features/projects/useProjects.js';
import { Wordmark } from '../ui/Wordmark.jsx';

export default function Sidebar({ open, onClose }) {
  const { slug } = useParams();
  const { data: project } = useProject(slug);

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-20 bg-ink-900/40 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-60 shrink-0 flex-col border-r border-ink-200 dark:border-ink-800 bg-ink-50 dark:bg-ink-900 bg-rule dark:bg-rule-dark transition-transform lg:static lg:z-auto lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-4 py-4">
          <Wordmark />
        </div>

        <nav className="px-2">
          <NavLink
            to="/"
            end
            onClick={onClose}
            className={({ isActive }) =>
              `flex items-center gap-2.5 border-l-[3px] px-3 py-2 text-sm font-medium transition ${
                isActive
                  ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-brand-200'
                  : 'border-transparent text-ink-600 dark:text-ink-300 hover:bg-ink-100 dark:hover:bg-ink-800'
              }`
            }
          >
            <span aria-hidden>📁</span>
            Projects
          </NavLink>
        </nav>

        {slug && (
          <div className="mt-4 px-4">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-400 dark:text-ink-500">
              Current project
            </div>
            <NavLink
              to={`/projects/${slug}`}
              onClick={onClose}
              className="mt-1.5 block truncate rounded-md px-1 py-1 text-sm font-medium text-ink-800 dark:text-ink-100 hover:text-brand-600 dark:hover:text-brand-300"
              title={project?.name ?? slug}
            >
              {project?.name ?? slug}
            </NavLink>
          </div>
        )}
      </aside>
    </>
  );
}
