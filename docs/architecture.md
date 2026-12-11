# Architecture

> Draft that describes the code as built. Rewrite it in your own words before submitting.

## What are the moving pieces, and how do they talk to each other?

Three pieces:

1. **Browser app** (React + Vite). A single-page app. It holds no business rules of its own; it renders
   what the API returns, including a `permissions` object per ticket that says which buttons to show.
2. **API server** (Node.js + Express 5). Stateless JSON over HTTPS. It authenticates every request with a
   JWT bearer token, then reloads the user from the database so a role change applies immediately.
   Inside, it is split into layers:
   - `routes/` — HTTP only: parse input, call a service, shape the response.
   - `services/access.js` — who may see / act on a ticket (and the SQL version of that rule).
   - `services/tickets.js` — every write to a ticket. Each one checks permissions, checks the business
     rule, updates the row and appends a timeline event in the same transaction.
   - `services/ticketQuery.js` — turns queue filters into parameterised SQL; shared by the list and CSV export.
   - `domain/lifecycle.js` — the status machine and SLA clock as pure functions (unit-tested).
3. **PostgreSQL**. The source of truth. Besides storing data it enforces the invariants that must hold
   whatever code writes the row: enums, foreign keys, "pending ⇔ pending_since set", and the
   append-only triggers on `ticket_events` and `replies`.

The browser talks only to the API (`fetch` with `Authorization: Bearer <token>`). Only the API talks to
the database (a `pg` connection pool, max 5 connections, session pinned to UTC).

## Where does each piece run?

| Piece      | Local                     | Deployed                                   |
|------------|---------------------------|--------------------------------------------|
| Frontend   | Vite dev server :5173     | Vercel (static build of `client/`)         |
| API        | Node :4000                | Vercel serverless (`server/api/index.js`)  |
| Database   | Docker Postgres 16 :5432  | Neon managed PostgreSQL (SSL)              |

Database migrations and initial demo seeding are run once against Neon via `npm run migrate` and `npm run seed`.

## Request path: an agent moves a ticket to Pending

1. Agent clicks **Waiting on customer (Pending)** on the ticket page.
2. The browser sends `POST /api/tickets/42/status` with `{"status":"pending"}` and the bearer token.
3. `requireAuth` verifies the JWT and loads the user row (id, role).
4. The route opens a transaction and loads ticket 42 with `SELECT … FOR UPDATE`, so two people
   changing it at once are serialised, plus its collaborator ids.
5. `assertCanView` → `changeStatus`:
   - `assertCanAct`: the agent must be the assignee or a collaborator (else 403 with a message).
   - `assertNotArchived`.
   - `checkTransition(open → pending)`: allowed. An illegal move returns 409 with a sentence explaining
     what moves are possible from the current status.
   - `slaChangesFor`: sets `pending_since = now` (the clock is now paused).
6. `UPDATE tickets …` and `INSERT INTO ticket_events (type='status_changed', old='open', new='pending')`.
7. `COMMIT`. The API returns the updated ticket; the browser reloads the detail view and fires an
   `alerts:changed` event so the nav badge recounts.

When a customer reply is later logged, `addReply` moves the ticket back to Open and pushes `sla_due_at`
forward by `now - pending_since`, so the paused time never counts against the agent.

## What did you decide not to build, and why?

- **Inbound email / a customer portal.** The brief is about the internal queue. Customer replies are
  logged by staff ("Log customer reply"), which is enough to drive Pending → Open.
- **Real-time updates (websockets).** The alert badge polls every 60 seconds. Deadlines pass with time,
  not with clicks, so polling is needed anyway, and it is far simpler to host on a free tier.
- **Business-hours SLA calendars.** The clock runs on wall-clock time. Business hours would need a
  per-team calendar and much harder arithmetic; it is not in the brief.
- **User management UI.** Users come from the seed script. Sign-up would add password reset, invites
  and role assignment, none of which the brief asks for.
- **Background jobs.** "Breaching" is computed at query time from `sla_due_at < now()`, so nothing has
  to wake up and flip a flag.
- **Stretch goals.** None attempted; the ten core goals came first.
