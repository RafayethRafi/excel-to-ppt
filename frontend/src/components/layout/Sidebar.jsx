import { NavLink } from 'react-router-dom';

export default function Sidebar() {
  return (
    <aside className="w-56 shrink-0 border-r border-ink-100 dark:border-ink-800 p-3">
      <div className="px-2 py-3 font-bold text-lg">xl2pptx</div>
      <nav className="mt-2 space-y-1">
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
              isActive
                ? 'bg-brand-500 text-white'
                : 'text-ink-600 dark:text-ink-300 hover:bg-ink-100 dark:hover:bg-ink-800'
            }`
          }
        >
          <span aria-hidden>📁</span>
          Projects
        </NavLink>
      </nav>
    </aside>
  );
}
