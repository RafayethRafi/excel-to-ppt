# xl2pptx Backend — Knowledge Base (CLAUDE.md)

Standing context for anyone (human or AI) working in `excel_to_powerpoint/backend/`.

> **Maintenance rule:** when a significant change lands (endpoint, node, prompt,
> manifest field, storage layout, env var, convention), update this file the
> same session.

## What this is

Excel/CSV → **AI-designed PowerPoint deck** with **cross-version change
tracking**. **Filesystem-first for project/deck data: no object storage.** A
project is a folder; uploads are matched to prior versions **by filename
slug** (re-upload = next version). AI is **Google Gemini** (`google-genai`),
not Anthropic. **Postgres is required** (not optional) — it backs user
accounts (multi-user auth + project collaboration) as well as the chat
transcript/checkpointer; see "Auth + collaboration" below.

## Architecture

```
POST /projects/{slug}/files (upload)
  → repository.ingest_upload  (resolve version by name-slug + checksum dedupe)
  → BackgroundTask: llm.workflows.deck_workflow.graph.run_pipeline
       parse_node    → snapshot.json (+ chart datasets in memory)
       [ analyze_node ‖ changes_node ]     (asyncio.gather; changes_node no-op on v1)
       design_node   → Gemini writes themed HTML slides
       render_node   → assemble(HTML+Chart.js+data island)=deck.html
                       → Playwright PNGs → python-pptx = deck.pptx
  → version status: pending → processing → completed | failed  (in file.json)
```

