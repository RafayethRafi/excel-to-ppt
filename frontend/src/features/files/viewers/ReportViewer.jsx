import { api } from '../../../lib/api.js';

// The analysis + version-diff report, rendered as a PDF and shown inline.
// The backend builds + caches report.pdf on first request.
export default function ReportViewer({ slug, fileKey, version, bust = 0 }) {
  const src = `${api.reportUrl(slug, fileKey, version)}${bust ? `?t=${bust}` : ''}`;
  return (
    <div className="overflow-hidden rounded-xl border border-ink-200 dark:border-ink-700 shadow-card">
      <iframe
        key={src}
        src={src}
        title={`Report v${version}`}
        className="h-[75vh] w-full bg-white"
      />
    </div>
  );
}
