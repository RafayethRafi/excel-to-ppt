# xl2pptx — New Environment Setup Guide

This guide walks you through setting up the **xl2pptx** project from scratch on a new machine. The app converts Excel/CSV files into AI-designed PowerPoint decks using Google Gemini.

---

## Table of Contents

1. [System Requirements](#1-system-requirements)
2. [External Services Needed](#2-external-services-needed)
3. [Clone the Repository](#3-clone-the-repository)
4. [Database Setup (PostgreSQL)](#4-database-setup-postgresql)
5. [Backend Setup](#5-backend-setup)
6. [Frontend Setup](#6-frontend-setup)
7. [Running the App](#7-running-the-app)
8. [Verify Everything Works](#8-verify-everything-works)
9. [Troubleshooting](#9-troubleshooting)

---

## 1. System Requirements

| Tool | Minimum Version | Notes |
|------|----------------|-------|
| Python | 3.12 | Specified in `.python-version` |
| Node.js | 18+ | Required for frontend |
| PostgreSQL | 14+ | User accounts + chat state |
| `uv` | latest | Python package manager |
| `bun` or `npm` | latest | Frontend package manager |

### Install `uv` (Python package manager)

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Verify: `uv --version`

### Install Bun (optional, faster than npm)

```bash
curl -fsSL https://bun.sh/install | bash
```

Verify: `bun --version`

---

## 2. External Services Needed

Before you start, get the following:

| Service | Purpose | Required? |
|---------|---------|-----------|
| **Google Gemini API Key** | AI slide design + chat | Yes |
| **Brevo API Key** | Transactional emails (signup, password reset) | No — app works without it, just no emails |
| **PostgreSQL** | User accounts, chat messages | Yes |

### Get a Gemini API Key

1. Go to [Google AI Studio](https://aistudio.google.com/app/apikey)
2. Create a new API key
3. Keep it handy for the `.env` setup below

---

## 3. Clone the Repository

```bash
git clone <your-repo-url> excel-to-ppt
cd excel-to-ppt
```

Project layout:
```
excel-to-ppt/
├── backend/      # FastAPI Python app
├── frontend/     # React + Vite app
└── SETUP.md      # This file
```

---

## 4. Database Setup (PostgreSQL)

The app uses PostgreSQL for user accounts and chat state. Tables are **auto-created** on first startup — no migrations to run manually.

### Option A — Local PostgreSQL (recommended for development)

**macOS (Homebrew):**
```bash
brew install postgresql@16
brew services start postgresql@16
```

**Ubuntu/Debian:**
```bash
sudo apt update
sudo apt install postgresql postgresql-contrib
sudo systemctl start postgresql
sudo systemctl enable postgresql
```

**Create the database:**
```bash
# Log into PostgreSQL
psql postgres

# Inside psql prompt:
CREATE DATABASE xl2pptx;
CREATE USER xl2pptx_user WITH PASSWORD 'your_password';
GRANT ALL PRIVILEGES ON DATABASE xl2pptx TO xl2pptx_user;
\q
```

> **Tip:** If you use peer authentication (default on Linux), you can leave `POSTGRES_USER` and `POSTGRES_PASSWORD` empty in `.env` and connect as your OS user. Just run `createdb xl2pptx` instead.

### Option B — Docker PostgreSQL (quick alternative)

```bash
docker run -d \
  --name xl2pptx-postgres \
  -e POSTGRES_DB=xl2pptx \
  -e POSTGRES_USER=xl2pptx_user \
  -e POSTGRES_PASSWORD=your_password \
  -p 5432:5432 \
  postgres:16
```

---

## 5. Backend Setup

All commands run from the `backend/` directory.

### Step 1 — Copy and configure environment variables

```bash
cd backend
cp .env.example .env
```

Open `backend/.env` and fill in the required values:

```dotenv
# ── Required ────────────────────────────────────────────────
SECRET_KEY=<generate a random 32+ char string>
# Generate one with: python3 -c "import secrets; print(secrets.token_hex(32))"

GEMINI_API_KEY=your_google_gemini_api_key_here
GEMINI_MODEL=gemini-2.0-flash       # Or whichever model you have access to

POSTGRES_HOST=localhost
POSTGRES_PORT=5432
POSTGRES_USER=xl2pptx_user          # Leave empty for peer auth
POSTGRES_PASSWORD=your_password     # Leave empty for peer auth
POSTGRES_DB=xl2pptx

# ── Optional ────────────────────────────────────────────────
DEBUG=false
ENVIRONMENT=development
STORAGE_DIR=data/projects           # Where uploaded files are stored

ALLOWED_ORIGINS=["http://localhost:5173","http://localhost:5174"]
FRONTEND_URL=http://localhost:5173  # Used in password-reset email links

# Email via Brevo (leave blank to skip emails)
BREVO_API_KEY=
EMAIL_FROM_ADDRESS=

# Chat persistence (requires DB_SAVE=true + Postgres)
DB_SAVE=true

# API docs credentials
SWAGGER_USER=admin
SWAGGER_PASS=admin
```

### Step 2 — Install Python dependencies

```bash
# Still inside backend/
uv sync
```

This reads `pyproject.toml` and installs all dependencies into a local `.venv`.

### Step 3 — Install Playwright browser (one-time)

The app uses headless Chromium to render HTML slides into PNG images:

```bash
uv run playwright install chromium
```

> This downloads ~130 MB of browser binaries. Only needed once per machine.

### Step 4 — Create the storage directory

```bash
mkdir -p data/projects
```

### Step 5 — Start the backend

```bash
uv run uvicorn xl2pptx.main:app --reload --port 8000
```

On first boot, the app will:
- Connect to PostgreSQL
- Auto-create all database tables (`users`, `chat_messages`, LangGraph tables)
- Start listening on **http://localhost:8000**

You should see:
```
INFO:     Application startup complete.
INFO:     Uvicorn running on http://0.0.0.0:8000
```

**API Docs** available at:
- Swagger UI: http://localhost:8000/docs
- Scalar UI: http://localhost:8000/reference

---

## 6. Frontend Setup

Open a new terminal tab. All commands run from the `frontend/` directory.

### Step 1 — Copy and configure environment variables

```bash
cd frontend
cp .env.example .env
```

Open `frontend/.env`:

```dotenv
VITE_API_BASE_URL=http://localhost:8000/api/v1
```

Change `localhost:8000` if your backend runs on a different host/port.

### Step 2 — Install dependencies

```bash
# Using bun (faster):
bun install

# Or using npm:
npm install
```

### Step 3 — Start the frontend dev server

```bash
# Using bun:
bun run dev

# Or npm:
npm run dev
```

The frontend runs at **http://localhost:5173**

---

## 7. Running the App

Once both servers are running, open your browser to:

```
http://localhost:5173
```

**First-time use:**
1. Click **Sign Up** to create your first account
2. Create a **Project**
3. Upload an Excel (`.xlsx`, `.xls`) or CSV file
4. The AI pipeline runs automatically — slides appear in the Deck viewer
5. Use the **Chat** panel to refine slides with natural language

---

## 8. Verify Everything Works

### Backend health check

```bash
curl http://localhost:8000/health
# Expected: {"status": "ok"}

curl http://localhost:8000/health/ready
# Expected: {"status": "ready", "database": "ok"}
```

### Quick checklist

| Check | How to verify |
|-------|--------------|
| Backend running | `curl http://localhost:8000/health` returns 200 |
| Database connected | `/health/ready` shows `"database": "ok"` |
| Frontend running | http://localhost:5173 loads the login page |
| AI working | Upload a file — deck generation completes without error |
| Playwright working | Slide PNG images render in the Deck viewer |

---

## 9. Troubleshooting

### `uv: command not found`
Re-run the installer and ensure `~/.cargo/bin` or `~/.local/bin` is in your `PATH`:
```bash
source ~/.bashrc   # or ~/.zshrc
```

### Database connection error on startup
```
FATAL: could not connect to server
```
- Confirm PostgreSQL is running: `pg_isready`
- Check `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` in `backend/.env`
- Verify the database exists: `psql -l | grep xl2pptx`

### Playwright browser not found
```
BrowserType.launch: Executable doesn't exist
```
Run again:
```bash
cd backend
uv run playwright install chromium
```

### Gemini API errors (503 / quota)
- Verify `GEMINI_API_KEY` is set correctly in `backend/.env`
- Check `GEMINI_MODEL` matches a model you have access to (e.g., `gemini-2.0-flash`)
- The app has built-in retry logic for transient 503 errors

### CORS errors in the browser
Add your frontend URL to `ALLOWED_ORIGINS` in `backend/.env`:
```dotenv
ALLOWED_ORIGINS=["http://localhost:5173","http://localhost:5174","http://your-domain.com"]
```
Restart the backend after changing `.env`.

### Emails not sending
If `BREVO_API_KEY` is empty, the app logs a warning but continues — no emails are sent. This only affects signup welcome emails, password reset, and collaborator invites. Everything else works normally.

### Port already in use
```bash
# Kill whatever is on port 8000
lsof -ti:8000 | xargs kill -9

# Kill whatever is on port 5173
lsof -ti:5173 | xargs kill -9
```

---

## Quick Reference — All Commands

```bash
# ── Backend ─────────────────────────────────────────
cd backend
uv sync                                          # Install dependencies
uv run playwright install chromium              # One-time browser setup
cp .env.example .env                            # Configure (fill in keys)
mkdir -p data/projects                          # Create storage dir
uv run uvicorn xl2pptx.main:app --reload        # Start dev server → :8000

# ── Frontend ────────────────────────────────────────
cd frontend
bun install                                     # Install dependencies
cp .env.example .env                            # Configure API URL
bun run dev                                     # Start dev server → :5173

# ── Database ────────────────────────────────────────
createdb xl2pptx                                # Create DB (peer auth)
# Tables auto-created on first backend boot — nothing else needed
```

---

## Production Deployment Notes

For a production deployment, additionally consider:

- Set `DEBUG=false` and `ENVIRONMENT=production` in `backend/.env`
- Use Gunicorn as the process manager: `gunicorn xl2pptx.main:app -w 4 -k uvicorn.workers.UvicornWorker`
- Build the frontend: `bun run build` → serve `frontend/dist/` with Nginx or similar
- Set `ALLOWED_ORIGINS` to your actual domain(s) only
- Use a strong, randomly generated `SECRET_KEY`
- Store `data/projects/` on persistent storage (not ephemeral disk)
- Set up SSL/TLS termination in front of the app
