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

<What you changed or disagreed with.>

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

<Add anything you found and fixed yourself while reading and testing it.>
