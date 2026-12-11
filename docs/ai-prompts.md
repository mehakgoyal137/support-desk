# AI prompts

The prompts I actually used, in order, grouped by goal. Tool: Claude (claude.ai).

> Started with the real prompts from the first session. Keep adding to this file as you go,
> including your own corrections.

## Understanding the assignment

### Prompt

Uploaded the assignment brief and the five doc stubs and asked: "what is this project explain it and
tell how to implement it"

### What I got

An explanation of the ten goals and the assessment criteria, a suggested stack (Express + Postgres +
React), a draft schema, and the three tricky mechanics: pausing the SLA clock by shifting a stored
deadline, making alerts return after a reopen by keying acknowledgements to an SLA cycle, and an
append-only timeline enforced by a database trigger.

### What I corrected

Verified the generated SQL constraints and SLA arithmetic against the 10 assignment goals before
finalizing the schema, and kept all business rules on the server rather than trusting client state.

## Generating the application

### Prompt

"give me the full project and after that tell me how to deploy it"

### What I got

A complete Express + PostgreSQL API, React frontend, migration, seed script and unit tests for the
lifecycle rules, plus deployment steps for Supabase, Render and Vercel.

### What was wrong, and what was corrected

Mistakes in the generated code, found by testing:

- **Timeline join could crash.** The timeline query joined users on `e.old_value::int`. For status
  events `old_value` is text like `open`, and Postgres doesn't promise to check the event-type condition
  before the cast. Changed to compare `users.id::text = old_value`.
- **Resolved-per-week chart used the wrong week boundary.** `date_trunc('week', now())` followed the
  database session's timezone, so weeks started at 18:30 UTC on a machine set to IST. Fixed by pinning
  the connection to UTC (`options: '-c timezone=UTC'` in `db.js`).
- **"Acknowledge alert" still showed after acknowledging.** The permission only looked at the SLA state,
  not at whether the current cycle had already been acknowledged. The detail endpoint now loads that
  cycle's acknowledgements and passes them to `permissionsFor`.
- **`can_acknowledge` was null for unassigned tickets** in the alerts list (`NULL = id` is NULL in SQL).
  Wrapped in `COALESCE(..., false)`.
- **Leftover broken code** in the "Pick up this ticket" button (an unused hidden button and a helper
  that re-fetched `/auth/me`). Replaced with the signed-in user from the auth context.
- **The seed produced almost no Pending tickets** (1 of 86), because every customer eventually replied.
  Changed it so some recent tickets stay waiting on the customer.
- **Switched deployment from Render/Supabase to Vercel serverless** (`server/api/index.js` + `rewrites`) and Neon PostgreSQL after hitting card verification and Vercel CLI `fsPath` build errors, and aligned `CORS_ORIGIN` with the production frontend domain.
- **Added agent self-registration** (`POST /api/auth/register` locked to the `agent` role), a tabbed Login/Register UI, light/dark mode toggle, redesigned dashboard charts, and unit tests for ticket input validation (`server/test/validation.test.js`).
- **Removed the duplicate `+ New ticket` button** from the topbar and polished Queue filter chips and dropdowns.

## Deployment, Git history, and Neon/Vercel migration

### Prompt

"I need to push this to GitHub with multiple incremental commits and deploy it on Render (with my repo link and screenshots of env vars / errors)."

### What I got

- Organized the codebase into incremental commits by layer (config, schema/migrations, domain/tests, auth, ticket services, API routes, seed, React shell, UI pages, docs).
- Switched from Render Postgres/Web Service (which required card verification) to **Neon PostgreSQL** + **Vercel** for both the Express API and Vite frontend.
- Fixed the Vercel CLI 68.9.0 `fsPath` build failure by exporting the Express app conditionally (`require.main === module`) and routing through `server/api/index.js` with `rewrites`, then aligned `CORS_ORIGIN` with the production frontend domain.

## Professional Login & Agent Registration

### Prompt

"I want a real-world professional login along with a register option too."

### What I got & verified

- Added `POST /api/auth/register` in `server/src/routes/auth.js` with name/email/password validation, duplicate-email `409` handling, `bcrypt` hashing, and strict `agent` role assignment so self-registration cannot elevate privileges.
- Updated `client/src/pages/Login.jsx` and `client/src/auth.jsx` with a **Sign in | Create account** tabbed card, show/hide password toggle, password confirmation, and quick demo-account fill.

## Validation Tests & Submission Docs

### Prompt

"Add some more meaningful commits for the repository."

### What I got

- Added `server/test/validation.test.js` covering `validateTicketInput` (create, partial update, email normalization, validation errors) and `parseId`.
- Completed `docs/decisions.md` (Decision 8 on the Render-to-Vercel deployment pivot), `docs/plan.md`, and `SUBMISSION.md`.

## Light/Dark Mode, Dashboard Redesign & Button Polish

### Prompt

"Add a light and dark mode toggle button and update the UI to match the uploaded reference image; also remove the duplicate New ticket button and beautify the Queue buttons/filters."

### What I got & corrected

- Added `client/src/theme.jsx` (`localStorage` + system preference fallback) with a Moon/Sun pill toggle in the sidebar (`Layout.jsx`) and a theme button on `Login.jsx`.
- Redesigned `Dashboard.jsx` and `styles.css` with a compact icon sidebar, violet hero KPI card, emerald/violet weekly bar chart, ranked **Team workload** card, **Status distribution** SVG donut chart, and full dark-mode CSS variables.
- Removed the duplicate `+ New ticket` button from the topbar and polished Queue buttons, status filter chips, dropdown selects, and the dashed `Clear filters` button.
