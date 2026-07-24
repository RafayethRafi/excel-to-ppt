# xl2pptx Backend — Knowledge Base (CLAUDE.md)

Standing context for anyone (human or AI) working in `excel_to_powerpoint/backend/`.

> **Maintenance rule:** when a significant change lands (endpoint, node, prompt,
> manifest field, storage layout, env var, convention), update this file the
> same session.

## What this is

Excel/CSV → **AI-designed PowerPoint deck** with **cross-version change
tracking**. **Filesystem-first: no database, no object storage.** A project is a
folder; uploads are matched to prior versions **by filename slug** (re-upload =
next version). AI is **Google Gemini** (`google-genai`), not Anthropic.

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
