# Submission

## Links

- **GitHub repository:** <public repo URL>
- **Live application:** <Vercel URL>

## Notes for the reviewer

- The API runs on Render's free tier, which sleeps after ~15 minutes idle. The first request after that
  can take up to a minute; if sign-in says it cannot reach the server, wait and try again.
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
| Frontend | React 18 + Vite, React Router, hand-written CSS and SVG chart | <your reason> |
| Backend | Node.js + Express 5, `pg` with plain SQL, JWT auth, bcrypt | <your reason> |
| Database | PostgreSQL (Supabase) | <your reason> |
| Hosting | Vercel (frontend), Render (API), Supabase (database) | <your reason> |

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

<your answer>

## What would you do next, with another 12 hours?

<your answer>

## What are you least happy with in this codebase, and why?

<your answer>
