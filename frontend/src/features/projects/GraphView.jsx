// Renders a project's or a single version's file/version/insight tree as a
// collapsible node-link diagram: click a node to reveal its children (or, for
// a leaf, to show its detail in the side panel). Two scopes:
// - no `fileKey`/`version` → the whole project (`api.getProjectGraph`), root +
//   files start expanded.
// - `fileKey`+`version` given → just that version (`api.getVersionGraph`),
//   rooted at the version itself (no project/file wrapper — the caller is
//   already scoped to it).
//
// Three things ride on top of the tree:
// - `cites` edges (insight → the chart dataset it's grounded in, when the
//   insights LLM call set `source_key`) render as dashed cross-links, and the
//   detail panel can jump to + reveal the cited chart.
// - an optional `onAsk(question)` callback surfaces an "Ask about this" button
//   per node, so a click can hand a templated question to a chat panel.
// - `selectable` (version scope only) lets the user tag several insight/
//   sheet/chart nodes into a running "edit selection" tray, which composes
//   them into one draft edit instruction via the same `onAsk` callback.
import { useMemo, useState } from 'react';
import { Sparkles, Plus, Check, ArrowRight } from 'lucide-react';
import { Card } from '../../components/ui/Card.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import { useVersionGraph } from '../files/useViewer.js';
import { useProjectGraph } from './useProjects.js';

const COL_WIDTH = 190;
const ROW_HEIGHT = 34;
const PAD_X = 24;
const PAD_Y = 20;
const LABEL_WIDTH = 170;
const R = 7;

// Categorical-by-role, not by comparison — structural spine (project → file →
// version) darkest-to-lightest brand teal, content leaves in neutral ink, chat
// edits in the app's existing "edit" (mustard) token since that color already
// means "applied edit" everywhere else in this app.
const FILL = {
  project: 'fill-brand-600 dark:fill-brand-300',
  file: 'fill-brand-500 dark:fill-brand-400',
  version: 'fill-brand-300 dark:fill-brand-200',
  sheet: 'fill-ink-500 dark:fill-ink-400',
  insight: 'fill-ink-400 dark:fill-ink-300',
  'chart-group': 'fill-ink-500 dark:fill-ink-400',
  chart: 'fill-ink-400 dark:fill-ink-300',
  change: 'fill-ink-500 dark:fill-ink-400',
  edit: 'fill-edit-500 dark:fill-edit-100',
};

// Grouping nodes (a sheet's insights, a version's chart datasets) render as a
// diamond instead of a circle — a second, color-independent cue that these
// are "contains more of one kind" nodes rather than the structural spine.
const DIAMOND_TYPES = new Set(['sheet', 'chart-group']);

// Node types it doesn't make sense to "ask about" — a raw edit-count leaf has
// nothing conversational to say.
const NOT_ASKABLE = new Set(['edit']);

// Node types that can go into the multi-select edit tray — the structural
// spine (project/file/version) and edit-count leaves aren't content, so
// there's nothing meaningful to hand the agent as "incorporate this".
const SELECTABLE_TYPES = new Set(['insight', 'sheet', 'chart', 'chart-group', 'change']);

function collectExpandableIds(node, out) {
  if (node.children?.length) {
    out.add(node.id);
    node.children.forEach((c) => collectExpandableIds(c, out));
  }
}

function buildParentMap(root) {
  const parents = new Map();
  (function walk(node) {
    (node.children ?? []).forEach((c) => {
      parents.set(c.id, node.id);
      walk(c);
    });
  })(root);
  return parents;
}

