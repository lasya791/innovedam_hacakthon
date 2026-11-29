# OneStop — Decision Ripple Engine & Unified Team Workspace

**OneStop** is a full-stack team operations platform built to solve **INNOVEDAM 2026 Problem Statement PS02: *The Ripple Effect*** alongside everyday team execution tools (**To-Do**, **Projects & Timeline Docs**, **Two-Way Google Calendar Sync**, **Infinite Whiteboard**, **Relax Break**, and **Multi-Organization Access & Firewall Controls**) in a calm Huly-inspired Light/Dark interface.

---

## Problem Statement Solved: *PS02 — The Ripple Effect*

When a business decision is made (for example, postponing a launch, revising a budget, changing scope, or suspending a workstream), teams rarely know **every downstream deliverable and person affected** across interconnected departments—or who *shouldn't* see sensitive underlying details.

**OneStop solves this by:**
1. **Separating Drafts from Approved Actions (`R1`)**: Speculative **Draft** decisions preview downstream ripples safely inside the inbox without triggering alerts, To-Dos, or calendar events.
2. **Discovering Direct & Indirect Impact (`R2`, `R3`)**: Traverses directed `requires` task dependencies from the root work item across **Root (`W0`) → Direct Impact (`W1`) → Indirect Ripple (`W2+`)**, walking *through* `Closed` prerequisites so downstream `Open` work isn't missed, while notifying **only distinct accountable owners** and sparing unrelated staff.
3. **Zero-Leak Confidentiality Governance (`R4`)**: Dynamically adapts message content by clearance (`Confidential` vs `Internal`). Regular staff (`STAFF` / `TEAM_LEAD`) are strictly clamped server-side to `Internal` clearance—receiving safe operational directives (`[Confidential Context Redacted]`) and masked deliverables (`[Confidential Deliverable]`) without exposing restricted rationale.
4. **Coordinated Accountability & Reversals (`R5`)**: Supports targeted stakeholder dispatch, manual **Undispatch** recall, stakeholder acknowledgements (`PENDING` / `ACKNOWLEDGED` / `BLOCKED`) with conflict feedback notes, an immutable **Action & Governance Log**, and **decision reversals** that automatically mark prior downstream actions `WITHDRAWN` (and cancel mirrored calendar blocks).
5. **Jury Benchmark Evaluator (`/ 10 marks`)**: Evaluates sequential full and unseen 12-decision `.xlsx` workbooks across **Affected Stakeholder Accuracy (3)**, **Indirect Impact Discovery (2)**, **Relevant Action Communication (2)**, **Reversal & Draft Handling (2)**, and **Confidentiality / Notification Efficiency (1)**.

> **Track Boundary**: Focused strictly on human responsibilities, cross-team operational consequences, and accountable coordination after business decisions—not software outage prediction or historical search.

---

## Authentication, Multi-Organization Onboarding & Credential Recovery

OneStop supports independent multi-organization workspaces with strict tenant isolation and zero-friction login:

1. **Sign Up (`/auth?mode=signup`)**
   - **Option 1 — Create your organization:** Collects **Organization Name**, **Full Name**, **Email**, and **Password**, and shows the default team clusters automatically included inside the organization (`Product`, `Engineering`, `Design`, `Marketing`, `Sales`, `Finance`, `Legal`, `Security`, `Support`, `Operations`). Duplicate organization names and duplicate emails are rejected cleanly, and the creator is immediately activated as organization **`ADMIN`** overseeing all teams.
   - **Option 2 — Join an organization:** Collects **Invite Code (optional — pre-approved)**, **Organization Name**, **Full Name**, **Team Cluster**, **Role**, **Email**, and **Password**. Multiple distinct teammates with unique emails/passwords can join the same organization & team freely.
     - With a valid **Invite Code**: activates immediately with the invited organization, team cluster, and role.
     - Without an Invite Code: queues as `PENDING` inside that specific organization's **Access Control, Team Hierarchy & Firewall → Cluster Approvals** queue until approved by the organization's Admin.

2. **Sign In & Google OAuth (`/auth?mode=login`)**
   - Sign in directly using **Email & Password** or **Continue with Google** (supports both existing user login and first-time Create/Join Organization completion when `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET` are configured).
   - **Application Firewall**: Enforces per-IP auth rate limits (`300/min`), resets brute-force failure counts cleanly after cooldown (`10` failures / `30s`), filters unsafe payloads while allowing complex passwords, validates `tokenVersion` + `accountStatus` on every request, and logs telemetry in `SecurityAuditLog`.

