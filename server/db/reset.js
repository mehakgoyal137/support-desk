// DEVELOPMENT ONLY: drops every table so migrate + seed can start from scratch.
// The append-only triggers block DELETE and TRUNCATE, but not DROP TABLE, which is what we want here.
const { requireEnv } = require('../src/config');
requireEnv('DATABASE_URL');
const { pool } = require('../src/db');

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to reset the database with NODE_ENV=production.');
  process.exit(1);
}

pool
  .query(`DROP TABLE IF EXISTS alert_acks, ticket_events, replies, ticket_collaborators, tickets,
          sla_policies, users, schema_migrations CASCADE;
          DROP FUNCTION IF EXISTS forbid_history_change() CASCADE;`)
  .then(() => {
    console.log('Dropped all tables.');
    return pool.end();
  })
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
