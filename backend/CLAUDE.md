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
  Chart.js + `render.js` + the data island.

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
