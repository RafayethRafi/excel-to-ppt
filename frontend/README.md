# xl2pptx — Frontend

React + Vite UI for the **Excel/CSV → PowerPoint** converter. It talks to a
filesystem-first, single-user backend (no auth) organised as
**projects → files → versions → decks**.

## Stack

- **React 18 + Vite 5** (JSX)
- **React Router 6** — Projects, project detail, file detail, deck viewer
- **@tanstack/react-query** — server state; polls (2s) while a version's deck is building
- **Tailwind CSS 3** — `darkMode: 'class'` with a persisted toggle

## Setup

```bash
# from frontend/ (bun, npm, or pnpm all work)
bun install           # or: npm install
cp .env.example .env  # set VITE_API_BASE_URL
bun run dev           # http://localhost:5173
```

`VITE_API_BASE_URL` must point at the backend including `/api/v1`
(e.g. `http://localhost:8000/api/v1`). No auth headers are sent.

## Layout

```
src/
├── main.jsx App.jsx index.css
├── config/                 # env-derived config, accepted upload types
├── lib/
│   ├── api.js              # fetch client over the backend (no auth)
│   └── theme.js            # light/dark toggle (persisted)
├── components/
│   ├── layout/             # AppLayout, Sidebar, TopBar
│   └── ui/                 # Button, Card, Badge, Spinner
├── features/
│   ├── projects/           # ProjectsPage, ProjectDetailPage, useProjects
│   └── files/              # FileDetailPage, DeckViewerPage, FileUpload, useFiles
├── hooks/  utils/  store/  assets/  pages/
```

## Flows

- **Projects** — create a project, then open it to upload spreadsheets.
- **Files** — uploading a spreadsheet creates v1; re-uploading a file with the
  same name-stem creates the next version (identical bytes are deduped). Each new
  version's deck is generated in the background — its status goes
  `pending → processing → completed | failed`; the UI polls until it settles.
- **Deck viewer** — a completed version shows its self-contained deck in an
  `<iframe>`, a `.pptx` download, its analysis (overall summary + per-sheet
  insights), and — for v≥2 — a change narrative vs. the previous version.

## Build

```bash
bun run build   # → dist/
bun run preview
```
