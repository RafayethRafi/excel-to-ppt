import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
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
    <div className={`mx-auto space-y-6 ${view === 'graph' ? 'max-w-7xl' : 'max-w-4xl'}`}>
      <div>
        {project.isLoading ? (
          <Spinner />
        ) : (
          <>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{project.data?.name ?? slug}</h1>
              <RoleBadge role={viewerRole} />
            </div>
            {project.data?.description && (
              <p className="text-sm text-ink-500">{project.data.description}</p>
            )}
          </>
        )}
      </div>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-ink-600 dark:text-ink-300">
          Upload a spreadsheet
        </h2>
        {canWrite ? (
          <>
            <p className="mb-2 text-xs text-ink-500">
              Re-uploading a file with the same name creates the next version.
            </p>
            <FileUpload busy={upload.isPending} onUpload={(file) => upload.mutate(file)} />
            {upload.isError && <p className="mt-2 text-sm text-danger">{upload.error.message}</p>}
          </>
        ) : (
          <p className="text-sm text-ink-500">
            You have read-only access to this project — ask the owner for write access to upload.
          </p>
        )}
      </section>

      <CollaboratorsPanel slug={slug} isOwner={viewerRole === 'owner'} />

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink-600 dark:text-ink-300">Files</h2>
          <div className="flex rounded-md border border-ink-200 p-0.5 text-xs dark:border-ink-700">
            {['list', 'graph'].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`rounded px-2.5 py-1 capitalize transition-colors ${
                  view === v
                    ? 'bg-brand-500 text-white'
                    : 'text-ink-500 hover:text-ink-700 dark:hover:text-ink-200'
                }`}
              >
                {v === 'graph' ? 'Knowledge graph' : v}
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
          <div className="space-y-2">
            {isLoading && <Spinner />}
            {error && <p className="text-sm text-danger">{error.message}</p>}
            {files?.length === 0 && <p className="text-sm text-ink-500">No files yet.</p>}
            {files?.map((f) => (
              <Card key={f.file_key} className="flex items-center justify-between p-4">
                <div className="min-w-0">
                  <Link
                    to={`/projects/${slug}/files/${f.file_key}`}
                    className="font-medium hover:underline"
                  >
                    {f.display_name}
                  </Link>
                  <div className="mt-1 flex items-center gap-2 text-xs text-ink-500">
                    <span>{f.file_type?.toUpperCase()}</span>
                    <CellTag>{f.latest_version}</CellTag>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
