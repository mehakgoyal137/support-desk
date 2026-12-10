-- Initial schema for the support ticket queue.
-- Rule of thumb used here: anything that must NEVER be violated, whatever code path writes the row,
-- lives in the database (types, enums, foreign keys, append-only history). Rules that depend on who
-- is asking (roles, assignee checks) or on time (reopen window) live in the application.

CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('supervisor', 'agent')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Target response time per priority. A table rather than a constant so it can change without a deploy.
CREATE TABLE sla_policies (
  priority       TEXT PRIMARY KEY CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  target_minutes INT  NOT NULL CHECK (target_minutes > 0)
);

INSERT INTO sla_policies (priority, target_minutes) VALUES
  ('urgent', 60),
  ('high',   240),
  ('normal', 480),
  ('low',    1440);

CREATE TABLE tickets (
  id              SERIAL PRIMARY KEY,
  subject         TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 200),
  description     TEXT NOT NULL DEFAULT '',
  requester_name  TEXT NOT NULL,
  requester_email TEXT NOT NULL,
  priority        TEXT NOT NULL REFERENCES sla_policies (priority),
  category        TEXT NOT NULL CHECK (category IN ('bug', 'billing', 'how_to', 'account', 'other')),
  status          TEXT NOT NULL DEFAULT 'new'
                  CHECK (status IN ('new', 'open', 'pending', 'resolved', 'closed')),
  assignee_id     INT REFERENCES users (id),          -- NULL = unassigned, waiting to be picked up
  created_by      INT NOT NULL REFERENCES users (id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  archived_at     TIMESTAMPTZ,                        -- NULL = live; set = hidden from default views

  -- SLA clock. Instead of storing "elapsed time" we store the deadline and push it back
  -- by however long the ticket sat in Pending. "Is it breaching?" is then a plain comparison.
  sla_due_at      TIMESTAMPTZ NOT NULL,
  pending_since   TIMESTAMPTZ,                        -- set only while status = 'pending'
  sla_cycle       INT NOT NULL DEFAULT 1,             -- +1 every time a Resolved/Closed ticket is reopened
  resolved_at     TIMESTAMPTZ,
  closed_at       TIMESTAMPTZ,

  CONSTRAINT pending_since_matches_status CHECK ((status = 'pending') = (pending_since IS NOT NULL)),
  CONSTRAINT closed_has_closed_at        CHECK (status <> 'closed' OR closed_at IS NOT NULL)
);

CREATE INDEX tickets_assignee_idx   ON tickets (assignee_id);
CREATE INDEX tickets_created_idx    ON tickets (created_at);
CREATE INDEX tickets_updated_idx    ON tickets (updated_at);
-- Alerts and the "breaching" headline both scan live tickets by status and deadline.
CREATE INDEX tickets_sla_live_idx   ON tickets (status, sla_due_at) WHERE archived_at IS NULL;

-- Many-to-many: a ticket has many collaborators, an agent collaborates on many tickets.
CREATE TABLE ticket_collaborators (
  ticket_id  INT NOT NULL REFERENCES tickets (id),
  user_id    INT NOT NULL REFERENCES users (id),
  added_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (ticket_id, user_id)
);
CREATE INDEX ticket_collaborators_user_idx ON ticket_collaborators (user_id);

CREATE TABLE replies (
  id          SERIAL PRIMARY KEY,
  ticket_id   INT NOT NULL REFERENCES tickets (id),
  author_id   INT NOT NULL REFERENCES users (id),   -- the staff member who wrote or logged it
  source      TEXT NOT NULL CHECK (source IN ('agent', 'customer')),
  is_internal BOOLEAN NOT NULL DEFAULT false,
  body        TEXT NOT NULL CHECK (length(btrim(body)) > 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT customer_replies_are_public CHECK (NOT (source = 'customer' AND is_internal))
);
CREATE INDEX replies_ticket_idx ON replies (ticket_id, created_at);

-- The timeline. One row per thing that happened to a ticket.
CREATE TABLE ticket_events (
  id         BIGSERIAL PRIMARY KEY,
  ticket_id  INT NOT NULL REFERENCES tickets (id),
  actor_id   INT NOT NULL REFERENCES users (id),
  type       TEXT NOT NULL CHECK (type IN (
               'created', 'edited', 'status_changed', 'reassigned', 'reply_added',
               'collaborator_added', 'collaborator_removed', 'archived', 'restored',
               'alert_acknowledged')),
  old_value  TEXT,
  new_value  TEXT,
  reply_id   INT REFERENCES replies (id),
  meta       JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ticket_events_ticket_idx   ON ticket_events (ticket_id, created_at);
-- Used by the dashboard's "resolved per week" chart.
CREATE INDEX ticket_events_resolved_idx ON ticket_events (created_at) WHERE type = 'status_changed' AND new_value = 'resolved';

-- An acknowledgement belongs to one SLA cycle and one alert kind. Reopening a ticket starts a new
-- cycle, so an old acknowledgement no longer matches and the alert can come back.
CREATE TABLE alert_acks (
  ticket_id  INT NOT NULL REFERENCES tickets (id),
  sla_cycle  INT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('at_risk', 'breached')),
  user_id    INT NOT NULL REFERENCES users (id),
  acked_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (ticket_id, sla_cycle, kind)
);

-- History you cannot rewrite: the database itself refuses UPDATE, DELETE and TRUNCATE on the
-- timeline and on replies, so not even a buggy endpoint or a supervisor with SQL access through
-- the app can change them. (The tickets FK also blocks deleting a ticket that has history.)
CREATE FUNCTION forbid_history_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: rows cannot be changed or deleted', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ticket_events_append_only
  BEFORE UPDATE OR DELETE ON ticket_events
  FOR EACH ROW EXECUTE FUNCTION forbid_history_change();
CREATE TRIGGER ticket_events_no_truncate
  BEFORE TRUNCATE ON ticket_events
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_history_change();

CREATE TRIGGER replies_append_only
  BEFORE UPDATE OR DELETE ON replies
  FOR EACH ROW EXECUTE FUNCTION forbid_history_change();
CREATE TRIGGER replies_no_truncate
  BEFORE TRUNCATE ON replies
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_history_change();

-- Text search over subject and description. pg_trgm makes ILIKE '%word%' use an index.
-- Wrapped so the migration still works on a Postgres where the extension is not available.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  CREATE INDEX tickets_subject_trgm_idx     ON tickets USING gin (subject gin_trgm_ops);
  CREATE INDEX tickets_description_trgm_idx ON tickets USING gin (description gin_trgm_ops);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_trgm not available, text search will run without an index';
END;
$$;
