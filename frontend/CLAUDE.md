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

## Backend contract (see backend/CLAUDE.md)

`POST /projects` · `GET /projects` · `GET /projects/{slug}` ·
`POST /projects/{slug}/files` (multipart `file`) · `GET /projects/{slug}/files` ·
`GET /projects/{slug}/files/{file_key}` ·
`GET .../versions/{v}/{analysis|changes|snapshot}` (JSON) ·
`GET .../versions/{v}/deck` (HTML) · `GET .../versions/{v}/deck.pptx` (download).
Uploading the same name-stem creates the next version (`is_new_version=true`);
identical bytes are deduped (`is_new_version=false`).