// Prune children under a collapsed node, then lay out what's left as a
// horizontal tidy tree: x = depth, y = sequential slot per visible leaf
// (an internal node centers over the average y of its visible children).
function layout(root, collapsed) {
  const nodesById = new Map();
  const links = [];
  let slot = 0;

  function walk(node, depth, parentId) {
    const isCollapsed = collapsed.has(node.id);
    const visibleChildren = !isCollapsed && node.children ? node.children : [];
    let y;
    if (visibleChildren.length === 0) {
      y = slot;
      slot += 1;
    } else {
      const ys = visibleChildren.map((c) => walk(c, depth + 1, node.id));
      y = ys.reduce((a, b) => a + b, 0) / ys.length;
    }
    nodesById.set(node.id, {
      ...node,
      depth,
      x: depth * COL_WIDTH + PAD_X,
      y: y * ROW_HEIGHT + PAD_Y,
      hasChildren: !!node.children?.length,
      collapsed: isCollapsed,
    });
    if (parentId) links.push({ from: parentId, to: node.id });
    return y;
  }

  walk(root, 0, null);
  const nodes = Array.from(nodesById.values());
  const maxDepth = nodes.reduce((m, n) => Math.max(m, n.depth), 0);
  return {
    nodesById,
    links,
    width: maxDepth * COL_WIDTH + PAD_X * 2 + LABEL_WIDTH,
    height: Math.max(slot * ROW_HEIGHT + PAD_Y * 2, 2 * PAD_Y),
  };
}

function linkPath(a, b) {
  const midX = (a.x + b.x) / 2;
  return `M ${a.x} ${a.y} C ${midX} ${a.y}, ${midX} ${b.y}, ${b.x} ${b.y}`;
}

function truncate(label, max = 24) {
  return label && label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

// Templated question per node type — what "ask the agent about this" means
// depends on what kind of node was clicked.
function questionFor(node) {
  const meta = node.meta ?? {};
  switch (node.type) {
    case 'insight':
      return `Tell me more about this insight: "${node.label}" — ${meta.detail ?? ''}`.trim();
    case 'sheet':
      return `What's notable on the "${node.label}" sheet?`;
    case 'chart':
      return `What does the "${node.label}" chart show, and why does it matter?`;
    case 'chart-group':
      return `Summarize what the chart datasets in this version show overall.`;
    case 'change':
      return `Tell me more about what changed in this version — ${meta.narrative ?? ''}`.trim();
    case 'version':
      return meta.has_changes
        ? `What changed in ${node.label} compared to the previous version?`
        : `Give me an overview of ${node.label}.`;
    case 'file':
      return `Give me an overview of "${node.label}".`;
    case 'project':
      return `Give me an overview of this project.`;
    default:
      return `Tell me about "${node.label}".`;
  }
}

// Composes a draft edit instruction out of several selected nodes — the
// tray's "Edit deck with N selected" button hands this to `onAsk` as a
// prefill, same as a single-node "Ask about this".
function instructionForSelection(items) {
  const lines = items.map((item) => {
    if (item.type === 'insight') {
      return `- Insight: "${item.label}"${item.detail ? ` — ${item.detail}` : ''}`;
    }
    if (item.type === 'sheet') {
      return `- Sheet: "${item.label}"${item.summary ? ` — ${item.summary}` : ''}`;
    }
    if (item.type === 'change') {
      return `- Change summary: ${item.narrative ?? item.label}`;
    }
    return `- Chart: ${item.label}`;
  });
  return (
    `Update the deck to incorporate the following:\n${lines.join('\n')}\n\n` +
    `Work these in as you see fit — e.g. a new slide, or updating an existing one.`
  );
}

function Row({ label, value, valueClassName = '' }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-500">{label}</dt>
      <dd className={`text-right font-medium ${valueClassName}`}>{value}</dd>
    </div>
  );
}

