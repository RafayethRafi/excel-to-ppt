import { useEffect, useState } from 'react';
import { Search, FileSpreadsheet } from 'lucide-react';
import { Spinner } from '../../../components/ui/Spinner.jsx';
import { useSheet } from '../useViewer.js';

// Read-only spreadsheet viewer with sheet tabs. The uploaded file is never edited.
export default function SheetGrid({ slug, fileKey, version }) {
  const { data, isLoading, error } = useSheet(slug, fileKey, version);
  const [active, setActive] = useState(0);
  const [search, setSearch] = useState('');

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
  const rows = search
    ? sheet.rows.filter((row) =>
        row.some((cell) => String(cell ?? '').toLowerCase().includes(search.toLowerCase())),
      )
    : sheet.rows;

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-ink-200 bg-white shadow-card dark:border-ink-700 dark:bg-ink-800">
      <div className="flex flex-col items-center justify-between gap-3 border-b border-ink-200 bg-ink-50/70 p-3 sm:flex-row dark:border-ink-700 dark:bg-ink-900/60">
        <div className="flex max-w-full items-center gap-1 overflow-x-auto custom-scrollbar">
          {data.sheets.map((s, i) => (
            <button
              key={s.name + i}
              onClick={() => setActive(i)}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 font-mono text-xs font-medium transition-colors ${
                i === active
                  ? 'border border-brand-300 bg-brand-100 font-semibold text-brand-700 dark:border-brand-600 dark:bg-brand-900/60 dark:text-brand-200'
                  : 'text-ink-600 hover:bg-ink-200/60 dark:text-ink-400 dark:hover:bg-ink-800'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-brand-500" />
              <span>{s.name}</span>
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-56">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-ink-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search cells…"
            className="w-full rounded-lg border border-ink-200 bg-white py-1.5 pl-8 pr-3 text-xs text-ink-800 outline-none focus:border-brand-500 dark:border-ink-700 dark:bg-ink-800 dark:text-ink-200"
          />
        </div>
      </div>

      <div className="relative max-h-[65vh] overflow-auto custom-scrollbar">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-20 border-b border-ink-300 bg-ink-100 font-mono text-ink-700 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-300">
            <tr>
              <th className="w-12 border-r border-ink-300 bg-ink-200/50 px-3 py-2 text-center text-[10px] font-bold text-ink-400 dark:border-ink-700 dark:bg-ink-800">
                #
              </th>
              {sheet.columns.map((c, i) => (
                <th
                  key={i}
                  className="whitespace-nowrap border-r border-ink-200 px-4 py-2.5 text-left font-semibold uppercase tracking-wider dark:border-ink-700"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-200/60 font-mono dark:divide-ink-700/60">
            {rows.map((row, ri) => (
              <tr
                key={ri}
                className={`transition-colors hover:bg-brand-50/40 dark:hover:bg-brand-900/20 ${
                  ri % 2 === 1 ? 'bg-ink-50/40 dark:bg-ink-900/30' : 'bg-white dark:bg-ink-800'
                }`}
              >
                <td className="border-r border-ink-200 bg-ink-100/30 px-3 py-2 text-center text-[10px] font-bold text-ink-400 dark:border-ink-700 dark:bg-ink-900/40">
                  {ri + 1}
                </td>
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    className="whitespace-nowrap border-r border-ink-200/40 px-4 py-2 text-ink-800 dark:border-ink-700/40 dark:text-ink-200"
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between border-t border-ink-200 bg-ink-100/50 p-3 font-mono text-xs text-ink-500 dark:border-ink-700 dark:bg-ink-900/50">
        <span>
          Sheet: <strong className="text-ink-800 dark:text-ink-200">{sheet.name}</strong>
        </span>
        <span>
          {sheet.row_count.toLocaleString()} rows · {sheet.column_count} columns
          {sheet.truncated && ' · preview'}
        </span>
      </div>
    </div>
  );
}
