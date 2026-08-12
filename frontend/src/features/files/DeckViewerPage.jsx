import { useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Sparkles,
  Download,
  RotateCcw,
  Trash2,
  Layers,
  FileSpreadsheet,
  FileText,
  Network,
} from 'lucide-react';
import { api } from '../../lib/api.js';
import { CellTag } from '../../components/ui/CellTag.jsx';
import SlideCarousel from './viewers/SlideCarousel.jsx';
import DeckDesignEditor from './viewers/DeckDesignEditor.jsx';
import SheetGrid from './viewers/SheetGrid.jsx';
import ReportViewer from './viewers/ReportViewer.jsx';
import ChatPanel from './ChatPanel.jsx';
import GraphView from '../projects/GraphView.jsx';
import { useProject } from '../projects/useProjects.js';

const TABS = [
  { id: 'deck', label: 'Deck', Icon: Layers },
  { id: 'sheet', label: 'Spreadsheet', Icon: FileSpreadsheet },
  { id: 'report', label: 'Report', Icon: FileText },
  { id: 'graph', label: 'Knowledge Graph', Icon: Network },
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

  const isArtifactTab = !NON_ARTIFACT_TABS.has(tab);

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-12">
      <div className="flex flex-col justify-between gap-4 border-b border-ink-200 pb-4 sm:flex-row sm:items-center dark:border-ink-800">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-ink-900 dark:text-ink-50">
            Version Workspace
          </h1>
          <CellTag>{v}</CellTag>
          <span className="hidden font-mono text-xs text-ink-500 md:inline">· {fileKey}</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isArtifactTab && (
            <div
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-semibold transition-all ${
                editCount > 0
                  ? 'border-edit-500/50 bg-edit-100 text-edit-600 dark:border-edit-700 dark:bg-edit-900/40 dark:text-edit-500'
                  : 'border-ink-200 bg-ink-100 text-ink-500 dark:border-ink-700 dark:bg-ink-800'
              }`}
              title="Chat edits applied to this file"
            >
              <Sparkles className={`h-3.5 w-3.5 ${editCount > 0 ? 'text-edit-500' : 'text-ink-400'}`} />
              <span>{editCount} edit(s) active</span>
            </div>
          )}

          {isArtifactTab && !readOnly && editCount > 0 && (
            <div className="flex items-center gap-2">
              <button
                onClick={discardLatest}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-ink-600 transition-colors hover:bg-ink-100 hover:text-danger dark:text-ink-300 dark:hover:bg-ink-800"
                title="Discard latest change"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Undo latest</span>
              </button>
              <button
                onClick={discardAll}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-danger transition-colors hover:bg-danger/10"
                title="Discard all changes"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Discard all</span>
              </button>
            </div>
          )}

          {download && (
            <a
              href={download.href}
              className="flex items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-brand-600"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{download.label}</span>
            </a>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-8">
          <div className="flex gap-4 overflow-x-auto border-b border-ink-200 text-sm font-medium custom-scrollbar sm:gap-6 dark:border-ink-800">
            {TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`-mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 pb-3 transition-colors ${
                    active
                      ? 'border-brand-500 font-bold text-brand-600 dark:text-brand-400'
                      : 'border-transparent text-ink-500 hover:text-ink-800 dark:hover:text-ink-200'
                  }`}
                >
                  <t.Icon className={`h-4 w-4 ${active ? 'text-brand-500' : 'text-ink-400'}`} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {tab === 'deck' && !readOnly && (
            <div className="flex justify-end">
              <button
                onClick={() => setDesignMode((d) => !d)}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-sm transition-all ${
                  designMode
                    ? 'animate-pulse-glow bg-edit-500 text-white ring-2 ring-edit-600'
                    : 'bg-ink-100 text-ink-700 hover:bg-brand-50 hover:text-brand-700 dark:bg-ink-800 dark:text-ink-200'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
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

        <div className="lg:col-span-4 lg:sticky lg:top-4 lg:self-start">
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
