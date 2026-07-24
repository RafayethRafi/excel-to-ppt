import { useEffect, useState } from 'react';
import { Spinner } from '../../../components/ui/Spinner.jsx';
import { useSheet } from '../useViewer.js';

// Read-only spreadsheet viewer with sheet tabs. The uploaded file is never edited.
export default function SheetGrid({ slug, fileKey, version }) {
  const { data, isLoading, error } = useSheet(slug, fileKey, version);
  const [active, setActive] = useState(0);

  useEffect(() => setActive(0), [slug, fileKey, version]);

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-ink-200 dark:border-ink-700">
        <Spinner />
      </div>
    );
  }
  if (error) return <p className="text-sm text-danger">{error.message}</p>;
  if (!data?.sheets?.length) return <p className="text-sm text-ink-500">No sheet data.</p>;

  const sheet = data.sheets[Math.min(active, data.sheets.length - 1)];

  return (
    <div className="space-y-3">
      {data.sheets.length > 1 && (
        <div className="flex gap-1 overflow-x-auto border-b border-ink-200 dark:border-ink-700 pb-1">
          {data.sheets.map((s, i) => (
            <button
              key={s.name + i}
              onClick={() => setActive(i)}
              className={`shrink-0 rounded-t-md px-3 py-1.5 text-xs font-medium transition ${
                i === active
                  ? 'bg-brand-100 text-brand-700'
                  : 'text-ink-500 hover:bg-ink-100 dark:hover:bg-ink-800'
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}

      <div className="overflow-auto rounded-xl border border-ink-200 dark:border-ink-700 max-h-[70vh]">
        <table className="min-w-full border-collapse text-xs">
          <thead className="sticky top-0 bg-ink-50 dark:bg-ink-900">
            <tr>
              <th className="border border-ink-200 dark:border-ink-700 px-2 py-1 text-ink-400">#</th>
              {sheet.columns.map((c, i) => (
                <th
                  key={i}
                  className="border border-ink-200 dark:border-ink-700 px-2 py-1 text-left font-semibold whitespace-nowrap"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, ri) => (
              <tr key={ri} className="odd:bg-white even:bg-ink-50/50 dark:odd:bg-ink-800 dark:even:bg-ink-900/40">
                <td className="border border-ink-200 dark:border-ink-700 px-2 py-1 text-ink-400">{ri + 1}</td>
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    className="border border-ink-200 dark:border-ink-700 px-2 py-1 whitespace-nowrap"
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-ink-500">
        {sheet.row_count.toLocaleString()} rows · {sheet.column_count} columns
        {sheet.truncated && ' · showing a preview (download for the full file)'}
      </p>
    </div>
  );
}