**Package layout mirrors growvana-ai-backend** (`api/`, `core/`, `llm/`,
`services/`, `storage/` (its `db/` analogue), `utils/`). There is no `ai/` or
top-level `workflow/` folder: LLM code lives under `llm/` (prompts grouped per
workflow in `llm/prompts/deck/`; the pipeline as
`llm/workflows/deck_workflow/{graph.py, state.py, nodes/, schemas/}` — one file
per node, each node owning its own prompt-load + LLM call), and
provider/heavy-lifting code lives in flat `services/*_service.py` modules
(growvana's `google_gemini_service.py` / `html_render_service.py` pattern).

**Division of responsibility:** Gemini owns *judgement* (insights, change
narrative, slide design + theme). Code owns *the numbers* —
`services/dataprep_service.py` computes the snapshot stats and the chart
datasets (`window.__DECK_DATA`), so chart values are never hallucinated. The
v≥2 diff is computed by `services/diff_service.py` (authoritative); Gemini only
narrates it. Cell comparison uses float tolerance (`math.isclose`, rel 1e-9) so
Excel re-save float-serialization noise doesn't report phantom changes.

## Storage = the data model

`data/projects/{slug}/project.json` and
`.../files/{file_key}/file.json` (manifest with `versions[]`) plus
`.../versions/v{n}/{source.*, snapshot.json, analysis.json, changes.json,
deck.html, deck.pptx}`. All manifests are Pydantic → atomic JSON
(`storage/manifests.py`). `storage/repository.py` is the ONLY writer; version
creation is serialized per file by an asyncio lock. `file_key = slug(filename
stem)` — this is how "match by name" works; `slugify` normalizes underscores to
hyphens so `Q3 Sales.xlsx` / `q3_sales.xlsx` are the same file. Manifests mirror
the parked `supabase/migrations/` (reintroduce a DB later without reshaping).
Known gap: a `failed` version can't be reprocessed by re-uploading identical
bytes (checksum dedupe skips the pipeline) — needs a retry endpoint.

## Key modules

- `core/config.py` — `settings` singleton; `STORAGE_DIR`, `GEMINI_MODEL`
  (default `gemini-3.5-flash`, env-overridable), slide/render sizes, limits.
- `core/loader.py` — YAML prompt loader (`load_prompt("deck/insights", key)`,
  slash = subfolder under `llm/prompts/`, cached).
- `services/gemini_service.py` — `generate_text` / `generate_structured` over
  google-genai (verified v1.33.0; `.parsed` with `model_validate_json`
  fallback). Model-id policy lives here. Transient errors
  (429/500/503/UNAVAILABLE) retry up to 4 attempts with exponential backoff
  (`_generate_with_retry`).
- `parse_workbook` (parse node) picks the pandas engine from the known file type
  (`openpyxl` for xlsx, `xlrd` for xls) instead of letting pandas sniff bytes —
  the sniffer misreads some valid xlsx zips as a bare "zip". `excel_parser_service`
  also rejects a **non-OOXML zip up front** (Apple Numbers `Index/*.iwa`, ODS) with
  a clear "export to .xlsx" message; without it these fail deep in pandas. (A
  `.numbers`/`.ods` renamed to `.xlsx` passes the upload's extension-only check,
  so this is where it's caught — the version is marked `failed` with that message.)
- `services/` also holds `excel_parser_service` / `csv_parser_service` /
  `dataprep_service` / `diff_service` / `deck_assembly_service` (build_deck_html)
  / `html_render_service` (Playwright PNGs) / `pptx_export_service`, plus
  `assets/chart.umd.min.js` (vendored Chart.js v4) + `render.js`.
- `services/graph_service.py` — `build_project_graph`/`build_version_graph`,
  the read-only tree behind the frontend's knowledge-graph explorer (project-
  or version-scoped); derives everything from manifests + artifacts already on
  disk, no new computation. See the 2026-07-26/27 log entries below.
- `llm/prompts/deck/{insights,change_summary,design}.yml` — the design prompt is
  the design-critical one.
- `llm/workflows/deck_workflow/` — `graph.py` (run_pipeline), `state.py`,
  `nodes/{parse,insights,changes,design,render}.py`, `schemas/insights.py`.

## Conventions

- Endpoints thin; logic in `storage/` + `llm/workflows/` + `services/`. Custom exceptions in
  `core/exceptions.py` render to `{error, message, details}`.
- Deck HTML contract: Gemini outputs `<style>` + `<section class="slide">`s,
  charts as `<div class="chart" data-key data-type>`; **offline only** (no
  external fonts/CSS/JS/images — the renderer runs headless). `assemble` inlines
  Chart.js + `render.js` + the data island. Each `.slide` is a fixed 1280×720
  box with `overflow:hidden`, so **`render.js` scale-to-fits** any slide whose
  content overflows: it wraps the slide's content, measures the true height, and
  applies a uniform `transform: scale()` so nothing is clipped (the `.slide` box
  itself stays 1280×720 → screenshots keep size + 16:9). Fit runs after charts
  draw, before `__deckReady`. Note: fit is baked into `render.js` at assemble
  time, so **existing decks only benefit once re-rendered** (re-upload → new
  version, or a chat edit).

## Operational notes

- Requires `playwright install chromium` after `uv sync`.
- `GEMINI_MODEL`: default `gemini-3.5-flash`; if it 404s, set the real published
  id in `.env`. `gemini-3.5-flash` frequently 503s under load; after retries are
  exhausted each call falls back once to `GEMINI_FALLBACK_MODEL` (default
  `gemini-3-flash-preview`, `""` disables). Primary is re-tried first on every
  new call, so traffic returns to 3.5-flash when the spike passes.
- One live run (2026-07-21 01:25) saw the whole `data/` tree emptied
  mid-pipeline by something outside the app — no tree-delete code exists in
  `src/`, and forensics (brctl log, unified log, CloudDocs layout) found no
  iCloud/sync-daemon involvement. Cause unknown; it did not reproduce. If it
  recurs, point `STORAGE_DIR` at a path outside Desktop/Documents and re-check.
- The pipeline runs in a FastAPI BackgroundTask; for heavier concurrency swap it
  for a real queue without changing node signatures.

## Status

**Verified live end-to-end (2026-07-21):** v1 upload → analysis → themed deck →
pptx, then `q3_sales.xlsx` re-upload matched `Q3 Sales.xlsx` → v2 with correct
diff stats + change-narrative slide. Test artifacts live under
`data/projects/demo-sales/` (safe to delete). All 8 unit tests pass.
The old SQLAlchemy/Supabase layer was removed; `supabase/migrations/` is kept as
parked reference only.

Live-run findings: `.env` uses `GOOGLE_API_KEY` (a `GOOLE_API_KEY` typo was
fixed). `gemini-3.5-flash` is a valid id but 503s under load — handled by the
retry + fallback chain (verified live end-to-end with default settings while
3.5-flash was 503ing). `gemini-2.x` ids 404 on this key.

**2026-07-24 — Multi-format viewers + chat-based editing (PLAN.md).** Big feature
landing, built to mirror the sibling `blackbox365` project's chat stack.

*Displayable/downloadable files (M1, no LLM/DB):* every version now also exposes
its **uploaded xlsx** (read-only grid), the deck as **per-slide PNGs**
(`slides/slide-NN.png`, the stable viewer — replaces the squeezed live-HTML
iframe), and a new **PDF report** (`report.html`/`report.pdf` = insights +
v(n-1)→v(n) diff). New services: `report_service` (build_report_html +
`ensure_report`), `preview_service` (`ensure_slides`, `sheet_grid`);
`html_render_service.render_html_to_pdf` (Playwright `page.pdf()`). The render
node now also saves the PNGs (reused from the deck render) + `chart_data.json` +
`deck_body.html` (the AI slide markup on its own, so edits don't touch the ~240KB
assembled doc). Endpoints under the files router: `.../source`, `.../sheet`,
`.../slides`(+`/{i}`), `.../report.pdf`. Artifacts are generated by the pipeline
and **lazily backfilled** by the endpoints for pre-existing decks.

*Chat editing (M2–M4).* **This is the ONLY use of a database.** Postgres holds the
per-project chat transcript (`chat_messages`, SQLAlchemy) + the LangGraph
checkpointer's working memory (psycopg pool). All DB startup is gated by
`DB_SAVE` (main.py `_init_chat_db`); on any failure the app runs normally with
chat disabled (`app.state.db_manager = None`). **No auth** → scoped by
`project_slug` (one chat per project; checkpoint thread `deck-chat::<slug>`). New
`db/` package (base, session, db_manager, init_db, models/chat, crud/chat) mirrors
blackbox365; `llm/utils/checkpoint_serde.py` registers `EditState`/`EditRecord`.
The chat is a LangGraph tool-agent (`llm/workflows/edit_workflow/`:
graph/state/context/nodes/agent + `edit_tools.py`) using
**langchain-google-genai**; the agent binds `EditDeck`/`EditReport` tools that
**execute** (unlike blackbox's describe-only UI tools): apply → re-render → write
the version's `edited/` working copy (originals stay immutable; the viewer +
`deck.pptx`/`report.pdf` endpoints prefer `edited/` when present). **Chat edits
form an undo stack** (`services/edit_history_service.py`): each successful edit
snapshots the resulting edited fileset into `edited/history/{artifact}/{n}/`, so
`POST .../undo?artifact=deck|report` pops the top snapshot and restores the one
below (or reverts to the original when the stack empties), while `POST
.../reset?artifact=…` clears the whole stack; `GET .../edits` returns the applied
count per artifact (`{deck, report}`). Apply services:
`deck_edit_service` (rewrite `deck_body.html` → re-assemble via
`deck_assembly_service` → PNGs/pptx; **code re-injects the data island so numbers
can't change**) and `report_edit_service` (rewrite `report.html` → re-render pdf).
**Chat edits are NOT versions** — a new version still comes only from a re-upload;
the transcript is context. SSE endpoint `POST /projects/{slug}/chat/stream` frames:
`ai_message_token` · `edit_status` · `preview_updated` (→ viewer reloads with a
cache-bust) · `done` · `edit`(via `edits`) · `error`; plus `GET .../chat/messages`
and `DELETE .../chat`. The agent has the same retry+fallback policy as the
pipeline (gemini-3.5-flash 503s under load → gemini-3-flash-preview). **Known
follow-up:** a long edit emits no frames until it finishes (LLM + re-render), so a
2-min Gemini 503 storm can time out a short-lived HTTP client; browsers keep the
fetch stream open, but an SSE keepalive / early `edit_status` frame would harden
it. Deps added: sqlalchemy, asyncpg, psycopg[binary,pool], langgraph,
langgraph-checkpoint-postgres, langchain-core, langchain-google-genai. Local dev
uses a Homebrew Postgres (`xl2pptx` DB, peer auth — `POSTGRES_USER` empty → OS
user). Checkpointer uses `AsyncPostgresSaver` (the shallow saver lacks
`adelete_thread` in this langgraph version).

**2026-07-23 — `storage/` package reconstructed.** The unanchored `storage/`
line in `backend/.gitignore` had excluded `src/xl2pptx/storage/` from the
initial commit, so fresh clones crashed with `ModuleNotFoundError`. The package
(`paths.py`, `manifests.py`, `repository.py`) was rebuilt from its call sites,
`tests/test_storage.py`, this file, and the frontend's field usage
(`VersionEntry` includes `artifacts` + `has_changes`; manifests keep ISO-string
timestamps). The gitignore line is now anchored (`/storage/`). All 9 unit tests
pass; server boot + project CRUD verified live.

**2026-07-25 — Multi-user auth + project collaboration.** Every project/file/
chat endpoint now requires a session; each project has an owner and optional
read/write collaborators.

*Accounts.* `db/models/user.py` (`users` table — username unique, bcrypt
`hashed_password`) + `db/crud/user.py` (`crud_user`), same shape as
`db/crud/chat.py`. Session is a **JWT in an HttpOnly cookie**
(`settings.COOKIE_NAME`), not a bearer token — several endpoints are loaded
directly by the browser as resources (deck iframe, slide `<img>`, `.pptx`/
`report.pdf` downloads) and can't attach an `Authorization` header; cookies
attach to all of these automatically. `core/security.py` adds
`hash_password`/`verify_password` (bcrypt) and `create_access_token`/
`decode_access_token` (PyJWT, `HS256`, `settings.SECRET_KEY` — **no default,
must be set**). `core/deps.py` (new) has `get_current_user` (reads the cookie,
loads the user). `api/v1/endpoints/auth.py`: `POST /auth/{signup,login,logout}`
+ `GET /auth/me`. `ALLOWED_ORIGINS` defaults to explicit localhost origins now
(was `["*"]`) — required because `allow_credentials=True` + wildcard origin is
rejected by browsers for credentialed (cookie) requests.

*Project ownership + collaboration* lives in the **filesystem manifest**, not
a DB table: `ProjectManifest` (`storage/manifests.py`) gained `owner_id`,
`owner_username`, and `collaborators: list[Collaborator]` (`{user_id,
username, role: "read"|"write"}`), plus `role_for(user_id)` →
`"owner"|"read"|"write"|None`. `storage/repository.py` gained
`add_collaborator`/`remove_collaborator`/`list_collaborators`;
`create_project`/`list_projects` now take the caller's identity. Invites are
**by username, immediate, no email/pending state** — the invited username
must already have an account (sign up first); this matches the app's no-email
pragmatic style.

*Authorization* — `core/deps.py`: `require_project_role("read"|"write")`
(factory) and `require_project_owner` resolve the project by the `slug` path
param and check `role_for(current_user.id)`. **A caller with no role gets 404
(hides project existence); a member whose role is too low gets 403** — e.g. a
`read` collaborator hitting an upload/chat-write endpoint. Every route in
`projects.py`/`files.py`/`chat.py` now carries one of these as a `Depends()`
(module-level `_read`/`_write` aliases in each file). `GET /projects` and
`GET /projects/{slug}` responses carry a computed `viewer_role` (not
persisted) so the frontend can gate UI without a second call. New endpoints:
`POST/GET/DELETE /projects/{slug}/collaborators[/…]` (management is
owner-only via `require_project_owner`).

*Startup* (`main.py`) — Postgres bootstrap (`db.init_db.check_and_create_db`
+ `init_models`) now runs **unconditionally and fatally** (renamed
`_init_core_db`; was folded into the old, `DB_SAVE`-gated, non-fatal
`_init_chat_db`). `DB_SAVE` now gates *only* the LangGraph checkpointer pool
(renamed `_init_chat_checkpointer`) — that piece alone still degrades
non-fatally, since chat remains optional while accounts are not.

*Tests* — `tests/conftest.py` gained a session-scoped `_init_db` fixture
(creates tables directly, since `ASGITransport` doesn't run the app's
`lifespan`), an autouse `_isolate_storage` fixture (monkeypatches
`settings.STORAGE_DIR` to `tmp_path` so tests don't write into the real
`data/projects`), and a `client_factory` fixture (independent cookie jars —
needed to test owner/collaborator interactions between two logged-in users
in one test). `pyproject.toml` pins
`asyncio_default_fixture_loop_scope`/`asyncio_default_test_loop_scope` to
`"session"` — the module-level `async_engine` (`db/session.py`) is bound to
whichever event loop first uses it, so pytest-asyncio's default per-test loop
caused `asyncpg`/`RuntimeError: ... attached to a different loop` failures
until pinned. `tests/test_auth.py` + `tests/test_collaboration.py` (16 new
tests) use the lightweight `DELETE .../chat` endpoint to probe write
permission (same `require_project_role("write")` dependency as
upload/chat-stream, without triggering the Excel→PPTX pipeline). **Running
the test suite now requires a reachable local Postgres** (same as running the
app), not just for chat as before.

**2026-07-26 — Transactional email (Brevo HTTP API): welcome, invite,
password reset.** `services/email_service.py` (new): `send_email(to,
subject, html_body)` POSTs to Brevo's REST API
(`https://api.brevo.com/v3/smtp/email`) via `httpx`, plus three plain
f-string HTML templates (`welcome_email_html`, `collaborator_invite_html`,
`password_reset_html`) — no templating layer, matches the rest of the app's
"don't add abstractions beyond what's needed." **HTTP API, not SMTP** — the
first implementation used `aiosmtplib` over SMTP (587/STARTTLS), but SMTP
ports (587/465/25) turned out to be blocked outbound in this dev sandbox
while HTTPS wasn't; Brevo's REST API rides HTTPS instead, so it works
regardless of that restriction and is generally more firewall-friendly in
production too. **Optional integration**, same convention as
`DB_SAVE`/`ENABLE_AI`: `settings.email_enabled` is `BREVO_API_KEY and
EMAIL_FROM_ADDRESS` both set; if not, `send_email` logs and no-ops rather
than failing the caller. Sends are always scheduled via FastAPI
`BackgroundTasks` from the endpoint (never awaited inline), so network
latency/failures never touch the HTTP response.

Two Brevo credential gotchas hit while wiring this up, worth remembering:
the SMTP key (`xsmtpsib-...`, from the "SMTP" tab) is **not** the same
credential as the v3 API key (`xkeysib-...`, from the "API Keys" tab) — the
API rejects the SMTP-style key with `401 Key not found`. Separately, Brevo
accounts can have an IP allowlist (Settings → Security → Authorised IPs);
a new/unrecognized calling IP gets `401` with a message naming the IP and a
link to authorize it.

*Schema*: `User` (`db/models/user.py`) gained `email: Optional[str]`
(nullable — accounts predating this column have `NULL`; the API always
requires one for new signups via `SignupRequest.email: EmailStr`, enforced at
the request-schema layer, not the DB) and `token_version: int` (default 0,
bumped on password reset). `db/init_db.py`'s `additive_columns` adds both
columns idempotently, plus a **partial** unique index on `email` (`WHERE
email IS NOT NULL`) so existing `NULL`-email rows don't collide. Verified
live: the additive migration ran cleanly against a dev DB that already had
real (non-test) accounts — they kept `email=NULL, token_version=0` and the
app booted fine.

*Session/reset tokens*: `core/security.py`'s `create_access_token` now
embeds `token_version`; `core/deps.py`'s `get_current_user` rejects a cookie
whose `token_version` doesn't match the DB row — so a password reset
invalidates every other logged-in session, not just the reset link itself.
New pair `create_password_reset_token`/`decode_password_reset_token`: same
JWT machinery, distinct `purpose: "password_reset"` claim (can't be replayed
as a session cookie or vice versa), `PASSWORD_RESET_TOKEN_EXPIRE_MINUTES`
(default 30) expiry, and the reset token's own `token_version` snapshot means
redeeming it (which bumps `token_version`) makes the same link a 401 on a
second use — verified via `tests/test_auth.py::test_reset_password_token_is_single_use`.

*Endpoints* (`api/v1/endpoints/auth.py`): `POST /auth/forgot-password`
`{email}` — **always returns the same generic message** regardless of
whether the email has an account (no user enumeration); schedules the reset
email only if it does. `POST /auth/reset-password` `{token, new_password}` —
decodes + validates the reset token, sets the new (bcrypt) password, bumps
`token_version`. `POST /auth/signup` now also schedules a welcome email.
`POST /projects/{slug}/collaborators` (`api/v1/endpoints/projects.py`)
schedules an invite email to the invited user if they have one on file
(silently skipped for legacy no-email accounts).

*Config*: `BREVO_API_KEY`, `EMAIL_FROM_ADDRESS` (**required** — must be a
sender verified in Brevo; no SMTP-login fallback like the old implementation
had, since the API key and SMTP login are different credentials entirely),
`EMAIL_FROM_NAME`, `FRONTEND_URL` (builds the reset-password link).
Live-verified end-to-end with real Brevo credentials: signup → welcome email
delivered, forgot-password → reset email delivered, reset-link redemption →
new password works, old password/sessions rejected.

*Tests*: `tests/conftest.py` gained an autouse `_disable_email` fixture
(clears `settings.BREVO_API_KEY` via monkeypatch) — **required** because
`.env` may hold a real Brevo API key for local dev; without it the test
suite would send live email on every signup. `tests/test_auth.py` mints
reset tokens directly via `core.security.create_password_reset_token` (no
real inbox to read in an automated test).

*Frontend*: `SignupPage` gained an email field; new `ForgotPasswordPage`
(generic success message, mirrors the backend) and `ResetPasswordPage`
(reads `?token=` via `useSearchParams`); `LoginPage` gained a "Forgot
password?" link. `lib/api.js`: `signup(username, email, password)`,
`forgotPassword(email)`, `resetPassword(token, newPassword)`.

**2026-07-26 — Collaborator invite dropdown + two auth bugs found while
verifying it live.** `POST /projects/{slug}/collaborators`'s `username`
field used to be free-typed; owners now pick from a dropdown of real
accounts. New `GET /projects/{slug}/collaborators/available` (owner-only,
`api/v1/endpoints/projects.py`) returns every active user **except** the
current owner + existing collaborators (`db/crud/user.py`'s new
`list_all`, filtered in Python — no dedicated SQL exclusion query, the user
table is small). Frontend: `useAvailableCollaborators` (`useProjects.js`),
wired into `CollaboratorsPanel.jsx`'s invite form as a `<select>`; both
`useAddCollaborator`/`useRemoveCollaborator` now also invalidate the
`available-collaborators` query key so the dropdown stays in sync.

Driving this live (fast automated signup → immediate project creation)
surfaced two real, previously-latent bugs, both now fixed:

1. **Auth race in `AuthContext.jsx`**: the global 401 handler (registered
   on mount, used to detect session expiry) could fire from the *initial*
   pre-login `/auth/me` probe if that request's 401 resolved late — wiping
   out a session a fast signup/login had *just* established a moment
   earlier, bouncing the user straight back to `/login`. Fixed two ways:
   the global handler is now registered only *after* the initial check
   settles (not before), and a `sessionEstablishedRef` guards the initial
   check's own `.then`/`.catch` from overwriting a user that a real
   login/signup already set.
2. **Read-after-write bug in `auth.py`**: `signup` and `reset_password`
   relied on `get_async_db`'s post-yield `await session.commit()` to
   persist their write, but a fast follow-up request (e.g. the projects
   list loading immediately after signup) could reach the server and read
   via a *different* DB session before that commit had actually landed —
   a legitimate 401/failure, not a client-side race. Both endpoints now
   call `await db.commit()` explicitly right after the write, before
   returning, instead of trusting the dependency's cleanup timing.

Both were reproducible reliably via a fast scripted Playwright flow (signup
→ immediately load `/`) even though slower, human-paced interaction rarely
triggers either. Worth remembering when adding new endpoints that mutate a
user row and are followed by an immediate client-side redirect/refetch.

**2026-07-26 — Knowledge-graph project explorer + insight→chart `cites`
edges + graph-driven chat.** New `services/graph_service.py`:
`build_project_graph(slug)` walks the same manifests + artifacts
`llm/workflows/edit_workflow/context.py` already reads for the chat agent's
system prompt, but keeps the full hierarchy (`project → file → version →
sheet → insight`, plus a `chart-group`/`chart` branch and an `edit` node per
artifact with ≥1 applied chat edit) as nodes instead of flattening it to
text. New `GET /projects/{slug}/graph` (`api/v1/endpoints/projects.py`)
returns `{root, cites}` — **not** a bare tree; `cites` is a separate list of
cross-links collected while walking, kept apart from the tree's own
parent-child edges to avoid conflating "contains" with "references".

*`cites` edges (insight → the chart it's grounded in).* `Insight` gained an
optional `source_key` (`llm/workflows/deck_workflow/schemas/insights.py`).
The insights LLM call didn't previously see chart data at all — `parse_node`
already builds `state.chart_data` **before** `analyze_node` runs
(`graph.py`'s `parse_node` then `asyncio.gather(analyze_node, changes_node)`),
and `dataprep_service.chart_catalog()` already existed for `design_node` to
consume — so grounding an insight to a chart needed no new pipeline step,
just threading that same catalog into `insights.py`/`insights.yml`'s prompt
and letting the model fill `source_key` from real catalog keys. Only *new*
analyses get grounded — versions analyzed before this field existed (nothing
to backfill) simply have no `cites` edges.

*Frontend* (`features/projects/GraphView.jsx`): a hand-rolled SVG collapsible
tidy-tree (no new dependency — `d3-hierarchy` was considered and rejected;
the tree is already hierarchical, a physics graph-layout would fight that).
Structural spine (project/file/version) is brand teal, content leaves are
neutral ink, chat-edit nodes reuse the existing `edit` (mustard) token since
that color already means "applied edit" everywhere else in the app —
deliberately no new hue introduced. `cites` render as dashed cross-links
(only when both endpoints are currently expanded/visible); clicking one
expands every collapsed ancestor on the path to the cited chart via a
`parentMap` built once from the untouched tree (independent of collapse
state) and selects it.

*Graph-driven chat.* `ChatPanel.jsx` gained a `prefill` prop (`{text, key}`
— `key` must change even for a repeated question, since it's what
re-triggers the effect) that populates + focuses the input **without
auto-sending**. `ProjectDetailPage` mounts a second `ChatPanel` next to the
graph with `target: null` — verified safe: `agent.py`'s `_run_edit_tool`
already degrades gracefully with no target ("No file is open..."), so a
targetless chat is genuinely Q&A-only, by construction not by convention.
Each node type gets a templated "Ask the assistant about this" question
(`questionFor` in `GraphView.jsx`).

Verified live end-to-end (a throwaway collaborator + a hand-patched
`source_key` on a real insight in `financial-project`, cleaned up after):
expand → cites edge → reveal-and-jump → ask-chat prefill → real send, all
confirmed working, including that this chat is the project's one real
shared transcript (Postgres, keyed by `project_slug`) — visible from either
this new panel or the existing per-version one, not a separate conversation.

**2026-07-27 — Per-version graph tab with multi-select→edit, version-diff
badges, and who/when attribution.**

*Per-version scope.* New `graph_service.build_version_graph(slug, file_key,
version)` — reuses `_version_node`/`_insight_nodes`/etc. directly, rooted at
the version itself (no project/file wrapper: the caller is already scoped to
exactly this version). New `GET .../versions/{version}/graph`
(`api/v1/endpoints/files.py`). `DeckViewerPage` gained a fourth tab,
"Knowledge Graph," reusing the `ChatPanel` **already** on that page — so
unlike the project-wide graph's chat, this one carries a real `{file_key,
version, artifact}` target and edits actually apply.

*Multi-select → one edit instruction.* `GraphView` gained a `selectable`
prop (version scope only): eligible node types (`insight`/`sheet`/`chart`/
`chart-group`/`change` — never the structural spine or an `edit` count leaf)
get a "+ Add to edit selection" toggle in the detail panel, distinct from the
existing click-to-expand/select-for-detail interaction (deliberately *not*
overloading the canvas click with a third meaning). A running tray composes
the selection into one draft instruction (`instructionForSelection`),
handed to the same prefill-not-autosend `onAsk` contract as the single-node
"Ask about this" button.

*Version-diff visualization — reuses `changes.json`, zero new computation.*
`changes.json`'s `detail` is already keyed by sheet name (from
`diff_service`); `_changed_sheet_kinds` just slugifies those keys to match
existing `sheet:`/`chart:` node ids (a chart's `-share` pie variant falls
back to its base sheet's kind, since it's derived from the same data). A new
`"change"` node (`"Changed since v{n-1}"`) surfaces the AI narrative + the
code-authoritative stats verbatim. Frontend: the existing "second line under
the label" mechanic (previously only used for a non-`completed` version's
status) now also fires for a changed sheet/chart — neutral ink, no new hue.
Known gap, unchanged from the original design: a sheet *removed* in v(n) has
no node in v(n)'s own tree to badge (nothing in this version's own files to
attach it to); insight-level "is this the same claim as last version" isn't
attempted — insights are fresh LLM prose each version with no stable id to
match on.

*Who/when attribution — genuinely new, not surfaced-from-existing-data.*
Neither version uploads nor chat-applied edits recorded any user identity
before this. `VersionEntry` gained `uploaded_by_user_id`/
`uploaded_by_username` (additive on the JSON manifest, no migration);
`upload_file` now depends on `get_current_user` directly (previously
resolved only inside the `require_project_role` dependency chain and
discarded) and threads it into `ingest_upload`. Chat edits: the undo stack
(`edit_history_service`) is pure file copies with no metadata channel, so
`snapshot_after_edit` now writes a `meta.json` sidecar (`{user_id, username,
created_at}`) per snapshot; new `latest_edit_meta()` reads the top one.
Threaded from `chat_stream` (also now depends on `get_current_user`) through
`EditState.user_id`/`.username` → `agent.py`'s `_run_edit_tool` →
`deck_edit_service.apply_deck_edit`/`report_edit_service.apply_report_edit`
(both gained `user_id`/`username` kwargs) → the sidecar write. No DB
migration anywhere — both attributions live in the filesystem, consistent
with the app's filesystem-first design.

Verified live against a disposable throwaway project (real v2 upload was
needed to exercise `changes_node` for real — not something to do against
real project data): confirmed `uploaded_by` on the version node, `modified`
on the changed sheet *and* both its chart variants (base + `-share`), the
`change` node's narrative/stats, and `last_by`/`last_at` on the edit node
after a real chat-triggered deck edit. Project, its chat rows, and the test
user were deleted afterward.

**2026-07-27 — Direct-manipulation deck editing (click an element, restyle it,
no chat prompt).** A second, faster editing mode alongside chat: click a slide
element in a live design-mode view, adjust font-size/weight/color/background/
text-align/width/height in an inline inspector, no LLM call. Deliberately does
**not** touch `llm/prompts/deck/design.yml` or `deck_edit.yml` — generated
slide markup still guarantees only `.slide` and `.chart[data-key]` as stable
selectors, so an element is addressed by a **structural path** (`{tag,
nth_of_type}` per level from the slide root down), computed client-side and
re-resolved server-side against the same stored `deck_body.html`.

*Serving a clickable deck.* `GET .../versions/{v}/deck` gained an
`interactive` query param and — bug fix — now resolves through
`preview_service.deck_html_path` (renamed from `_deck_html_path`) instead of
the plain pipeline-original path, so it finally honors the "edited copy wins"
rule every other deck consumer already followed.
`interactive=1` reads that same file and calls
`direct_edit_service.make_interactive_html()`, which injects
`services/assets/direct_edit.js` + a small hover/selection `<style>` block
just before `</body>` **at serve time only** — `deck_assembly_service.build_deck_html`
(what Playwright screenshots into the pptx) is never touched, so the editor
UI can never leak into an export.

*The injected script* (new asset, sibling to `render.js`) does click
delegation inside the iframe, computes the structural path, and talks to the
parent purely over `postMessage` (frontend and backend are different origins
in dev, so the parent page cannot reach into the iframe's DOM directly even
though the session cookie itself flows fine). It must treat `render.js`'s
`fitSlide()` wrapper (`div.slide-fit`, unconditionally inserted around every
slide's content) and its injected chart `<canvas>` as transparent when
resolving a click and computing the path — neither exists in the stored
`deck_body.html`, so both would desync the path from what the backend can see.

*New `services/direct_edit_service.py`.* No new HTML-parsing dependency (none
existed — no lxml/BeautifulSoup/selectolax in `pyproject.toml`); the resolver
is a stdlib `html.parser.HTMLParser` walk that builds a minimal tag-only tree
with each start tag's exact source-offset span (`get_starttag_text()` +
`getpos()`), so an edit is a precise string splice — every other byte of the
~240KB assembled document, including every `.chart[data-key]` placeholder, is
untouched. A style patch is validated against a strict per-property
allowlist (`PROPERTY_VALIDATORS` — property **names** only ever come from
this fixed dict, values must fully match a grammar: hex-only colors, enum
alignments/weights, bounded px/pt/% sizes) before being merged into the
target's `style="..."` attribute, preserving any pre-existing declarations.
An unresolvable slide index or path segment raises `ElementNotFoundError`
(`core/exceptions.py`, 409) — the frontend must treat that as "please
reselect," never silently apply to the wrong node. `apply_direct_style_edit`
reuses `deck_edit_service.load_editable_body`/`load_chart_data` (unprivated
for this) and then runs the exact same render→pptx→snapshot tail
`apply_deck_edit` runs after its LLM step — no new render/export/history
logic, just a code-only (no Gemini call) source for the new body, so it's
strictly cheaper than a chat edit.

*Shares the chat-edit undo stack, not a new one.* `edit_history_service.snapshot_after_edit`
gained a `source: "chat"|"direct"` field on the `meta.json` sidecar (default
`"chat"` — both existing call sites are unchanged); a direct edit passes
`source="direct"`. `GET .../edits`, `POST .../undo`, `POST .../reset` all work
on a direct edit exactly as they already did on a chat edit, with zero
special-casing.

*Frontend* (`features/files/viewers/DeckDesignEditor.jsx` +
`DirectEditInspector.jsx`, new): `DeckViewerPage`'s deck tab gained an "Edit
design" toggle (gated `!readOnly`, same pattern as `GraphView`'s
`selectable`) that swaps the default `SlideCarousel` PNG view for a live
`?interactive=1` iframe. Live preview while dragging a slider/color picker is
pure `postMessage` into the iframe — zero network calls; only the inspector's
explicit **Apply** button calls the new `POST .../deck/style` endpoint
(`useApplyDirectStyleEdit`, `useViewer.js`, plain `useMutation` — no
onSuccess invalidation of its own; the caller invokes the page's existing
`bustPreview()` on success, the same one a chat edit's `preview_updated` SSE
frame already triggers, so both editing paths converge on one invalidation
contract). The inspector follows `ChatPanel.jsx`'s `ModelPicker` for its
anchored-popover/outside-click/Escape mechanics — the one existing
floating-popover precedent in this codebase.

Verified live end-to-end against a disposable throwaway project/user (CSV
upload → real pipeline run → `?interactive=1` confirmed byte-identical to
`?interactive=0` except for the injected payload before `</body>` →
real element path computed off the actual generated `deck_body.html` →
`POST .../deck/style` applied (`font-size`/`color` on a real `<h1>`,
confirmed other pre-existing inline style declarations preserved) → edit
count incremented, `meta.json` recorded `source: "direct"`, edited
slides/pptx regenerated → `undo` reverted cleanly to the pipeline original →
a stale slide index correctly 409'd and a disallowed property correctly
422'd. Project, its chat rows, and the test user were deleted afterward.

**2026-07-27 — Real bug found via full-pipeline regression (path miscount
across `render.js`'s wrapper).** The manual verification above hand-built a
simple 3-level fixture and never actually loaded `render.js`, so it never
exercised `fitSlide()` — which explains why this shipped without being
caught. Driving the ACTUAL generated deck live (Playwright, real browser,
`assets/direct_edit.js`'s `nthOfType()`) surfaced a real 409 on a completely
ordinary click: `fitSlide()` (`assets/render.js`) makes its `div.slide-fit`
wrapper `.slide`'s **one and only** direct child, so every real top-level
element sits one DOM level deeper in the live browser than in the stored
`deck_body.html`. `nthOfType()` skipped the wrapper as a *candidate match*
but never descended into it to keep counting its actual children — and since
the wrapper has no siblings of its own (it's the sole child), the count
loop had nothing left to walk past. Any element that wasn't literally the
*first* top-level child of its slide got the wrong `nth_of_type` for that
segment, and the resolved path 409'd server-side. `resolvePath()` (used for
the live-preview channel) already had a correct one-level "jump into the
wrapper's first child" special case — `nthOfType()` needed the same fix and
didn't have it. Fixed by applying that same jump before starting the sibling
walk. Re-verified live: the previously-failing element (a `<span>` several
levels deep, NOT the first child of its slide) now 200s and the style change
is visibly present after the remount; the previously-passing case (a title
`<h1>` that happened to be the first child, so the bug never affected it)
still works; editing after paginating to a different slide still works.

Two more real, user-reported bugs fixed same session:
- **Applied edits appeared not to "take."** The design-mode iframe's `src`
  never changed string across a `key={bust}` remount (unlike
  `SlideCarousel`/`ReportViewer`, which both already append `?t=` for exactly
  this reason) — a brand-new iframe element still issues a plain GET, which
  the browser's HTTP cache can serve stale for an unchanged URL. Fixed by
  cache-busting the interactive deck URL the same way.
- **Floating inspector clipped near a slide's edges.** It only ever
  positioned itself below-and-right of the click with no bounds checking.
  Frontend-only fix, see frontend/CLAUDE.md.

New regression test, `tests/test_direct_edit_regression.py` — the path-vs-wrapper
bug above was only ever caught by hand (a synthetic 3-level fixture used
during initial development never loaded `render.js`, so it never exercised
`fitSlide()` at all). This test assembles a real deck via
`deck_assembly_service.build_deck_html` + `direct_edit_service.make_interactive_html`
(the exact functions the real endpoint calls, not a hand-simplified stand-in),
loads it in a real headless Chromium, clicks a deliberately NOT-first-child
nested element, captures the path `direct_edit.js` actually computes, and
feeds it into the real `_resolve_element` — proving client and server agree,
not just that either side looks right in isolation. Verified this test would
have caught the incident: temporarily reverted the `nthOfType` fix, confirmed
the test fails with the same `ElementNotFoundError` the live 409 was, then
restored the fix and confirmed it passes again.
