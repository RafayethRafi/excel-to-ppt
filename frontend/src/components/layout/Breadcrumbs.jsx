import { Link, useParams } from 'react-router-dom';
import { useProject } from '../../features/projects/useProjects.js';
import { useFile } from '../../features/files/useFiles.js';
import { CellTag } from '../ui/CellTag.jsx';

// Builds the Projects / Project / File / Version N trail from whichever
// params the current route has. Reuses the same cached queries the pages
// themselves fetch with, so this never issues extra requests.
export default function Breadcrumbs() {
  const { slug, fileKey, version } = useParams();
  const { data: project } = useProject(slug);
  const { data: file } = useFile(slug, fileKey);

  const crumbs = [{ label: 'Projects', to: '/' }];
  if (slug) {
    crumbs.push({ label: project?.name ?? slug, to: `/projects/${slug}` });
  }
  if (fileKey) {
    crumbs.push({
      label: file?.display_name ?? fileKey,
      to: `/projects/${slug}/files/${fileKey}`,
    });
  }
  if (version) {
    crumbs.push({ isVersion: true });
  }

  return (
    <nav aria-label="Breadcrumb" className="min-w-0 flex items-center gap-1.5 text-sm">
      {crumbs.map((crumb, i) => {
        const isLast = i === crumbs.length - 1;
        return (
          <span key={i} className="flex items-center gap-1.5 min-w-0">
            {i > 0 && <span className="text-ink-300 dark:text-ink-600">/</span>}
            {crumb.isVersion ? (
              <CellTag>{version}</CellTag>
            ) : isLast || !crumb.to ? (
              <span className="truncate font-medium text-ink-800 dark:text-ink-100">
                {crumb.label}
              </span>
            ) : (
              <Link
                to={crumb.to}
                className="truncate text-ink-500 hover:text-ink-800 dark:hover:text-ink-200 hover:underline"
              >
                {crumb.label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
