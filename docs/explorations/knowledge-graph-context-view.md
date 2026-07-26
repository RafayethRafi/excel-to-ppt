# Exploration: semantic context layer as a knowledge-graph tree

Branch: `explore/knowledge-graph-context-view`. Prompted by the Obsidian
forum thread on automated knowledge graphs with
[cognee](https://forum.obsidian.md/t/automated-knowledge-graphs-with-cognee/108834):
cognee has an LLM extract entities/relationships out of ~400 unstructured
documents, builds a graph + vector index over them, and exports it as an
Obsidian vault so it can be browsed as a graph (click a node, see its
neighbors). Question: can our "semantic context layer" — the project/file/
version/insight data we already hand to the chat agent
(`llm/workflows/edit_workflow/context.py`) — be surfaced the same way, so a
user clicks a top-level branch and drills down?

## Why our starting point is easier than cognee's

Cognee's hard problem is turning *unstructured* documents into a graph. Ours
isn't unstructured — it's already a strict hierarchy on disk
(`storage/manifests.py`, filesystem-first, no DB for this part):

```
Project
 └─ File (file_key)
     └─ Version (v1, v2, …)
         ├─ SheetInsights (per sheet, from analysis.json)
         │   └─ Insight (title + detail)
         ├─ chart_data.json datasets
         └─ edit history (edited/history/{deck,report}/{n}/)
```

`context.py` already walks exactly this tree to build the agent's system
prompt — it's the de facto "semantic context layer" today, just serialized
to flat text instead of a navigable structure. So step one isn't an
LLM-extraction pipeline like cognee's; it's exposing the tree that already
exists as graph nodes/edges instead of a string.

Where cognee-style extraction *would* add real value: `Insight.detail` is
free prose ("Revenue up 24% QoQ") with no pointer back to which chart/cell
it's citing. That's the one genuinely unstructured edge in our data —
worth a small LLM or regex pass later to link an insight node to the
specific dataset key in `chart_data.json`, giving a true semantic edge
rather than a hierarchy edge. Not needed for the first milestone.

## Proposed node/edge model

- **Nodes:** Project, File, Version, SheetInsight, Insight, ChartDataset,
  ChatEdit (each entry in the undo stack), ChatMessage (optional, cross-cutting).
- **Edges:** `contains` (hierarchy, the vast majority), `changed-in`
  (v(n-1) → v(n) via `diff_service`), `edited-by` (ChatEdit → Version it
  modified), and eventually `cites` (Insight → ChartDataset, the
  cognee-style semantic edge above).

This is deliberately closer to Obsidian's **Outline/folder tree** than its
force-directed graph view — physics-based layout fights a structure that's
already a tree. A collapsible tidy-tree (D3 `d3-hierarchy`, or even a plain
recursive `<ul>` with expand/collapse) gets the "click a major branch, dive
deeper" interaction cognee's screenshots show, without the jitter. Save a
force-graph layout (e.g. `react-force-graph`, closest to cognee's look) for
once `cites`-style cross-links exist and are worth visualizing as genuine
graph edges rather than a tree.

## Sketch of a first milestone

- **Backend:** one read-only endpoint, `GET /projects/{slug}/graph`, that
  walks the same manifests `context.py` already reads and returns
  `{nodes: [...], edges: [...]}`. No new storage — derived view, consistent
  with the "filesystem-first" rule in `backend/CLAUDE.md`.
- **Frontend:** new `features/files/viewers/` sibling, e.g. `GraphView.jsx` —
  root node = Project, click expands Files, click a File expands Versions,
  click a Version expands Insights/edits. Clicking an Insight or Version leaf
  opens the *existing* viewers (sheet grid / slides / report) as the detail
  pane, so the graph is a navigation layer over what's already built rather
  than a new rendering stack. `frontend/package.json` currently has no graph
  library — a tidy-tree doesn't need one; only add one when `cites` edges
  justify a real graph layout.

## What cognee flags as unsolved that we can likely do better on, for free

Cognee's own list of gaps: no way to tie graph edges back to input sources,
and no de-dup/merging of concepts. Both come for free here because the tree
is generated from structured manifests rather than LLM-extracted from prose
— every node already has a canonical source (a manifest path or a JSON key),
and there's nothing to de-dup since each node is a real object, not an
LLM-inferred entity that might be a near-duplicate of another.

## Status: all three milestones built (2026-07-26)

`services/graph_service.py` + `GET /projects/{slug}/graph` + `GraphView.jsx`
(navigation), plus both follow-ups below, are implemented and verified live
(light + dark mode, no console errors) on this branch, uncommitted.

## Open questions before building

1. Is the payoff mainly **navigation** (replace/augment the current
   file/version list UI) or genuinely **semantic exploration** (surfacing
   `cites`-style links between insights and the numbers behind them)? The
   milestone above only buys the former; the latter needs the extraction
   pass called out above.
2. Scope of first prototype: read-only viewer, or should graph nodes also be
   clickable *inputs* to chat (e.g. "click this Insight → ask the agent to
   expand on it")?

## Follow-up 1: what a `cites` edge would actually take

Cheaper than the original "small LLM/regex pass" guess. The insight-writing
call doesn't currently see chart data at all: `analyze_sheets()`
(`llm/workflows/deck_workflow/nodes/insights.py:14-24`) is only handed
`file_name` + `snapshot` + per-sheet CSV previews; the prompt
(`llm/prompts/deck/insights.yml:16-25`) has no chart-key vocabulary to draw
from, and `Insight` (`schemas/insights.py:6-8`) is just `{title, detail}`.

But `parse_node` builds `state.chart_data` (`dataprep_service.build_chart_datasets`)
**before** `analyze_node` runs (`graph.py:44-47` — `parse_node` then
`asyncio.gather(analyze_node, changes_node)`), and
`dataprep_service.chart_catalog()` already exists to compactly describe it
(`key, type, label, sheet, series_names, ...`) — `design.py:65` already
uses it for a different node. So this isn't a new pipeline; it's:

1. Thread `chart_catalog(state.chart_data)` into `analyze_sheets()`'s prompt
   (a few lines in `insights.py` + `insights.yml`).
2. Add `Insight.source_key: str | None` to the schema, ask the model to fill
   it from the catalog's `key`s (per-series grounding is possible too —
   `chart_catalog` already exposes `series_names` per key, not just one blob
   per sheet).
3. `graph_service._insight_nodes` (currently `graph_service.py:31-58`) reads
   it straight off `analysis.json` and adds a `cites` edge/label to the
   matching `chart:{file_key}:{version}:{key}` node — no new lookup.

Gap: this only grounds *new* analyses. Existing `analysis.json` files (like
`financial-project`'s) would show insights with no `source_key` until
re-analyzed — no backfill pass exists or is proposed here.

## Follow-up 2: what "click node → ask chat" would actually take

Chat is architecturally further from the graph than expected — not just
"add a callback."

- `ChatPanel` is mounted in exactly one place: `DeckViewerPage.jsx:10,139-144`
  (the per-version workspace). `ProjectDetailPage.jsx` — where `GraphView`
  actually lives — has never imported it.
- Chat *scope* is project-wide, not version-wide (`ChatStreamRequest.target`
  is `Optional` — `api/v1/schemas/chat.py:16-21` — a message can be sent with
  no target at all), but the *component* is only ever rendered next to a
  specific version's viewers, so today there's simply no chat panel
  anywhere near the graph.
- All chat state (`messages`, `input`, `streaming`, ...) is local `useState`
  inside `ChatPanel` itself (`ChatPanel.jsx:15-26`) — nothing lifts it to a
  shared context, and `ChatPanel` takes no prefill/imperative-send prop
  (`ChatPanel.jsx:13`'s props are just `{slug, target, onPreviewUpdated,
  readOnly}`).

So wiring "click Insight → ask the agent" needs one real decision first —
**where does that chat panel live on the project-detail page** (mount a
second `ChatPanel` there? move `GraphView` into `DeckViewerPage` instead,
next to the one that already exists?) — plus a small, genuinely new prop on
`ChatPanel` (a `prefillQuestion`/`forwardRef` send handle) that doesn't
exist yet. Not a large change, but not just "pass an onClick down," either.

## Both follow-ups: implemented

**`cites` edges.** `Insight.source_key` (optional) added to the schema;
`insights.py`/`insights.yml` now hand the insights LLM call the same
`chart_catalog` `design.py` already uses, so a new analysis can ground an
insight to a chart key. `graph_service.py` collects a `cites` list alongside
the tree (`build_project_graph` now returns `{root, cites}`, not a bare
tree) whenever a `source_key` matches a real chart-data key for that
version. `GraphView.jsx` renders these as dashed brand-colored cross-links
(only when both ends are currently visible), and the insight's detail panel
shows "→ cites chart: {label}" — clicking it expands every collapsed
ancestor on the path to the chart node and selects it (a `parentMap` built
once from the untouched tree, independent of collapse state, makes this a
plain ancestor-chain walk). The chart's own panel shows "Cited by N
insight(s)" back. Verified live by hand-patching one real insight's
`source_key` in `financial-project`'s `analysis.json` (a version analyzed
before this change has none — that gap from the original write-up is real
and still unaddressed; only newly-analyzed versions get grounded
automatically).

**Graph → chat.** Decision made: mount `ChatPanel` directly on
`ProjectDetailPage`, next to `GraphView`, only in the graph view (the page
widens to `max-w-7xl` there, matching `DeckViewerPage`'s two-column width).
`target` is sent as `null` — verified safe: the edit-tool node already
degrades gracefully with no target ("No file is open..."), and the
project-wide `context.py` briefing still grounds the answer. `ChatPanel`
gained a `prefill` prop (`{text, key}` — the key must change even for a
repeated question, since it's the effect's re-trigger) that populates and
focuses the input **without auto-sending** — the user still reviews/edits
before it goes out. Each node type gets its own templated question
(`questionFor` in `GraphView.jsx`); the "Ask the assistant about this"
button is hidden for read-only viewers and for `edit`-count nodes (nothing
conversational to ask there). Verified live end-to-end, including one real
round-trip send — which surfaced that **this project's chat is a real,
shared, persistent transcript** (Postgres, keyed by `project_slug`, visible
to every collaborator via either this new panel or the existing
per-version one) — the test question+answer were identified precisely by
`created_at` and deleted afterward, leaving the project's actual prior
history untouched.
