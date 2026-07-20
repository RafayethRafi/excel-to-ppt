# xl2pptx — Backend

FastAPI backend that turns **Excel/CSV → an AI-designed PowerPoint deck** and
**tracks changes across versions** — filesystem-first (no database, no S3).

- **A project is a folder.** Uploading a file stores it under that project,
  matched to prior uploads **by name** (so a re-upload becomes v2, v3, …).
- Each version is **analyzed by Gemini**, and a **deck** is generated (viewable
  as HTML, downloadable as `.pptx`).
- From v2 onward the deck also includes a **"what changed since v(N-1)"**
  analysis, driven by a deterministic diff engine + an AI narrative.

## How the deck is made

**Gemini designs; code renders — and code owns the numbers.**

```
upload → parse (pandas/openpyxl) → snapshot.json
   → [ analyze_sheets (Gemini)  ‖  analyze_changes (diff + Gemini narrative, v≥2) ]
   → design_deck (Gemini → themed HTML slides)
   → assemble (inline Chart.js + real data island) → deck.html
   → Playwright screenshots each slide → python-pptx embeds them → deck.pptx
```

Gemini writes the slide HTML/CSS (a fresh theme per deck) and places chart
placeholders (`<div class="chart" data-key data-type>`); it never handles raw
chart numbers. Our code injects the authoritative values via a
`window.__DECK_DATA` island that Chart.js draws from — so figures can't be
hallucinated.

## Stack

- **FastAPI** + Uvicorn/Gunicorn
- **google-genai** (Gemini) — insights, change narrative, deck design
- **openpyxl / pandas / xlrd** — parsing + diffing
- **Playwright** (Chromium) — HTML deck → per-slide PNGs
- **python-pptx** — PNGs → image-slide `.pptx`; **Chart.js v4** (vendored) draws charts

## Setup

```bash
# from backend/
uv sync
source .venv/bin/activate
playwright install chromium        # one-time: the headless browser for rendering
cp .env.example .env               # set GEMINI_API_KEY (and GEMINI_MODEL if needed)
uvicorn xl2pptx.main:app --reload  # http://localhost:8000
```

> **Model id:** `GEMINI_MODEL` defaults to `gemini-3.5-flash`. If the API 404s
> on that id, set the exact published id in `.env`.

## Storage layout (the filesystem *is* the database)

```
data/projects/{project-slug}/
├── project.json
└── files/{file-key}/                 # file-key = slug of the filename stem
    ├── file.json                     # manifest: versions[], latest, per-version status
    └── versions/v{n}/
        ├── source.xlsx               # raw upload
        ├── snapshot.json             # parsed metadata + stats
        ├── analysis.json             # Gemini insights
        ├── changes.json              # diff + AI narrative vs v(n-1)   (n≥2)
        ├── deck.html                 # self-contained AI deck (view in an iframe)
        └── deck.pptx                 # image-slide export of deck.html
```

Manifests are JSON, written atomically, and deliberately mirror the parked
`supabase/migrations/` tables — a real DB can be reintroduced later without
reshaping the data.

## API (all under `/api/v1`)

| Method | Path | |
|---|---|---|
| POST | `/projects` | create a project (folder) |
| GET | `/projects` · `/projects/{slug}` | list / get |
| POST | `/projects/{slug}/files` | upload → new version → runs the pipeline |
| GET | `/projects/{slug}/files` · `/{file_key}` | list files / file+versions+status |
| GET | `/projects/{slug}/files/{key}/versions/{n}/analysis` | insights JSON |
| GET | `…/versions/{n}/changes` | diff + narrative JSON (n≥2) |
| GET | `…/versions/{n}/deck` | deck as HTML (for the in-app iframe) |
| GET | `…/versions/{n}/deck.pptx` | download the PowerPoint |

Poll the file manifest (`GET …/files/{key}`) for each version's
`status` (`pending` → `processing` → `completed`/`failed`).

## Layout

```
src/xl2pptx/
├── main.py                    # FastAPI app + lifespan (ensures STORAGE_DIR)
├── core/                      # config, loader (YAML prompts), exceptions, logging, security
├── storage/                   # paths (slug/version), manifests (atomic JSON), repository (+locks)
├── converters/                # excel_parser, csv_parser, diff_engine, dataprep (snapshot + chart data)
├── ai/                        # gemini (google-genai wrapper), analysis, prompts/*.yml
├── render/                    # assemble (HTML+Chart.js), html_render (Playwright), pptx_export; assets/
├── workflow/                  # state, nodes, pipeline (the orchestrator)
└── api/v1/                    # endpoints (projects, files, health) + schemas
supabase/migrations/           # PARKED reference (maps 1:1 onto the manifests)
tests/
```

## Tests

```bash
uv run pytest    # storage + diff-engine units; health endpoints
```
