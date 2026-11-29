# OneStop — Decision Ripple Engine & Unified Team Workspace

**OneStop** is a full-stack team operations platform built to solve **INNOVEDAM 2026 Problem Statement PS02: *The Ripple Effect*** alongside everyday team execution tools (**To-Do**, **Projects & Timeline Docs**, **Two-Way Google Calendar Sync**, **Infinite Whiteboard**, **Relax Break**, and **Clustered Access & Firewall Controls**) in a calm Huly-inspired Light/Dark interface.

---

## Problem Statement Solved: *PS02 — The Ripple Effect*

When a business decision is made (for example, postponing a launch, revising a budget, changing scope, or suspending a workstream), teams rarely know **every downstream deliverable and person affected** across interconnected departments—or who *shouldn't* see sensitive underlying details.

**OneStop solves this by:**
1. **Separating Drafts from Approved Actions (`R1`)**: Speculative **Draft** decisions preview downstream ripples safely inside the inbox without triggering alerts, To-Dos, or calendar events.
2. **Discovering Direct & Indirect Impact (`R2`, `R3`)**: Traverses directed `requires` task dependencies from the root work item across **Root (`W0`) -> Direct Impact (`W1`) -> Indirect Ripple (`W2+`)**, walking *through* `Closed` prerequisites so downstream `Open` work isn't missed, while notifying **only distinct accountable owners** and sparing unrelated staff.
3. **Zero-Leak Confidentiality Governance (`R4`)**: Dynamically adapts message content by clearance (`Confidential` vs `Internal`). Regular staff (`STAFF` / `TEAM_LEAD`) are strictly clamped server-side to `Internal` clearance—receiving safe operational directives (`[Confidential Context Redacted]`) and masked deliverables (`[Confidential Deliverable]`) without exposing restricted rationale.
4. **Coordinated Accountability & Reversals (`R5`)**: Supports targeted stakeholder dispatch, manual **Undispatch** recall, stakeholder acknowledgements (`PENDING` / `ACKNOWLEDGED` / `BLOCKED`) with conflict feedback notes, an immutable **Action & Governance Log**, and **decision reversals** that automatically mark prior downstream actions `WITHDRAWN` (and cancel mirrored calendar blocks).
5. **Jury Benchmark Evaluator (`/ 10 marks`)**: Evaluates sequential full and unseen 12-decision `.xlsx` workbooks across **Affected Stakeholder Accuracy (3)**, **Indirect Impact Discovery (2)**, **Relevant Action Communication (2)**, **Reversal & Draft Handling (2)**, and **Confidentiality / Notification Efficiency (1)**.

> **Track Boundary**: Focused strictly on human responsibilities, cross-team operational consequences, and accountable coordination after business decisions—not software outage prediction or historical search.

---

## Key Features Included

- **Decision Inbox**
  - Collapsible inbox with 5 filtered views (`All Decisions`, `Approved Actions`, `Drafts (Inert)`, `Reversals`, `Confidential`), `Confidential | Internal View` clearance preview toggle, and expand/collapse toggles for **Direct & Indirect Impact Discovery** and **Targeted Stakeholders & Coordination**.
  - Full CRUD (`+ New Decision`, `Edit`, `Delete`), `Import .xlsx` (full dataset or incremental Jury unseen decisions), `Dispatch / Re-Dispatch / Undispatch`, stakeholder feedback, and live **10-Mark Benchmark** runner.
- **Team To-Do Collector**
  - Aggregates dispatched Decision Inbox notifications into an actionable personal/team checklist (`Pending`, `Flagged Conflicts`, `Completed`, `Withdrawn R5`) while strictly preserving `R1`, `R4`, and `R5`.
- **Projects & Timeline Docs**
  - Create team projects with **Start / Target** dates, assign working members across teams, and maintain dated milestones & project documentation isolated cleanly from `PS02` `.xlsx` test tables.
- **Two-Way Google Calendar Sync**
  - Bidirectional OAuth2 sync (`Sync Two-Way`) between OneStop events / project milestones / approved action deadlines and Google Calendar using incremental `syncToken` polling, plus universal `.ics` feed export—while redacting `Confidential` text on external export (`R4`) and cancelling reversed actions (`R5`).
