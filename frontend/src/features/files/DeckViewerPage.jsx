import { useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { Button } from '../../components/ui/Button.jsx';
import { CellTag } from '../../components/ui/CellTag.jsx';
import SlideCarousel from './viewers/SlideCarousel.jsx';
import DeckDesignEditor from './viewers/DeckDesignEditor.jsx';
import SheetGrid from './viewers/SheetGrid.jsx';
import ReportViewer from './viewers/ReportViewer.jsx';
import ChatPanel from './ChatPanel.jsx';
import GraphView from '../projects/GraphView.jsx';
import { useProject } from '../projects/useProjects.js';

const TABS = [
  { id: 'deck', label: 'Deck' },
  { id: 'sheet', label: 'Spreadsheet' },
  { id: 'report', label: 'Report' },
  { id: 'graph', label: 'Knowledge Graph' },
];

// Tabs that aren't a real editable artifact themselves (no discard/download
// action, and chat edits sourced from them target the deck by default).
const NON_ARTIFACT_TABS = new Set(['sheet', 'graph']);

export default function DeckViewerPage() {
  const { slug, fileKey, version } = useParams();
  const v = Number(version);
  const [tab, setTab] = useState('deck');
  const [designMode, setDesignMode] = useState(false);
  const [bust, setBust] = useState(0);
  const [prefill, setPrefill] = useState(null);
  const askCounter = useRef(0);
  const qc = useQueryClient();
  const { data: project } = useProject(slug);
  const readOnly = project?.viewer_role === 'read';

  function handleAsk(question) {
    askCounter.current += 1;
    setPrefill({ text: question, key: askCounter.current });
  }

  const download = {
    deck: { href: api.pptxUrl(slug, fileKey, v), label: 'Download .pptx' },
    sheet: { href: api.sourceUrl(slug, fileKey, v, { download: true }), label: 'Download spreadsheet' },
    report: { href: api.reportUrl(slug, fileKey, v, { download: true }), label: 'Download PDF' },
  }[tab];

  // The assistant edits the app-created file the user is looking at. The
  // spreadsheet and the graph tab aren't editable artifacts themselves, so
  // both target the deck (chat still answers/edits from either).
  const chatTarget = { file_key: fileKey, version: v, artifact: NON_ARTIFACT_TABS.has(tab) ? 'deck' : tab };

  // How many chat edits are currently applied, per artifact ({ deck, report }).
  const { data: editCounts } = useQuery({
    queryKey: ['edits', slug, fileKey, v],
    queryFn: () => api.getEditCounts(slug, fileKey, v),
  });
  const editCount = NON_ARTIFACT_TABS.has(tab) ? 0 : editCounts?.[tab] ?? 0;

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
    if (NON_ARTIFACT_TABS.has(tab) || !editCount) return;
    await api.undoEdit(slug, fileKey, v, tab).catch(() => {});
    bustPreview();
  }

  async function discardAll() {
    if (NON_ARTIFACT_TABS.has(tab) || !editCount) return;
    await api.resetEdits(slug, fileKey, v, tab).catch(() => {});
    bustPreview();
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            Version <CellTag>{v}</CellTag>
          </h1>
        </div>
        <div className="flex items-center gap-3">
          {!NON_ARTIFACT_TABS.has(tab) && !readOnly && (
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
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  editCount
                    ? 'bg-edit-100 text-edit-600 dark:bg-edit-600/30 dark:text-edit-100'
                    : 'bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400'
                }`}
                title="Chat edits applied to this file"
              >
                {editCount} edit{editCount === 1 ? '' : 's'}
              </span>
            </>
          )}
          {download && (
            <a href={download.href}>
              <Button>{download.label}</Button>
            </a>
          )}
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

          {tab === 'deck' && !readOnly && (
            <div className="flex justify-end">
              <button
                onClick={() => setDesignMode((d) => !d)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  designMode
                    ? 'border-brand-500 bg-brand-500 text-white'
                    : 'border-ink-200 text-ink-600 hover:border-brand-500 hover:text-brand-600 dark:border-ink-700 dark:text-ink-300'
                }`}
              >
                {designMode ? 'Exit design mode' : 'Edit design'}
              </button>
            </div>
          )}

          <div>
            {tab === 'deck' && (designMode
              ? <DeckDesignEditor slug={slug} fileKey={fileKey} version={v} bust={bust} bustPreview={bustPreview} />
              : <SlideCarousel slug={slug} fileKey={fileKey} version={v} bust={bust} />)}
            {tab === 'sheet' && <SheetGrid slug={slug} fileKey={fileKey} version={v} />}
            {tab === 'report' && <ReportViewer slug={slug} fileKey={fileKey} version={v} bust={bust} />}
            {tab === 'graph' && (
              <GraphView
                slug={slug}
                fileKey={fileKey}
                version={v}
                selectable={!readOnly}
                onAsk={handleAsk}
              />
            )}
          </div>
        </div>

        <div className="lg:sticky lg:top-4 lg:self-start">
          <ChatPanel
            slug={slug}
            target={chatTarget}
            onPreviewUpdated={onPreviewUpdated}
            readOnly={readOnly}
            prefill={prefill}
          />
        </div>
      </div>
    </div>
  );
}
