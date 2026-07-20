import { Link, useParams } from 'react-router-dom';
import { Card } from '../../components/ui/Card.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import FileUpload from '../files/FileUpload.jsx';
import { useFiles, useUploadFile } from '../files/useFiles.js';
import { useProject } from './useProjects.js';

export default function ProjectDetailPage() {
  const { slug } = useParams();
  const project = useProject(slug);
  const { data: files, isLoading, error } = useFiles(slug);
  const upload = useUploadFile(slug);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link to="/" className="text-xs text-ink-500 hover:underline">
          ← Projects
        </Link>
        {project.isLoading ? (
          <Spinner className="mt-2" />
        ) : (
          <>
            <h1 className="mt-1 text-2xl font-bold">{project.data?.name ?? slug}</h1>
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
        <p className="mb-2 text-xs text-ink-500">
          Re-uploading a file with the same name creates the next version.
        </p>
        <FileUpload busy={upload.isPending} onUpload={(file) => upload.mutate(file)} />
        {upload.isError && <p className="mt-2 text-sm text-danger">{upload.error.message}</p>}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-ink-600 dark:text-ink-300">Files</h2>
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
                <div className="text-xs text-ink-500">
                  {f.file_type?.toUpperCase()} · v{f.latest_version}
                </div>
              </div>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
