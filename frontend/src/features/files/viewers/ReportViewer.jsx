import { FileText, Download } from 'lucide-react';
import { api } from '../../../lib/api.js';

// The analysis + version-diff report, rendered as a PDF and shown inline.
// The backend builds + caches report.pdf on first request.
export default function ReportViewer({ slug, fileKey, version, bust = 0 }) {
  const src = `${api.reportUrl(slug, fileKey, version)}${bust ? `?t=${bust}` : ''}`;
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-ink-200 bg-white shadow-card dark:border-ink-700 dark:bg-ink-800">
      <div className="flex items-center justify-between border-b border-ink-200 bg-ink-100/60 p-3 font-mono text-xs dark:border-ink-700 dark:bg-ink-900/60">
        <div className="flex items-center gap-2 text-ink-700 dark:text-ink-200">
          <FileText className="h-4 w-4 text-brand-500" />
          <span className="font-semibold">Analysis &amp; Variance Report (v{version})</span>
        </div>
        <a
          href={api.reportUrl(slug, fileKey, version, { download: true })}
          className="flex items-center gap-1.5 rounded border border-ink-300 bg-white px-2.5 py-1 text-xs font-medium text-ink-700 transition-colors hover:bg-ink-100 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-200"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export PDF</span>
        </a>
      </div>
      <iframe
        key={src}
        src={src}
        title={`Report v${version}`}
        className="h-[75vh] w-full bg-white"
      />
    </div>
  );
}
