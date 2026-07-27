# xl2pptx Frontend — Knowledge Base (CLAUDE.md)

Standing context for anyone (human or AI) working in `excel_to_powerpoint/frontend/`.

## What this is

React + Vite UI for the Excel/CSV → PowerPoint converter. JSX (not TS), Tailwind
with `darkMode: 'class'`, and a thin `lib/api.js` client over the FastAPI backend
at `VITE_API_BASE_URL` (which includes `/api/v1`). The backend is filesystem-first
and single-user, so there is **no auth** — no login, no tokens, no `Authorization`
header.

## Architecture

- **Data model:** projects → files → versions → decks. A project has files; a file
  has versions; each version can have a snapshot, analysis, changes (v≥2), and a
  generated deck (HTML + `.pptx`).
- **Data:** `@tanstack/react-query`. Query keys: `['projects']`, `['project', slug]`,
  `['files', slug]`, `['file', slug, fileKey]`, `['analysis', slug, key, v]`,
  `['changes', slug, key, v]`. The file / file-list queries poll every 2s while any
  version's status is `pending`/`processing` (deck built in the background), else
  they stop.
- **Routing:** React Router. `/` (projects), `/projects/:slug`,
  `/projects/:slug/files/:fileKey`,
  `/projects/:slug/files/:fileKey/versions/:version`; unknown paths redirect to `/`.
- **Deck + download:** the deck `<iframe>` `src` and the `.pptx` anchor `href` point
  straight at the backend via absolute URLs from `api.deckUrl` / `api.pptxUrl` — the
  deck HTML is never fetched through JS.
- **Styling:** Tailwind tokens in `tailwind.config.js` (`brand`, `ink`, status
  colors). Theme toggle in `lib/theme.js` persists to localStorage and runs before
  mount in `main.jsx`.

## Conventions

- One `lib/api.js` for all backend calls — don't scatter `fetch` across components.
  Add new endpoints there.
- Feature folders own their pages + hooks (`features/<area>/`); shared building
  blocks live in `components/ui` and `components/layout`.
- Keep components presentational; put server state in react-query hooks
  (`features/files/useFiles.js` is the pattern to copy).

## Version workspace + chat editing (2026-07-24)

`DeckViewerPage` is now a two-column **document workspace** (was a single squeezed
deck iframe): left = tabbed viewers, right = the project chat panel.
- **Viewers** (`features/files/viewers/`): `SlideCarousel` (deck as per-slide PNGs
  — prev/next + thumbnails, the stable pptx preview), `SheetGrid` (read-only xlsx
  with sheet tabs), `ReportViewer` (the PDF report in an iframe). Hooks in
  `useViewer.js` (`useSlides`, `useSheet`). Each tab has its own Download action;
  deck/report tabs also have **Discard latest change** / **Discard all changes**
  plus a live badge of the applied-edit count (from `['edits', slug, key, v]`,
  invalidated on every edit/undo/reset). Undo = `api.undoEdit` (pops one
  snapshot); discard-all = `api.resetEdits`.
- **Chat** (`ChatPanel.jsx`): one chat per project (no Clear button). `lib/api.js#streamChat` reads
  the SSE stream via `fetch` + `res.body.getReader()` (POST body needed, so not
  `EventSource`) and calls `on{Token,EditStatus,PreviewUpdated,Done,Error}`. The
  panel sends a `target` ({file_key, version, artifact}) each turn so the agent
  edits what's open (the xlsx is read-only → targeted as `deck`). On
  `preview_updated` the page bumps a `bust` counter (cache-busts slide `img`/report
  `iframe` URLs) and invalidates the `['slides']`/`['sheet']` queries so the viewer
  reloads the re-rendered file.
- New `lib/api.js`: `getSheet`, `getSlides`, `slideUrl`, `sourceUrl`, `reportUrl`
  (all support `{download}`/cache-bust), `getChatMessages`, `clearChat`,
  `streamChat`, `resetEdits`.

## Knowledge-graph explorer (2026-07-26/27)

`features/projects/GraphView.jsx` — a hand-rolled SVG collapsible tidy-tree
(no graph library added; the data is already hierarchical) over
`graph_service`'s tree (see backend/CLAUDE.md). Two scopes via props:
- no `fileKey`/`version` → whole project (`useProjectGraph`), mounted on
  `ProjectDetailPage`'s "Knowledge Graph" toggle, alongside a second
  `ChatPanel` (`target: null` — Q&A only, no file open to edit).
- `fileKey`+`version` given → one version (`useVersionGraph`,
  `useViewer.js`), mounted as `DeckViewerPage`'s fourth tab, reusing the
  page's *existing* `ChatPanel` (real `{file_key, version, artifact}` target
  → edits from here actually apply). `selectable` prop turns on a
  multi-select "edit tray": tag insight/sheet/chart/change nodes via a
  detail-panel toggle (deliberately not overloading the canvas click), then
  compose one draft instruction from all of them.
- `ChatPanel` gained a `prefill` prop (`{text, key}`) — populates + focuses
  the input without auto-sending; both the single-node "Ask about this" and
  the multi-select tray's "Edit with N selected" use it the same way.
- Node color is categorical-by-role, not invented per-feature: brand teal for
  the structural spine (project/file/version), neutral ink for content
  leaves and diff badges ("new"/"modified"/"removed" on a changed
  sheet/chart), the existing mustard `edit` token reused for chat-edit nodes
  since that's already its meaning elsewhere in the app.

## Backend contract (see backend/CLAUDE.md)

`POST /projects` · `GET /projects` · `GET /projects/{slug}` ·
`POST /projects/{slug}/files` (multipart `file`) · `GET /projects/{slug}/files` ·
`GET /projects/{slug}/files/{file_key}` ·
`GET .../versions/{v}/{analysis|changes|snapshot}` (JSON) ·
`GET .../versions/{v}/deck` (HTML) · `GET .../versions/{v}/deck.pptx` (download).
Uploading the same name-stem creates the next version (`is_new_version=true`);
identical bytes are deduped (`is_new_version=false`).
