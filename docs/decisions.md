# Decisions

> These are the real design choices in the code. Rewrite each in your own words, and add any you make
> yourself. The reversed decision must be one YOU actually reversed; there is a placeholder for it.

## Decision 1 — Relational database

- **Chose:** PostgreSQL with plain SQL through `pg`.
- **Rejected:** MongoDB; an ORM such as Prisma.
- **Why:** The data is relational: a many-to-many collaborators table, foreign keys from replies and
  events to tickets, and dashboard aggregates by status, agent and week. Postgres also lets the database
  itself refuse edits to history (triggers) and enforce value sets (CHECK). Plain SQL keeps every query
  visible and explainable; an ORM would hide the filter builder and the aggregates I most need to
  reason about.

## Decision 2 — Store the SLA deadline, shift it on pause

- **Chose:** a `sla_due_at` column. Entering Pending records `pending_since`; leaving Pending adds the
  paused duration to `sla_due_at`.
- **Rejected:** computing elapsed time on every read by replaying Pending intervals from the timeline.
- **Why:** "Breaching" becomes `status IN ('new','open') AND sla_due_at < now()`, which is indexable and
  identical in the queue filter, the dashboard and the alerts query. Replaying intervals would put the
  same subtle arithmetic in three SQL queries. The cost is a derived column that every status and
  priority change must keep correct, which is why all changes go through one service function.

## Decision 3 — History is enforced by the database, not just by missing endpoints

- **Chose:** append-only `ticket_events` and `replies`, with triggers that raise on UPDATE, DELETE and
  TRUNCATE; every service write appends an event in the same transaction.
- **Rejected:** relying only on not exposing edit/delete endpoints; or an `is_deleted` flag.
- **Why:** The brief says not even supervisors may rewrite history. "There's no button for it" is not
  enforcement; a future endpoint or script could still do it. The trigger makes it impossible for
  anything connecting as the app user.

## Decision 4 — Alert acknowledgements are keyed by SLA cycle

- **Chose:** `sla_cycle` on tickets (incremented on every reopen) and `alert_acks` keyed by
  (ticket, cycle, kind). An alert shows when there is no ack for the current cycle and kind.
- **Rejected:** a boolean `alert_dismissed` on the ticket that is cleared on reopen.
- **Why:** With a boolean, "clear it on reopen" is a side effect someone has to remember in every reopen
  path. With cycles, an old acknowledgement simply stops matching. It also keeps a record of who
  acknowledged what. Keying by kind as well means acknowledging "at risk" doesn't silence the later
  "breached" alert in the same cycle.

## Decision 5 — How a customer reply happens

- **Chose:** staff log customer replies ("Log customer reply"), stored with `source = 'customer'`;
  logging one on a Pending ticket moves it to Open automatically.
- **Rejected:** a customer login or inbound email parsing.
- **Why:** Requesters are not users in this system and the brief is about the internal queue. This is
  the smallest thing that makes "a customer reply returns the ticket to Open" real.

## Decision 6 — What agents can see

- **Chose:** agents see tickets they are assigned to or collaborate on, plus unassigned tickets so they
  can pick them up. They can only act on the first two. Supervisors see everything.
- **Rejected:** agents see the whole queue read-only; agents see only their own tickets.
- **Why:** The brief lists "see the entire queue" as a supervisor ability, so agents should not. But
  agents also "pick up tickets", which is impossible if they can't see unassigned ones. The same rule is
  a JS function (`canView`) and an SQL fragment (`visibilitySql`) used by every query.

## Decision 7 — Bulk actions run one transaction per ticket

- **Chose:** loop over the selection; each ticket runs through the same `changeStatus` / `reassign` as
  the single-ticket buttons, inside its own transaction; collect `{id, ok, reason}`.
- **Rejected:** one transaction for the batch; a single `UPDATE … WHERE id = ANY(...)`.
- **Why:** The brief requires per-ticket results, not all-or-nothing. A single UPDATE would skip the
  transition rules and timeline events. Up to 200 small transactions is fine at this scale.

## Decision 8 — Deployment platform & Vercel serverless entrypoint

- **Chose:** Hosting both the React frontend and Express API on Vercel, backed by Neon PostgreSQL.
- **Rejected:** Render Web Service + Render PostgreSQL; legacy `builds` array in `vercel.json`.
- **Why:** Neon provides free managed PostgreSQL over SSL without card verification, and Vercel runs both static Vite builds and serverless Express functions from the same GitHub repository.
- **Later reversed:** Initially configured the API for a long-running Render process (`render.yaml`) and first added a legacy `builds` config in `vercel.json` (`e7d1b31`). Vercel CLI 68.9.0 failed with an `fsPath` error on that legacy config, so I reversed it in commit `6842ee7` to export the Express app conditionally (`require.main === module`) and route through `server/api/index.js` with `rewrites`.