function DetailPanel({ node, citesFrom, citesTo, onReveal, onAsk, selectable, isSelected, onToggleSelect }) {
  if (!node) {
    return <p className="text-sm text-ink-500">Click a node to see its details here.</p>;
  }
  const meta = node.meta ?? {};
  const askable = onAsk && !NOT_ASKABLE.has(node.type);
  const canSelect = selectable && SELECTABLE_TYPES.has(node.type);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5">
        <span className="inline-flex items-center rounded-[3px] border border-ink-300 dark:border-ink-600 bg-ink-50 dark:bg-ink-800 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-ink-600 dark:text-ink-300">
          {node.type}
        </span>
        {meta.change_kind && (
          <span className="inline-flex items-center rounded-full bg-ink-100 px-2 py-0.5 text-[10px] font-medium text-ink-600 dark:bg-ink-700 dark:text-ink-300">
            {meta.change_kind}
          </span>
        )}
      </div>
      <h3 className="break-words text-sm font-semibold">{node.label}</h3>

      {node.type === 'version' && (
        <dl className="space-y-1 text-xs">
          <Row
            label="Status"
            value={meta.status}
            valueClassName={
              meta.status === 'failed'
                ? 'text-danger'
                : meta.status === 'completed'
                  ? 'text-positive'
                  : 'text-warning'
            }
          />
          {meta.has_changes && <Row label="Changes" value="vs. previous version" />}
          {meta.created_at && <Row label="Uploaded" value={new Date(meta.created_at).toLocaleString()} />}
          {meta.uploaded_by && <Row label="Uploaded by" value={meta.uploaded_by} />}
          {meta.error && <Row label="Error" value={meta.error} valueClassName="text-danger" />}
        </dl>
      )}
      {node.type === 'file' && meta.file_type && (
        <dl className="text-xs">
          <Row label="Type" value={meta.file_type.toUpperCase()} />
        </dl>
      )}
      {node.type === 'project' && meta.description && (
        <p className="text-xs text-ink-600 dark:text-ink-300">{meta.description}</p>
      )}
      {node.type === 'sheet' && meta.summary && (
        <p className="text-xs text-ink-600 dark:text-ink-300">{meta.summary}</p>
      )}
      {node.type === 'insight' && meta.detail && (
        <p className="text-xs text-ink-600 dark:text-ink-300">{meta.detail}</p>
      )}
      {node.type === 'insight' && citesFrom && (
        <button
          type="button"
          onClick={() => onReveal(citesFrom.to)}
          className="text-xs text-brand-600 hover:underline dark:text-brand-300"
        >
          → cites chart: {citesFrom.chart_label}
        </button>
      )}
      {node.type === 'chart' && (
        <p className="text-xs text-ink-500">
          {citesTo.length
            ? `Cited by ${citesTo.length} insight${citesTo.length === 1 ? '' : 's'}.`
            : 'Chart dataset rendered on the deck.'}
        </p>
      )}
      {node.type === 'chart-group' && (
        <p className="text-xs text-ink-500">{node.children?.length ?? 0} chart datasets.</p>
      )}
      {node.type === 'change' && (
        <div className="space-y-2">
          {meta.narrative && <p className="text-xs text-ink-600 dark:text-ink-300">{meta.narrative}</p>}
          <dl className="space-y-1 text-xs">
            {!!meta.rows_added && <Row label="Rows added" value={meta.rows_added} />}
            {!!meta.rows_removed && <Row label="Rows removed" value={meta.rows_removed} />}
            {!!meta.rows_modified && <Row label="Rows modified" value={meta.rows_modified} />}
            {!!meta.cells_changed && <Row label="Cells changed" value={meta.cells_changed} />}
            {!!meta.columns_added?.length && <Row label="Columns added" value={meta.columns_added.join(', ')} />}
            {!!meta.columns_removed?.length && (
              <Row label="Columns removed" value={meta.columns_removed.join(', ')} />
            )}
          </dl>
        </div>
      )}
      {node.type === 'edit' && (
        <dl className="text-xs">
          <Row label="Applied edits" value={meta.count} />
          {meta.last_by && <Row label="Last by" value={meta.last_by} />}
          {meta.last_at && <Row label="Last at" value={new Date(meta.last_at).toLocaleString()} />}
        </dl>
      )}

      <div className="flex flex-wrap gap-2">
        {askable && (
          <button
            type="button"
            onClick={() => onAsk(questionFor(node))}
            className="mt-1 inline-flex items-center gap-1 rounded-full border border-brand-500 px-2.5 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-700/20"
          >
            <Sparkles className="h-3 w-3" />
            Ask the assistant about this
          </button>
        )}
        {canSelect && (
          <button
            type="button"
            onClick={() => onToggleSelect(node)}
            className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium ${
              isSelected
                ? 'border-brand-500 bg-brand-500 text-white'
                : 'border-ink-300 text-ink-600 hover:border-brand-500 hover:text-brand-600 dark:border-ink-600 dark:text-ink-300'
            }`}
          >
            {isSelected ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            {isSelected ? 'Added to edit selection' : 'Add to edit selection'}
          </button>
        )}
      </div>
    </div>
  );
}

export default function GraphView({ slug, fileKey, version, onAsk, selectable = false }) {
  const isVersionScope = !!fileKey && version != null;
  // Rules-of-hooks: both are always called; only the one matching the scope
  // actually fetches (`enabled` gates the other off).
  const projectQuery = useProjectGraph(slug, { enabled: !isVersionScope });
  const versionQuery = useVersionGraph(slug, fileKey, version, { enabled: isVersionScope });
  const { data, isLoading, error } = isVersionScope ? versionQuery : projectQuery;
  const tree = data?.root ?? null;
  const citesEdges = data?.cites ?? [];

  const [collapsed, setCollapsed] = useState(null); // null = not yet touched, use the seeded default
  const [selectedId, setSelectedId] = useState(null);
  const [selection, setSelection] = useState(new Map()); // id -> {id, type, label, detail, summary}

  const collapsedSet = useMemo(() => {
    if (collapsed) return collapsed;
    if (!tree) return new Set();
    const all = new Set();
    collectExpandableIds(tree, all);
    all.delete(tree.id); // the root (project or version) always starts expanded
    return all;
  }, [tree, collapsed]);

  const parentMap = useMemo(() => (tree ? buildParentMap(tree) : new Map()), [tree]);

  const { nodesById, links, width, height } = useMemo(
    () => (tree ? layout(tree, collapsedSet) : { nodesById: new Map(), links: [], width: 0, height: 0 }),
    [tree, collapsedSet],
  );

  if (isLoading) return <Spinner />;
  if (error) return <p className="text-sm text-danger">{error.message}</p>;
  if (!tree) return null;

  const selected = selectedId ? nodesById.get(selectedId) : null;
  const visibleCites = citesEdges.filter((c) => nodesById.has(c.from) && nodesById.has(c.to));
  const citesFrom = selected ? citesEdges.find((c) => c.from === selected.id) : null;
  const citesTo = selected ? citesEdges.filter((c) => c.to === selected.id) : [];

  function expandPath(id, base) {
    const next = new Set(base);
    let cur = parentMap.get(id);
    while (cur) {
      next.delete(cur);
      cur = parentMap.get(cur);
    }
    return next;
  }

  function toggle(node) {
    setSelectedId(node.id);
    if (!node.hasChildren) return;
    setCollapsed((prev) => {
      const next = new Set(prev ?? collapsedSet);
      if (next.has(node.id)) next.delete(node.id);
      else next.add(node.id);
      return next;
    });
  }

  function reveal(id) {
    setCollapsed((prev) => expandPath(id, prev ?? collapsedSet));
    setSelectedId(id);
  }

  function toggleSelect(node) {
    setSelection((prev) => {
      const next = new Map(prev);
      if (next.has(node.id)) {
        next.delete(node.id);
      } else {
        next.set(node.id, {
          id: node.id,
          type: node.type,
          label: node.label,
          detail: node.meta?.detail,
          summary: node.meta?.summary,
          narrative: node.meta?.narrative,
        });
      }
      return next;
    });
  }

  function editWithSelection() {
    if (!selection.size) return;
    onAsk?.(instructionForSelection(Array.from(selection.values())));
  }

  const graphAndDetail = (
    <div className="flex flex-col gap-4 md:flex-row">
      <Card className="flex-1 overflow-auto" style={{ maxHeight: 520 }}>
        <svg width={width} height={height} className="block min-w-full">
          {links.map(({ from, to }) => {
            const a = nodesById.get(from);
            const b = nodesById.get(to);
            if (!a || !b) return null;
            return (
              <path
                key={`${from}->${to}`}
                d={linkPath(a, b)}
                className="stroke-ink-300 dark:stroke-ink-600"
                strokeWidth={1.5}
                fill="none"
                strokeLinecap="round"
              />
            );
          })}
          {visibleCites.map((c) => {
            const a = nodesById.get(c.from);
            const b = nodesById.get(c.to);
            return (
              <path
                key={`cites:${c.from}->${c.to}`}
                d={linkPath(a, b)}
                className="stroke-brand-500 dark:stroke-brand-300"
                strokeWidth={1.5}
                strokeDasharray="4,3"
                fill="none"
                strokeLinecap="round"
                opacity={0.6}
              />
            );
          })}
          {Array.from(nodesById.values()).map((node) => {
            const isDiamond = DIAMOND_TYPES.has(node.type);
            const notCompleted = node.type === 'version' && node.meta?.status !== 'completed';
            // A second, small line under the label: version status when not
            // completed, else a diff badge ("new"/"modified"/"removed") for a
            // sheet/chart that changed since the previous version — neutral ink,
            // deliberately not a new hue (see FILL's categorical-by-role comment).
            const secondLine = notCompleted
              ? { text: node.meta.status, className: node.meta.status === 'failed' ? 'fill-danger' : 'fill-warning' }
              : node.meta?.change_kind
                ? { text: node.meta.change_kind, className: 'fill-ink-500 dark:fill-ink-400' }
                : null;
            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y})`}
                className="cursor-pointer"
                onClick={() => toggle(node)}
              >
                <title>{node.label}</title>
                {node.hasChildren && node.collapsed && (
                  <circle
                    r={R + 4}
                    className="fill-none stroke-ink-400 dark:stroke-ink-500"
                    strokeWidth={1}
                    strokeDasharray="2,2"
                  />
                )}
                {node.id === selectedId && (
                  <circle r={R + 4} className="fill-none stroke-brand-500 dark:stroke-brand-300" strokeWidth={2} />
                )}
                {selection.has(node.id) && (
                  <circle
                    cx={R * 0.8}
                    cy={-R * 0.8}
                    r={3.5}
                    className="fill-brand-500 dark:fill-brand-300 stroke-white dark:stroke-ink-800"
                    strokeWidth={1}
                  />
                )}
                {isDiamond ? (
                  <rect
                    x={-R * 0.8}
                    y={-R * 0.8}
                    width={R * 1.6}
                    height={R * 1.6}
                    rx={2}
                    transform="rotate(45)"
                    className={`${FILL[node.type]} stroke-white dark:stroke-ink-800`}
                    strokeWidth={2}
                  />
                ) : (
                  <circle
                    r={R}
                    className={`${FILL[node.type] ?? 'fill-ink-400'} stroke-white dark:stroke-ink-800`}
                    strokeWidth={2}
                  />
                )}
                <text x={R + 8} y={4} className="select-none fill-ink-800 text-[12px] font-medium dark:fill-ink-100">
                  {truncate(node.label)}
                </text>
                {secondLine && (
                  <text x={R + 8} y={17} className={`select-none text-[10px] ${secondLine.className}`}>
                    {secondLine.text}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </Card>
      <Card className="w-full shrink-0 p-4 md:w-72">
        <DetailPanel
          node={selected}
          citesFrom={citesFrom}
          citesTo={citesTo}
          onReveal={reveal}
          onAsk={onAsk}
          selectable={selectable}
          isSelected={!!selected && selection.has(selected.id)}
          onToggleSelect={toggleSelect}
        />
      </Card>
    </div>
  );

  return (
    <div className="space-y-4">
      {graphAndDetail}
      {selectable && (
        <Card className="p-3">
          {selection.size ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-ink-600 dark:text-ink-300">Selected:</span>
              {Array.from(selection.values()).map((item) => (
                <span
                  key={item.id}
                  className="inline-flex items-center gap-1 rounded-full border border-ink-200 bg-ink-50 px-2 py-0.5 text-xs dark:border-ink-700 dark:bg-ink-800"
                >
                  {truncate(item.label, 20)}
                  <button
                    type="button"
                    onClick={() => toggleSelect(item)}
                    aria-label={`Remove ${item.label}`}
                    className="text-ink-400 hover:text-danger"
                  >
                    ×
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={editWithSelection}
                className="ml-auto flex shrink-0 items-center gap-1 rounded-full bg-brand-500 px-3 py-1 text-xs font-medium text-white hover:bg-brand-600"
              >
                Edit deck with {selection.size} selected
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <p className="text-xs text-ink-500">
              Click a node, then "Add to edit selection" in its detail panel — select a few and compose one edit
              instruction from all of them.
            </p>
          )}
        </Card>
      )}
    </div>
  );
}
