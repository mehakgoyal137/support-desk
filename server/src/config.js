require('dotenv').config();

const config = {
  port: Number(process.env.PORT) || 4000,
  databaseUrl: process.env.DATABASE_URL,
  databaseSsl: process.env.DATABASE_SSL === 'true',
  jwtSecret: process.env.JWT_SECRET,
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // A Closed ticket can be reopened for this many days after it was closed.
  reopenWindowDays: Number(process.env.REOPEN_WINDOW_DAYS) || 7,
  // A ticket shows up in alerts this many minutes before it breaches.
  alertWindowMinutes: Number(process.env.ALERT_WINDOW_MINUTES) || 30,
};

function requireEnv(...keys) {
  const missing = keys.filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`Missing required environment variables: ${missing.join(', ')}`);
    process.exit(1);
  }
}

module.exports = { config, requireEnv };
