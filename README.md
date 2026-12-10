# Support Desk

A shared support queue that replaces a group inbox. Agents pick up tickets, reply, and move them through
New → Open → Pending → Resolved → Closed. Supervisors see the whole queue, reassign work, and close
tickets. Response-time (SLA) alerts flag tickets that have breached or are about to.

- `server/` — Node.js + Express API, PostgreSQL via `pg` (plain SQL, no ORM)
- `client/` — React + Vite single-page app
- `docs/` — architecture, schema, plan, decisions, AI prompts

## Run locally

Requirements: Node 20+, and either Docker or a local PostgreSQL 14+.

```bash
# 1. Database
docker compose up -d                 # starts Postgres on localhost:5432

# 2. API
cd server
cp .env.example .env                 # then set JWT_SECRET to a long random string
npm install
npm run migrate                      # creates tables
npm run seed                         # demo users and ~85 tickets
npm run dev                          # http://localhost:4000

# 3. Frontend (new terminal)
cd client
cp .env.example .env
npm install
npm run dev                          # http://localhost:5173
```

Demo logins (also listed on the sign-in page):

| Role       | Email                  | Password        |
|------------|------------------------|-----------------|
| Supervisor | supervisor@demo.test   | Supervisor@123  |
| Agent      | asha@demo.test         | Agent@123       |
| Agent      | rahul@demo.test, meera@demo.test, dev@demo.test | Agent@123 |

`npm run db:reset` (in `server/`) drops everything and re-seeds. It refuses to run with `NODE_ENV=production`.

## Tests

```bash
cd server && npm test     # unit tests for the lifecycle and SLA clock rules
```

## Project layout

```
server/
  db/migrations/001_initial_schema.sql   tables, constraints, append-only triggers
  db/seed.js                             replays realistic history through the real services
  src/domain/lifecycle.js                status transitions + SLA clock (pure functions)
  src/services/access.js                 who can see / act on a ticket
  src/services/tickets.js                every write to a ticket, each with its timeline event
  src/services/ticketQuery.js            search / filter / sort SQL builder (queue + CSV)
  src/routes/*.js                        HTTP layer
client/src/
  pages/Dashboard.jsx  Queue.jsx  TicketDetail.jsx  TicketForm.jsx  Alerts.jsx  Login.jsx
```
