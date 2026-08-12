import { Link, useParams } from 'react-router-dom';
import {
  FileSpreadsheet,
  Download,
  Layers,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { api } from '../../lib/api.js';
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
  const latestVersion = versions[0]?.version ?? 0;

  return (
    <div className="mx-auto max-w-4xl space-y-8 pb-12">
      <div className="space-y-1.5 border-b border-ink-200 pb-5 dark:border-ink-800">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 font-mono text-xs font-bold uppercase text-brand-600 dark:bg-brand-900/50 dark:text-brand-300">
            {file.file_type}
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-ink-900 dark:text-ink-50">
            {file.display_name}
          </h1>
        </div>
        <p className="font-mono text-xs text-ink-500">
          {fileKey} · {versions.length} version(s) uploaded
        </p>
      </div>

      {canWrite && (
        <div className="space-y-3 rounded-xl border border-ink-200 bg-white p-6 shadow-card dark:border-ink-700 dark:bg-ink-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-ink-50">
              <FileSpreadsheet className="h-4 w-4 text-brand-500" />
              <span>Upload new version (creates v{latestVersion + 1})</span>
            </h2>
            <span className="text-xs text-ink-500">
              Auto-generates deck, report, &amp; knowledge graph diff
            </span>
          </div>
          <FileUpload
            label="Upload new version"
            busy={upload.isPending}
            onUpload={(f) => upload.mutate(f)}
          />
          {upload.isError && <p className="text-sm text-danger">{upload.error.message}</p>}
        </div>
      )}

      <div className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-500">
          Version History
        </h2>
        <div className="space-y-3">
          {versions.map((v) => {
            const done = v.status === 'completed';
            const failed = v.status === 'failed';
            return (
              <div
                key={v.version}
                className={`rounded-xl border p-5 shadow-card transition-all ${
                  failed
                    ? 'border-danger/40 bg-danger/5 dark:bg-danger/10'
                    : 'border-ink-200 bg-white hover:border-brand-300 dark:border-ink-700 dark:bg-ink-800 dark:hover:border-ink-600'
                }`}
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="flex flex-wrap items-center gap-3">
                    <CellTag>{v.version}</CellTag>
                    <Badge tone={v.status}>{v.status}</Badge>
                    <span className="font-mono text-xs text-ink-500">{formatDate(v.created_at)}</span>
                  </div>

                  {done && (
                    <div className="flex items-center gap-3">
                      <a
                        href={api.pptxUrl(slug, fileKey, v.version)}
                        className="flex items-center gap-1.5 rounded-lg border border-ink-200 px-3 py-1.5 text-xs font-medium text-ink-700 transition-colors hover:bg-ink-100 dark:border-ink-700 dark:text-ink-200 dark:hover:bg-ink-700"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download .pptx</span>
                      </a>
                      <Link
                        to={`/projects/${slug}/files/${fileKey}/versions/${v.version}`}
                        className="flex items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-brand-600"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        <span>View deck &amp; workspace</span>
                      </Link>
                    </div>
                  )}
                </div>

                {failed && v.error && (
                  <div className="mt-3 flex items-start gap-2 border-t border-danger/20 pt-3 text-xs text-danger">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <span className="font-semibold">Processing error: </span>
                      <span>{v.error}</span>
                    </div>
                  </div>
                )}

                {done && v.has_changes && (
                  <div className="mt-2.5 flex items-center gap-1.5 border-t border-ink-100 pt-2 text-xs text-ink-600 dark:border-ink-700/60 dark:text-ink-300">
                    <Sparkles className="h-3.5 w-3.5 text-edit-500" />
                    <span>A change analysis &amp; variance diff report is available for this version.</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
