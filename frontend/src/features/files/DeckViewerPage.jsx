import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { Card } from '../../components/ui/Card.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';

export default function DeckViewerPage() {
  const { slug, fileKey, version } = useParams();
  const v = Number(version);

  const analysis = useQuery({
    queryKey: ['analysis', slug, fileKey, v],
    queryFn: () => api.getAnalysis(slug, fileKey, v),
    enabled: !!slug && !!fileKey && !!v,
  });

  const changes = useQuery({
    queryKey: ['changes', slug, fileKey, v],
    queryFn: () => api.getChanges(slug, fileKey, v),
    enabled: !!slug && !!fileKey && v >= 2,
  });

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Link
            to={`/projects/${slug}/files/${fileKey}`}
            className="text-xs text-ink-500 hover:underline"
          >
            ← File
          </Link>
          <h1 className="mt-1 text-2xl font-bold">Deck — v{v}</h1>
        </div>
        <a href={api.pptxUrl(slug, fileKey, v)}>
          <Button>Download .pptx</Button>
        </a>
      </div>

      <div className="mx-auto w-full max-w-4xl overflow-hidden rounded-xl border border-ink-200 dark:border-ink-700 shadow-card">
        <div className="aspect-video w-full">
          <iframe
            src={api.deckUrl(slug, fileKey, v)}
            title={`Deck v${v}`}
            className="h-full w-full"
          />
        </div>
      </div>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-ink-600 dark:text-ink-300">Analysis</h2>
        {analysis.isLoading && <Spinner />}
        {analysis.error && <p className="text-sm text-danger">{analysis.error.message}</p>}
        {analysis.data && (
          <div className="space-y-4">
            {analysis.data.overall_summary && (
              <Card className="p-4">
                <p className="text-sm text-ink-700 dark:text-ink-200">
                  {analysis.data.overall_summary}
                </p>
              </Card>
            )}
            {analysis.data.sheets?.map((sheet) => (
              <Card key={sheet.sheet} className="p-4">
                <h3 className="font-semibold">{sheet.sheet}</h3>
                {sheet.summary && (
                  <p className="mt-1 text-sm text-ink-600 dark:text-ink-300">{sheet.summary}</p>
                )}
                {sheet.insights?.length > 0 && (
                  <ul className="mt-3 space-y-2">
                    {sheet.insights.map((ins, i) => (
                      <li key={i} className="rounded-lg bg-ink-50 dark:bg-ink-900 p-3">
                        <div className="text-sm font-medium">{ins.title}</div>
                        <div className="text-sm text-ink-600 dark:text-ink-300">{ins.detail}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>

      {v >= 2 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink-600 dark:text-ink-300">
            Changes since previous version
          </h2>
          {changes.isLoading && <Spinner />}
          {changes.error && <p className="text-sm text-danger">{changes.error.message}</p>}
          {changes.data && (
            <Card className="p-4">
              <div className="text-xs text-ink-500">
                v{changes.data.from_version} → v{changes.data.to_version}
                {changes.data.stats && (
                  <>
                    {' · '}
                    {Object.entries(changes.data.stats)
                      .map(([k, val]) => `${k}: ${val}`)
                      .join(' · ')}
                  </>
                )}
              </div>
              {changes.data.narrative && (
                <p className="mt-2 text-sm text-ink-700 dark:text-ink-200">
                  {changes.data.narrative}
                </p>
              )}
            </Card>
          )}
        </section>
      )}
    </div>
  );
}
