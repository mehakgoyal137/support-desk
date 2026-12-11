# Plan

- **Session 1 — Database & domain rules:** Designed the PostgreSQL schema (`001_initial_schema.sql`) with append-only triggers for `ticket_events` and `replies`, then implemented pure lifecycle and SLA clock logic (`server/src/domain/lifecycle.js`) alongside unit tests (`server/test/lifecycle.test.js`).
- **Session 2 — API, auth & services:** Added JWT authentication, role-based access checks (`supervisor` vs `agent`), transactional ticket mutations (`server/src/services/tickets.js`), queue filtering/CSV export, SLA alerts, and dashboard aggregates.
- **Session 3 — React frontend:** Built the Vite + React Router client with Auth context, Queue filters & bulk actions, Ticket detail timeline/replies, SLA Alerts badge/page, and Dashboard charts.
- **Session 4 — Seeding, deployment & polish:** Replayed realistic demo tickets via `db/seed.js`, added self-registration (`POST /api/auth/register`) and tabbed Login/Register UI, added validation tests, and deployed frontend + backend on Vercel with Neon PostgreSQL.

## Estimates vs. actual

- Core schema, lifecycle rules, and API routes took roughly the expected ~8 hours.
- Deployment and cross-origin configuration (switching from Render to Vercel serverless + Neon, fixing Vercel CLI `builds` vs `api/index.js` rewrites, and aligning `CORS_ORIGIN`) took ~2.5 hours extra.

## What was cut / deferred

- Email notifications and real-time WebSocket updates were left out in favor of polling on navigation and an explicit **Log customer reply** action so the core queue and SLA clock stayed reliable within the 12-hour budget.
