import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FileSpreadsheet, List, Network, ArrowRight } from 'lucide-react';
import { Card } from '../../components/ui/Card.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import { CellTag } from '../../components/ui/CellTag.jsx';
import FileUpload from '../files/FileUpload.jsx';
import { useFiles, useUploadFile } from '../files/useFiles.js';
import ChatPanel from '../files/ChatPanel.jsx';
import { useProject } from './useProjects.js';
import CollaboratorsPanel from './CollaboratorsPanel.jsx';
import { RoleBadge } from './RoleBadge.jsx';
import GraphView from './GraphView.jsx';

export default function ProjectDetailPage() {
  const { slug } = useParams();
  const project = useProject(slug);
  const { data: files, isLoading, error } = useFiles(slug);
  const upload = useUploadFile(slug);
  const viewerRole = project.data?.viewer_role;
  const canWrite = viewerRole !== 'read';
  const [view, setView] = useState('list');
  const [prefill, setPrefill] = useState(null);
  const askCounter = useRef(0);

  function handleAsk(question) {
    askCounter.current += 1;
    setPrefill({ text: question, key: askCounter.current });
  }

  return (
    <div className={`mx-auto space-y-8 pb-12 ${view === 'graph' ? 'max-w-7xl' : 'max-w-4xl'}`}>
      <div className="space-y-2 border-b border-ink-200 pb-5 dark:border-ink-800">
        {project.isLoading ? (
          <Spinner />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight text-ink-900 dark:text-ink-50">
                {project.data?.name ?? slug}
              </h1>
              <RoleBadge role={viewerRole} />
            </div>
            {project.data?.description && (
              <p className="text-sm text-ink-600 dark:text-ink-300">{project.data.description}</p>
            )}
          </>
        )}
      </div>

      <Card className="space-y-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-ink-50">
            <FileSpreadsheet className="h-4 w-4 text-brand-500" />
            <span>Upload a spreadsheet</span>
          </h2>
          {canWrite && (
            <span className="text-xs text-ink-500">
              Re-uploading a file with the same name creates the next version.
            </span>
          )}
        </div>
        {canWrite ? (
          <>
            <FileUpload busy={upload.isPending} onUpload={(file) => upload.mutate(file)} />
            {upload.isError && <p className="text-sm text-danger">{upload.error.message}</p>}
          </>
        ) : (
          <div className="rounded-lg bg-ink-100 p-4 text-center text-xs text-ink-500 dark:bg-ink-900">
            You have read-only access to this project — ask the owner for write access to upload.
          </div>
        )}
      </Card>

      <CollaboratorsPanel slug={slug} isOwner={viewerRole === 'owner'} />

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-500">
            Files ({files?.length ?? 0})
          </h2>
          <div className="inline-flex shrink-0 rounded-lg border border-ink-200 bg-ink-100 p-1 text-xs font-medium dark:border-ink-700 dark:bg-ink-800">
            {[
              { id: 'list', label: 'List', Icon: List },
              { id: 'graph', label: 'Knowledge graph', Icon: Network },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1 transition-all ${
                  view === id
                    ? 'bg-brand-500 font-semibold text-white shadow-sm'
                    : 'text-ink-600 hover:text-ink-900 dark:text-ink-400 dark:hover:text-ink-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {view === 'graph' ? (
          <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
            <GraphView slug={slug} onAsk={canWrite ? handleAsk : undefined} />
            <div className="lg:sticky lg:top-4 lg:self-start">
              <ChatPanel slug={slug} target={null} readOnly={!canWrite} prefill={prefill} />
            </div>
          </div>
        ) : (
          <div className="grid gap-3">
            {isLoading && <Spinner />}
            {error && <p className="text-sm text-danger">{error.message}</p>}
            {files?.length === 0 && (
              <div className="rounded-xl border border-dashed border-ink-300 bg-white p-8 text-center text-sm text-ink-500 dark:border-ink-700 dark:bg-ink-800">
                No files yet. Upload a spreadsheet above to begin.
              </div>
            )}
            {files?.map((f) => (
              <Link
                key={f.file_key}
                to={`/projects/${slug}/files/${f.file_key}`}
                className="group flex items-center justify-between gap-4 rounded-xl border border-ink-200 bg-white p-4 shadow-card transition-all hover:border-brand-300 dark:border-ink-700 dark:bg-ink-800 dark:hover:border-ink-600"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 font-mono text-[11px] font-bold uppercase text-brand-600 dark:bg-brand-900/50 dark:text-brand-300">
                    {f.file_type}
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-ink-900 group-hover:text-brand-600 group-hover:underline dark:text-ink-50 dark:group-hover:text-brand-400">
                        {f.display_name}
                      </span>
                      <CellTag>{f.latest_version}</CellTag>
                    </div>
                    <p className="truncate font-mono text-xs text-ink-500">
                      {f.file_key} · {f.latest_version} version(s)
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-600 transition-transform group-hover:translate-x-1 dark:text-brand-400">
                  <span className="hidden sm:inline">View versions</span>
                  <ArrowRight className="h-4 w-4" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
