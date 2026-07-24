import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { Button } from '../../components/ui/Button.jsx';
import SlideCarousel from './viewers/SlideCarousel.jsx';
import SheetGrid from './viewers/SheetGrid.jsx';
import ReportViewer from './viewers/ReportViewer.jsx';
import ChatPanel from './ChatPanel.jsx';

const TABS = [
  { id: 'deck', label: 'Deck' },
  { id: 'sheet', label: 'Spreadsheet' },
  { id: 'report', label: 'Report' },
];

export default function DeckViewerPage() {
  const { slug, fileKey, version } = useParams();
  const v = Number(version);
  const [tab, setTab] = useState('deck');
  const [bust, setBust] = useState(0);
  const qc = useQueryClient();

  const download = {
    deck: { href: api.pptxUrl(slug, fileKey, v), label: 'Download .pptx' },
    sheet: { href: api.sourceUrl(slug, fileKey, v, { download: true }), label: 'Download spreadsheet' },
    report: { href: api.reportUrl(slug, fileKey, v, { download: true }), label: 'Download PDF' },
  }[tab];

  // The assistant edits the app-created file the user is looking at. The
  // spreadsheet is read-only, so target it as the deck (chat still answers).
  const chatTarget = { file_key: fileKey, version: v, artifact: tab === 'sheet' ? 'deck' : tab };

  // How many chat edits are currently applied, per artifact ({ deck, report }).
  const { data: editCounts } = useQuery({
    queryKey: ['edits', slug, fileKey, v],
    queryFn: () => api.getEditCounts(slug, fileKey, v),
  });
  const editCount = tab === 'sheet' ? 0 : editCounts?.[tab] ?? 0;

  function bustPreview() {
    setBust((b) => b + 1);
    qc.invalidateQueries({ queryKey: ['slides', slug, fileKey, v] });
    qc.invalidateQueries({ queryKey: ['sheet', slug, fileKey, v] });
    qc.invalidateQueries({ queryKey: ['edits', slug, fileKey, v] });
  }

  function onPreviewUpdated(msg) {
    // A chat edit re-rendered an artifact — bust caches + refresh the edit count.
    bustPreview();
    if (msg?.artifact) setTab(msg.artifact === 'report' ? 'report' : 'deck');
  }

  async function discardLatest() {
    if (tab === 'sheet' || !editCount) return;
    await api.undoEdit(slug, fileKey, v, tab).catch(() => {});
    bustPreview();
  }

  async function discardAll() {
    if (tab === 'sheet' || !editCount) return;
    await api.resetEdits(slug, fileKey, v, tab).catch(() => {});
    bustPreview();
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Link
            to={`/projects/${slug}/files/${fileKey}`}
            className="text-xs text-ink-500 hover:underline"
          >
            ← File
          </Link>
          <h1 className="mt-1 text-2xl font-bold">Version {v}</h1>
        </div>
        <div className="flex items-center gap-3">
          {tab !== 'sheet' && (
            <>
              <button
                onClick={discardLatest}
                disabled={!editCount}
                className="text-xs text-ink-400 hover:text-danger disabled:opacity-40 disabled:hover:text-ink-400"
              >
                Discard latest change
              </button>
              <button
                onClick={discardAll}
                disabled={!editCount}
                className="text-xs text-ink-400 hover:text-danger disabled:opacity-40 disabled:hover:text-ink-400"
              >
                Discard all changes
              </button>
              <span
                className="rounded-full bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-600 dark:bg-ink-700 dark:text-ink-200"
                title="Chat edits applied to this file"
              >
                {editCount}
              </span>
            </>
          )}
          <a href={download.href}>
            <Button>{download.label}</Button>
          </a>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-4">
          <div className="flex gap-1 border-b border-ink-200 dark:border-ink-700">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition ${
                  tab === t.id
                    ? 'border-brand-500 text-brand-600'
                    : 'border-transparent text-ink-500 hover:text-ink-800 dark:hover:text-ink-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div>
            {tab === 'deck' && <SlideCarousel slug={slug} fileKey={fileKey} version={v} bust={bust} />}
            {tab === 'sheet' && <SheetGrid slug={slug} fileKey={fileKey} version={v} />}
            {tab === 'report' && <ReportViewer slug={slug} fileKey={fileKey} version={v} bust={bust} />}
          </div>
        </div>

        <div className="lg:sticky lg:top-4 lg:self-start">
          <ChatPanel slug={slug} target={chatTarget} onPreviewUpdated={onPreviewUpdated} />
        </div>
      </div>
    </div>
  );
}
