import { Link, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Card } from '../../components/ui/Card.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { CellTag } from '../../components/ui/CellTag.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import { formatDate } from '../../utils/format.js';
import FileUpload from './FileUpload.jsx';
import { useFile, useUploadFile } from './useFiles.js';
import { useProject } from '../projects/useProjects.js';

export default function FileDetailPage() {
  const { slug, fileKey } = useParams();
  const { data: file, isLoading, error } = useFile(slug, fileKey);
  const upload = useUploadFile(slug);
  const { data: project } = useProject(slug);
  const canWrite = project?.viewer_role !== 'read';

  if (isLoading) return <Spinner />;
  if (error) return <p className="text-sm text-danger">{error.message}</p>;
  if (!file) return <p className="text-sm text-danger">File not found.</p>;

  // Newest version first.
  const versions = [...(file.versions ?? [])].sort((a, b) => b.version - a.version);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{file.display_name}</h1>
        <p className="text-sm text-ink-500">
          {file.file_type?.toUpperCase()} · {versions.length} version(s)
        </p>
      </div>

      {canWrite && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink-600 dark:text-ink-300">
            Upload new version
          </h2>
          <FileUpload
            label="Upload new version"
            busy={upload.isPending}
            onUpload={(f) => upload.mutate(f)}
          />
          {upload.isError && <p className="mt-2 text-sm text-danger">{upload.error.message}</p>}
        </section>
      )}

      <section>
        <h2 className="mb-2 text-sm font-semibold text-ink-600 dark:text-ink-300">
          Version history
        </h2>
        <div className="space-y-2">
          {versions.map((v) => {
            const done = v.status === 'completed';
            return (
              <Card key={v.version} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <CellTag>{v.version}</CellTag>
                    <Badge tone={v.status}>{v.status}</Badge>
                    <span className="text-xs text-ink-500">{formatDate(v.created_at)}</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    {done && (
                      <>
                        <Link
                          to={`/projects/${slug}/files/${fileKey}/versions/${v.version}`}
                          className="text-brand-500 hover:underline"
                        >
                          View deck
                        </Link>
                        <a
                          href={api.pptxUrl(slug, fileKey, v.version)}
                          className="text-brand-500 hover:underline"
                        >
                          Download .pptx
                        </a>
                      </>
                    )}
                  </div>
                </div>
                {v.status === 'failed' && v.error && (
                  <p className="mt-2 text-sm text-danger">{v.error}</p>
                )}
                {done && v.has_changes && (
                  <p className="mt-2 text-xs text-ink-500">A change analysis is available for this version.</p>
                )}
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}