3. **Credential Recovery (`Forgot Password`)**
   - **6-Digit Email Verification Code:** Click **Forgot password?** on Sign In to request a 15-minute 6-digit code sent via **Resend (`RESEND_API_KEY`)** or **SMTP (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`)** (auto-shown as a dev preview code locally when `NODE_ENV !== 'production'`).
   - **Backup Recovery Code:** Each signup issues a 12-character Backup Recovery Code (also rotatable anytime from the user avatar modal inside `/app`), usable offline on the **Backup Code** recovery tab.
   - **Org Admin Reset Link:** Admins can generate a one-time 15-minute password reset link for any teammate inside **Access Control, Team Hierarchy & Firewall → Cluster Roster**.

---

## Key Workspace Features

- **Decision Inbox**: Collapsible inbox (`All Decisions`, `Approved Actions`, `Drafts (Inert)`, `Reversals`, `Confidential`), `Confidential | Internal View` clearance preview toggle, Full CRUD (`+ New Decision`, `Edit`, `Delete`), resilient `.xlsx` importer (`apps/ai-service` FastAPI + pure Node SheetJS fallback), `Dispatch / Re-Dispatch / Undispatch`, stakeholder feedback, and live **10-Mark Benchmark** runner.
- **Team To-Do**: Aggregates dispatched Decision Inbox actions into an actionable checklist (`Pending`, `Flagged Conflicts`, `Completed`, `Withdrawn R5`) honoring `R1`, `R4`, and `R5`.
- **Projects & Timeline Docs**: Team projects with dates, assigned members, milestones, and documentation cleanly separated from `PS02` `.xlsx` evaluation tables.
- **Two-Way Google Calendar Sync**: Bidirectional OAuth2 sync (`Sync Two-Way`) plus `.ics` export, redacting `Confidential` descriptions (`R4`) and cancelling reversed blocks (`R5`).
- **Infinite Whiteboard & Relax Break**: Multi-board `@excalidraw/excalidraw` canvas synced to theme + guided 2–10 min breathing timer.

---

## Architecture

- `apps/web` — React 18, Vite, TypeScript, Tailwind CSS, TanStack Query, Zustand, Lucide Icons, Excalidraw.
- `apps/api` — Node.js, Express, Prisma ORM, PostgreSQL, JWT Auth + Firewall, Nodemailer/Resend OTP Recovery, PS02 Ripple Engine & Scorer, SheetJS fallback parser (`xlsx`), Google OAuth & Calendar v3 Sync.
- `apps/ai-service` — Python FastAPI, pandas, openpyxl workbook parser & ripple verification service.
- `packages/shared` — Shared Zod schemas and role/clearance mappings (`ADMIN`, `MANAGER`, `TEAM_LEAD`, `STAFF`, `EXTERNAL`).

---

## Quick Start

1. **Configure Environment & Database**
   ```bash
   cp .env.example .env
   # Set DATABASE_URL in .env / apps/api/.env (PostgreSQL running on :5432)
   # Optional: GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET, RESEND_API_KEY or SMTP_*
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

3. **Build, Test & Reset Credentials**
   ```bash
   npm run build && npm run test
   cd apps/ai-service && .venv/bin/pytest -v

   # Reset stored user credentials/orgs/invites/tokens cleanly without touching PS02 dataset tables:
   npm --workspace=@nexus/api run reset:users
   ```

---

## Production Deployment

### Option A: Vercel Multi-Service Project (`vercel.json`)
`vercel.json` deploys three services under one project domain:
- `web` (`apps/web`, Vite SPA, public on `/(.*)`)
- `api` (`apps/api`, Express serverless entrypoint `src/index.ts`, public on `/api/(.*)`, runs `prisma generate` and `vercel:db-push` when `DATABASE_URL` is configured)
- `ai-service` (`apps/ai-service`, FastAPI internal service bound to `api` via `AI_SERVICE_URL`)

Required Vercel environment variables: `DATABASE_URL`, `JWT_SECRET`, plus optional `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `RESEND_API_KEY` or `SMTP_*`.

### Option B: Docker Compose / Render (`render.yaml`)
```bash
cp .env.example .env
docker compose up --build -d
```
- Or deploy `render.yaml` Blueprint (`onestop-db`, `onestop-ai` via `Dockerfile.ai`, and `onestop-app` via `Dockerfile`).
- Health check endpoint: `GET /api/health` (`{"status":"ok","database":"connected"}`).
- Google OAuth authorized redirect URIs to register in Google Cloud Console:
  - `https://<your-domain>/api/auth/google/callback` (Sign In / Sign Up)
  - `https://<your-domain>/api/calendar/google/callback` (Calendar Two-Way Sync)