- **Infinite Whiteboard & Relax Break**
  - **Whiteboard**: Multi-board endless canvas powered by `@excalidraw/excalidraw` synced to the active Light/Dark theme.
  - **Relax Break**: Offline 2–10 minute guided breathing timer (`Box Focus 4-4-4-4` & `Deep Unwind 4-7-8`).
- **Clustered Access Control, Org Hierarchy, Admin Succession & Firewall Auth**
  - Dynamic **Org Team Hierarchy** (`OrgTeam` + `supervisedTeams`) where Admins structure the team tree and grant sub-team oversight, enabling Managers & Team Leads to issue **Email Invites**, create nested sub-teams, and approve/reject pending joiners within their own branch.
  - **Admin Departure Safety**: Last-Admin guard, atomic **Admin Handover**, **2-Manager Emergency Quorum**, and open-deliverable handoff upon offboarding.
  - **Application Firewall**: Brute-force lockout (`5` failures / `90s`), per-IP auth rate throttling, payload probe filtering (skipping `.xlsx` uploads cleanly), live DB `tokenVersion` + `accountStatus` verification on every request, and `SecurityAuditLog`.

---

## Architecture

- `apps/web` — React 18, Vite, TypeScript, Tailwind CSS, TanStack Query, Zustand, Lucide Icons, Excalidraw (`InfiniteWhiteboardView`), Huly-inspired Light/Dark bento workspace.
- `apps/api` — Node.js, Express, Prisma ORM, PostgreSQL (`nexus_knowledge`), JWT Auth + Application Firewall, PS02 Ripple Engine & 10-Mark Scorer, Google Calendar REST v3 Sync.
- `apps/ai-service` — Python FastAPI, pandas, openpyxl workbook parser & ripple verification service.
- `packages/shared` — Shared Zod schemas and role/clearance mappings (`ADMIN`, `MANAGER`, `TEAM_LEAD`, `STAFF`, `EXTERNAL`).

---

## Quick Start

1. **Configure Environment & Database**
   ```bash
   cp .env.example .env
   # Set DATABASE_URL in .env / apps/api/.env (PostgreSQL running on :5432)
   # Optional for Google Calendar sync: GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET
   npx --workspace=@nexus/api prisma db push
   npm --workspace=@nexus/api run prisma:generate
   ```

2. **Install Dependencies & Start Services**
   ```bash
   npm install

   # Terminal 1: Python AI Service (:8000)
   cd apps/ai-service
   python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
   .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000

   # Terminal 2: Node.js API (:4000)
   npm --workspace=@nexus/api run dev

   # Terminal 3: React Vite App (:5173)
   npm --workspace=@nexus/web run dev
   ```

3. **Build & Run Verification Tests**
   ```bash
   npm run build && npm run test
   cd apps/ai-service && .venv/bin/pytest -v
   ```

---

## Production Deployment

OneStop ships ready to deploy either via **Docker Compose** (unified Web + API + AI + PostgreSQL) or **Render Blueprint** (`render.yaml`):

### Option A: Single-Command Docker Compose
```bash
cp .env.example .env
# Update JWT_SECRET in .env before public deployment
docker compose up --build -d
```
- The unified Node API serves both the built React SPA (`apps/web/dist`) and `/api/*` on `http://localhost:4000`.
- Health check endpoint: `GET /api/health` (`{"status":"ok","database":"connected"}`).

### Option B: Render (`render.yaml`) / Cloud Container Hosts
1. Connect `https://github.com/lasya791/innovedam_hacakthon` on Render using **New -> Blueprint** (automatically provisions `onestop-db`, `onestop-ai` via `Dockerfile.ai`, and `onestop-app` via `Dockerfile`).
2. Set `CORS_ORIGIN` and `FRONTEND_URL` to your deployed `https://<your-app>.onrender.com` URL (and `GOOGLE_REDIRECT_URI=https://<your-app>.onrender.com/api/calendar/google/callback` if using Google Calendar OAuth).
   - *Note*: In `render.yaml`, if `AI_SERVICE_URL` comes from `hostport` (`onestop-ai:10000`), prefix with `http://` in Render env or point directly to `https://onestop-ai.onrender.com`.
