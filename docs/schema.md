# Schema

> Draft that describes `server/db/migrations/001_initial_schema.sql`. Rewrite in your own words.

## Tables

**users**
| column | type | notes |
|---|---|---|
| id | serial PK | |
| name | text | |
| email | text, unique | CHECK stored lowercase |
| password_hash | text | bcrypt |
| role | text | CHECK in (supervisor, agent) |
| created_at | timestamptz | |

**sla_policies**
| column | type | notes |
|---|---|---|
| priority | text PK | CHECK in (low, normal, high, urgent) |
| target_minutes | int | CHECK > 0. Seeded: urgent 60, high 240, normal 480, low 1440 |

**tickets**
| column | type | notes |
|---|---|---|
| id | serial PK | |
| subject | text | CHECK 1–200 chars after trim |
| description | text | |
| requester_name, requester_email | text | the customer; not a user account |
| priority | text | FK → sla_policies |
| category | text | CHECK in (bug, billing, how_to, account, other) |
| status | text | CHECK in (new, open, pending, resolved, closed) |
| assignee_id | int, nullable | FK → users. NULL = unassigned |
| created_by | int | FK → users |
| created_at, updated_at | timestamptz | |
| archived_at | timestamptz, nullable | set = hidden from default views |
| sla_due_at | timestamptz | deadline for the current SLA cycle |
| pending_since | timestamptz, nullable | CHECK set if and only if status = pending |
| sla_cycle | int | +1 on every reopen from Resolved/Closed |
| resolved_at, closed_at | timestamptz, nullable | CHECK closed ⇒ closed_at set |

**ticket_collaborators** — `ticket_id` FK, `user_id` FK, `added_at`; PK (ticket_id, user_id).

**replies** — `id`, `ticket_id` FK, `author_id` FK (staff member who wrote or logged it),
`source` (agent | customer), `is_internal` bool, `body` (non-empty), `created_at`.
CHECK: a customer reply cannot be internal.

**ticket_events** (the timeline) — `id` bigserial, `ticket_id` FK, `actor_id` FK, `type`
(created, edited, status_changed, reassigned, reply_added, collaborator_added, collaborator_removed,
archived, restored, alert_acknowledged), `old_value` text, `new_value` text, `reply_id` FK nullable,
`meta` jsonb, `created_at`.

**alert_acks** — `ticket_id` FK, `sla_cycle` int, `kind` (at_risk | breached), `user_id` FK, `acked_at`;
PK (ticket_id, sla_cycle, kind).

**schema_migrations** — filenames already applied by `db/migrate.js`.

## Relationships

One-to-many:
- users → tickets (as assignee), users → tickets (as creator)
- tickets → replies, tickets → ticket_events, tickets → alert_acks
- sla_policies → tickets
- replies → ticket_events (a `reply_added` event points to its reply)

Many-to-many:
- tickets ↔ users as collaborators, through `ticket_collaborators`.

## Database vs application constraints

**In the database:** value sets (status, role, priority, category), foreign keys, uniqueness of email
and of collaborator pairs, "pending ⇔ pending_since", "closed ⇒ closed_at", "customer replies are
public", and that `ticket_events` and `replies` are append-only (triggers reject UPDATE, DELETE and
TRUNCATE). Tickets cannot be deleted at all while they have history, because of the foreign keys.

**In the application:** anything that depends on *who is asking* (roles, assignee/collaborator checks)
or on *time* (the reopen window, at-risk window), plus which status moves are legal.

**Why the line is there:** the database rules are ones that must never be broken by any code path,
including a future bug or a one-off script. They are cheap to express as constraints and impossible to
forget. The application rules need context the database does not have (the current user) or need a
human-readable reason for refusing ("the reopen window ended on …"), which a constraint violation can't
give. The transition rules could have been a trigger, but keeping them in one pure JS function makes
them unit-testable and lets the UI ask "which moves are allowed?" with the same code.

## Deliberate denormalisation

- **`tickets.sla_due_at`.** It could be derived from `created_at`, the priority target and the sum of
  Pending intervals in the timeline. Storing it makes "is this breaching?" a plain indexed comparison,
  used by the queue, the dashboard and alerts. It is updated in the same transaction as every status
  or priority change.
- **`tickets.status`, `resolved_at`, `closed_at`** duplicate what the timeline already records. The
  timeline is the history; these columns are the current state, so lists never need to replay events.
- **`tickets.updated_at`** is maintained by the app for "sort by last update" rather than computed from
  the latest event.

## What breaks first at 100x the data

Taking a realistic small company at ~10,000 tickets, 100x is ~1 million tickets and tens of millions of
timeline events:

1. **Deep pagination.** `LIMIT/OFFSET` scans and discards every skipped row; page 2,000 gets slow.
   Fix: keyset pagination on (sort column, id).
2. **The total count.** `COUNT(*)` with the same filters runs on every list request. With broad filters
   this becomes the slowest part of the page. Fix: cap the count or show an estimate.
3. **The dashboard.** All numbers are computed live on each load. Fix: cache for a minute, or keep
   per-status counters.
4. **Text search.** `ILIKE '%…%'` is backed by trigram indexes, which hold up for a while but get large;
   ranking relevance would need Postgres full-text search or a search service.
5. **Agent visibility filter.** The `EXISTS` on collaborators per row is fine with the index on
   `ticket_collaborators(user_id)`, but the `OR` across three conditions can stop the planner from using
   indexes well; it might need rewriting as a `UNION`.
