const { Pool, types } = require('pg');
const { config } = require('./config');

// COUNT(*) returns bigint, which pg gives back as a string. Our counts are small, so parse to number.
types.setTypeParser(20, (v) => parseInt(v, 10));

const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: false } : false,
  max: 5,
  // Pin the session to UTC so date_trunc('week', ...) means the same thing locally and on the host.
  options: '-c timezone=UTC',
});

/**
 * Run fn inside a transaction. Everything fn does with the client commits together or not at all.
 * This is what keeps a status change and its timeline event from ever getting out of sync.
 */
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query: (text, params) => pool.query(text, params), tx };
