# Submission

## Links

- **GitHub repository:** https://github.com/mehakgoyal137/support-desk
- **Live application:** https://support-desk-s15q.vercel.app

## Notes for the reviewer

- Both the React frontend and Express API run on Vercel (`https://support-desk-tgkb.vercel.app`), backed by a managed Neon PostgreSQL database.
- Self-registration (**Create account** on `/login`) creates an `agent` account; supervisor access is pre-seeded (`supervisor@demo.test`).
- Customers don't log in. Staff record a customer's answer with **Log customer reply** on a ticket, which
  moves a Pending ticket back to Open and resumes the clock.
- Ticket **#86 "Payments page times out at checkout"** shows goal 10 end to end: its timeline has a
  breach acknowledged in cycle 1, then a close, a reopen, and a fresh breach alert in cycle 2.
- Reopen window: 7 days after closing. Alerts appear 30 minutes before a deadline.

## Demo credentials

| Role | Email | Password |
|------|-------|----------|
| Supervisor | supervisor@demo.test | Supervisor@123 |
| Agent | asha@demo.test | Agent@123 |
| Agent | rahul@demo.test | Agent@123 |

(meera@demo.test and dev@demo.test are also agents with the same password.)

## Stack

| Layer | What you used | Why |
|-------|---------------|-----|
| Frontend | React 18 + Vite, React Router, hand-written CSS and SVG chart | Fast builds, predictable routing, zero UI-library overhead |
| Backend | Node.js + Express 5, `pg` with plain SQL, JWT auth, bcrypt | Keeps SQL queries, transactions, and role checks explicit |
| Database | PostgreSQL (Neon) | Relational integrity, append-only triggers, and free SSL hosting |
| Hosting | Vercel (frontend & serverless API), Neon (database) | Zero-config GitHub deploys for both `client/` and `server/` |

## Goal checklist

| # | Goal | Status | Notes |
|---|------|--------|-------|
| 1 | Accounts and roles | Done | Supervisor and agent roles, checked on the server for every action |
| 2 | Tickets | Done | Create, edit, archive and restore |
| 3 | Replies | Done | Internal notes, customer-visible replies and logged customer replies |
| 4 | Lifecycle | Done | Server-side status rules with explanations; clock pauses in Pending; 7-day reopen window |
| 5 | Collaborators | Done | "My tickets" lists assigned and collaborating tickets |
| 6 | Finding tickets | Done | Server-side search, filters, sort and pagination with totals |
| 7 | Bulk actions + CSV | Done | Per-ticket results; CSV exports the current filter |
| 8 | Dashboard | Done | Headline numbers, status and agent breakdowns, 8-week chart |
| 9 | Immutable history | Done | Database triggers block edits and deletes on the timeline and replies |
| 10 | SLA alerts | Done | Nav badge; acknowledgements per SLA cycle, so alerts return after a reopen |

## How much time did you actually spend?

Approximately 11 hours total (~8.5 hours on schema, API, tests, and frontend; ~2.5 hours on deployment, registration flow, and documentation).

## What would you do next, with another 12 hours?

Add integration tests against a real test PostgreSQL database for all ticket service endpoints, implement email/webhook notifications for SLA breaches, and add a supervisor user-management view.

## What are you least happy with in this codebase, and why?

The SLA alert badge currently refreshes via browser events/navigation rather than server-pushed updates, and the integration layer is verified manually rather than through automated HTTP-to-Postgres tests.
