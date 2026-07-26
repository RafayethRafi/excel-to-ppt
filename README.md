# xl2pptx — Excel/CSV → AI-Designed PowerPoint

Upload a spreadsheet, get back a **themed, AI-designed PowerPoint deck** — with
**cross-version change tracking**: re-upload the same file later and the deck
includes a narrated "what changed" analysis against the previous version.

- **AI**: Google Gemini (`google-genai`) designs the slides as HTML; code owns
  the numbers (stats, chart data, diffs) so nothing on a slide is hallucinated.
- **Storage**: filesystem-first — no database, no object storage. A project is
  a folder; manifests are atomic JSON files.
- **Rendering**: the HTML deck (with Chart.js charts) is screenshotted per
  slide by headless Chromium (Playwright) and packed into a `.pptx`
  (python-pptx).
- **View & edit**: each version is viewable in-app as a **slide carousel**
  (pptx), a **read-only spreadsheet** (the upload), and a **PDF report**
  (analysis + version diff) — all downloadable. The app-created files (deck +
  report) are **editable by chatting** ("make slide 2's title bigger", "reword
  the report summary"); the app re-renders them. The uploaded spreadsheet is
  never modified. Numbers are always code-owned, so an edit can restyle/reword
  but never change a figure.
- **Chat**: one chat per project, streamed over SSE, built on LangGraph +
  Postgres.
- **Auth & collaboration**: multi-user accounts (Postgres-backed), session via
  an HttpOnly-cookie JWT. Each project has an owner and optional collaborators
  invited by username with **read** (view only) or **write** (upload + chat)
  access.
- **Email** (optional — Brevo SMTP): welcome email on signup, a notification
  when added as a collaborator, and a real forgot/reset-password flow. Degrades
  gracefully (logged, no error) if SMTP isn't configured.

## How it works

```
POST /projects/{slug}/files  (upload .xlsx/.xls/.csv)
  → ingest: match to a prior version by filename slug (re-upload = next version)
  → background pipeline:
       parse    → snapshot.json + chart datasets   (code, no LLM)
       analyze  ‖ changes                          (Gemini insights; v≥2 diff narrative)
       design   → Gemini writes themed HTML slides
       render   → deck.html → Playwright PNGs → deck.pptx
  → version status: pending → processing → completed | failed   (frontend polls)
```

Filename matching is by slug: `Q3 Sales.xlsx`, `q3_sales.xlsx`, and
`Q3-Sales.csv` are all versions of the same logical file (`q3-sales`).
Re-uploading identical bytes is deduped (no new version, no pipeline run).

## Repository layout

```
backend/    FastAPI app (Python 3.12, uv)  —  src/xl2pptx/
frontend/   React + Vite UI (JSX, Tailwind, react-query)
```

## Backend setup

```bash
cd backend
uv sync
uv run playwright install chromium     # headless browser for slide rendering (one-time)
```

Create `backend/.env`:

```env
GEMINI_API_KEY=your-gemini-api-key
# Optional overrides:
# GEMINI_MODEL=gemini-3.5-flash
# GEMINI_FALLBACK_MODEL=gemini-3-flash-preview
# STORAGE_DIR=data/projects

# Auth — required. SECRET_KEY has no default and must be set:
#   python -c "import secrets; print(secrets.token_urlsafe(32))"
SECRET_KEY=change-me
ALLOWED_ORIGINS=["http://localhost:5173","http://localhost:5174"]

# Postgres — required (user accounts), not just for chat. Locally, a Homebrew
# Postgres with peer auth works with an empty POSTGRES_USER (falls back to the
# OS user). Tables auto-create at startup (no migrations); startup fails fast
# if Postgres is unreachable.
POSTGRES_HOST=localhost
POSTGRES_PORT=5432
POSTGRES_USER=
POSTGRES_PASSWORD=
POSTGRES_DB=xl2pptx
# DB_SAVE gates only the chat feature's LangGraph checkpointer (optional;
# chat degrades gracefully if left false or the checkpointer can't start).
# DB_SAVE=true

# Email (optional — Brevo SMTP). Leave blank to disable (logged, no error).
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_LOGIN=
SMTP_PASSWORD=
FRONTEND_URL=http://localhost:5174   # used to build the password-reset link
```

Everything else (projects, files, decks) stays filesystem-first; Postgres
backs user accounts plus the chat transcript + LangGraph checkpointer.

Run:

```bash
uvicorn xl2pptx.main:app --reload      # http://localhost:8000
```

Generated projects/decks live under `backend/data/projects/`. Tests:
`uv run pytest`.

## Frontend setup

```bash
cd frontend
bun install        # or npm install
bun run dev        # http://localhost:5173
```

Optional `frontend/.env` (defaults to the local backend):

```env
VITE_API_BASE_URL=http://localhost:8000/api/v1
```

## API overview

Base URL: `/api/v1`

| Endpoint | Purpose |
|---|---|
| `POST /auth/signup` · `login` · `logout` · `GET /auth/me` | Accounts — session is an HttpOnly-cookie JWT |
| `POST /auth/forgot-password` · `POST /auth/reset-password` | Email a reset link (generic response either way) · redeem it for a new password |
| `POST /projects` · `GET /projects` · `GET /projects/{slug}` | Project CRUD (caller must own/collaborate to read; response includes `viewer_role`) |
| `GET/POST /projects/{slug}/collaborators` · `DELETE .../collaborators/{user_id}` | Invite (by username, existing account required) / list / remove — owner-only to manage |
| `POST /projects/{slug}/files` (multipart `file`) | Upload → ingest version → run pipeline |
| `GET /projects/{slug}/files` · `.../files/{file_key}` | File manifests (poll for version status) |
| `GET .../versions/{v}/analysis` \| `changes` \| `snapshot` | Pipeline artifacts (JSON) |
| `GET .../versions/{v}/deck` | Self-contained HTML deck (iframe-able) |
| `GET .../versions/{v}/deck.pptx` | Download the PowerPoint (edited copy if present) |
| `GET .../versions/{v}/source` · `sheet` | Uploaded file (view/download) · bounded grid JSON |
| `GET .../versions/{v}/slides` · `slides/{i}` | Slide count · one slide PNG (the deck viewer) |
| `GET .../versions/{v}/report.pdf` | Analysis + diff PDF report (edited copy if present) |
| `GET .../versions/{v}/edits` | Applied chat-edit count per artifact (`{deck, report}`) |
| `POST .../versions/{v}/undo?artifact=deck\|report` | Discard the latest chat edit (pops one snapshot) |
| `POST .../versions/{v}/reset?artifact=deck\|report` | Discard all chat edits, revert to original |
| `POST /projects/{slug}/chat/stream` (SSE) | One edit-chat turn (tokens + `preview_updated` + `done`) |
| `GET /projects/{slug}/chat/messages` · `DELETE /projects/{slug}/chat` | Transcript · clear chat |
| `GET /health` · `GET /health/ready` | Liveness / storage-writable probe |

## Notes

- Every project/file/chat endpoint requires a session. A caller with no role
  on a project gets `404` (hides its existence); a `read` collaborator hitting
  a write-only action (upload, chat) gets `403`.
- Deck HTML is fully offline (Chart.js and data are inlined); the deck endpoint
  can be embedded directly in an `<iframe>` — the session cookie attaches to
  the iframe/image/download requests automatically, no frontend token wiring
  needed.
- Deeper docs for contributors/AI agents: `backend/CLAUDE.md` and
  `frontend/CLAUDE.md`.
