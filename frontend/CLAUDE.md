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

## Direct-manipulation design mode (2026-07-27)

`DeckViewerPage`'s deck tab gained an "Edit design" toggle (gated `!readOnly`)
next to the tab bar — a second, faster editing mode alongside chat. It swaps
the default `SlideCarousel` PNG view for `viewers/DeckDesignEditor.jsx`, a
live `<iframe src={api.deckUrl(..., {interactive: true})}>` the user can
click into (the backend injects a click-to-select script/style at serve time
only — see backend/CLAUDE.md). Frontend and backend are different origins in
dev, so all interaction crosses `postMessage`, not direct DOM access:
`deck-edit:selected`/`deck-edit:cleared` from the iframe position a floating
`DirectEditInspector.jsx` (font-size/weight, color/background, text-align,
width/height); every control change posts a `deck-edit:preview` message back
into the iframe for instant, network-free visual feedback, and only the
inspector's explicit **Apply** button calls `useApplyDirectStyleEdit`
(`useViewer.js`, a plain `useMutation` wrapping the new
`api.applyDirectStyleEdit`). On success the caller invokes the page's
existing `bustPreview()` — the same cache-bust + `['slides']`/`['sheet']`/
`['edits']` invalidation a chat edit's `preview_updated` SSE frame already
triggers, so both editing paths converge on one invalidation contract instead
of a second one. `DirectEditInspector` follows `ChatPanel.jsx`'s
`ModelPicker` for its anchored-popover/outside-click/Escape mechanics — the
one existing floating-popover precedent in this codebase — since no generic
Modal/Popover primitive exists in `components/ui/`.

*Pagination fix, same day.* The assembled deck has no on-screen pagination of
its own (every `<section class="slide">` just stacks in normal document
flow — `page-break-after` is print-only CSS), so the first version of this
editor showed an oversized, uncropped corner of slide 1 inside its 16:9 box
with slides 2+ unreachable except via scrollbars inside the iframe. Fixed by
having `direct_edit.js` report `{slideCount, slideWidth, slideHeight}` on
load and support a `deck-edit:show-slide {slideIndex}` message that hides
every slide but the requested one; `DeckDesignEditor` now tracks its own
`slideIndex` (Prev/Next + a numbered strip, mirroring `SlideCarousel`) and
fits the iframe to the panel via a `ResizeObserver`-driven CSS
`transform: scale()` on the iframe element itself (its internal viewport
stays at the deck's real px size, so click coordinates reported from inside
it are untouched — only the *visual* box is scaled, which is why bbox values
from the iframe are multiplied by that same scale factor before positioning
the inspector). This navigation is plain client-side JS/CSS — no LLM call
involved, same as the rest of direct-manipulation editing.

*Stale-inspector fix, same day.* `DirectEditInspector` derives its initial
font-size/color/align state from `currentStyle` via lazy `useState(() => ...)`
initializers, which only run once — since React reuses the same component
instance across different selections (same position in the tree), clicking a
new element left the inspector showing the *previous* element's values (and
its pending-edits ref could leak into the new one too). Fixed by keying it
per selection (`key={slideIndex:elementPath}` in `DeckDesignEditor`), forcing
a fresh instance — and fresh state — on every click.

*Border-clamping + cache-busting fix, same day, found via a deep regression
pass (real backend/frontend live, not the earlier hand-built fixture — see
backend/CLAUDE.md for the real path-computation bug this same pass found).*
Two more real bugs, both user-reported:
1. **Inspector clipped near a slide's edge.** It only ever positioned itself
   `bbox.y + bbox.height + 8` (below) and `max(8, bbox.x)` (right of the
   click), with no bounds checking against the container — clicking near the
   bottom/right routinely ran the ~260px-tall panel off the visible area.
   Fixed with a measure-then-place pass in `DirectEditInspector` (`useLayoutEffect`
   reading the panel's own `offsetWidth`/`offsetHeight` once rendered, then
   flipping above the element when there isn't room below, and clamping both
   axes against a new `containerSize` prop) — runs before paint, so there's no
   visible jump from the naive estimate to the corrected position. Also fixed
   a latent related bug: the bbox from a click was pre-multiplied by `scale`
   once, at message-receipt time, so a window resize while something was
   selected would leave the inspector positioned against a stale scale
   factor; `DeckDesignEditor` now stores the iframe's raw bbox and
   re-multiplies by the *current* `scale` at render time instead.
2. **Applied edits looked like they "didn't take."** The iframe's `src`
   never actually changed string across a `key={bust}` remount — fixed by
   cache-busting it (`&t=${bust}`), matching `SlideCarousel`/`ReportViewer`'s
   existing convention for the same reason.

Verified live end-to-end (real project, real Playwright browser automation,
not a hand-built fixture): clicking an element near a slide's bottom-right
corner now opens the inspector fully inside the panel (confirmed all four
edges via bounding-box math, and confirmed it flipped above the element);
applying a color change to that same element now returns `200` (previously
409'd — see backend/CLAUDE.md for why) and is visibly the new color after
the remount; re-verified the previously-working case (a title that happened
to be a slide's first child) and cross-slide editing after paginating still
work.

## Backend contract (see backend/CLAUDE.md)

`POST /projects` · `GET /projects` · `GET /projects/{slug}` ·
`POST /projects/{slug}/files` (multipart `file`) · `GET /projects/{slug}/files` ·
`GET /projects/{slug}/files/{file_key}` ·
`GET .../versions/{v}/{analysis|changes|snapshot}` (JSON) ·
`GET .../versions/{v}/deck` (HTML) · `GET .../versions/{v}/deck.pptx` (download).
Uploading the same name-stem creates the next version (`is_new_version=true`);
identical bytes are deduped (`is_new_version=false`).
