const { config, requireEnv } = require('./config');
requireEnv('DATABASE_URL', 'JWT_SECRET');

const express = require('express');
const cors = require('cors');
const db = require('./db');
const { HttpError } = require('./lib/errors');
const { requireAuth } = require('./middleware/auth');

const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: config.corsOrigins, exposedHeaders: ['Content-Disposition'] }));
app.use(express.json({ limit: '200kb' }));

// Health check for the host (and a cheap way to wake a sleeping free-tier server).
app.get('/api/health', async (req, res) => {
  await db.query('SELECT 1');
  res.json({ ok: true });
});

app.use('/api/auth', require('./routes/auth'));

// Everything below requires a signed-in user.
app.use('/api', requireAuth);
app.use('/api/users', require('./routes/users'));
app.use('/api/tickets', require('./routes/tickets'));
app.use('/api/alerts', require('./routes/alerts'));
app.use('/api/dashboard', require('./routes/dashboard'));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// Express 5 forwards errors thrown in async handlers here.
app.use((err, req, res, next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON.' });
  }
  // Database-level guards. These should be unreachable through the app's own checks;
  // if one fires, it means a rule held at the database even though app code missed it.
  if (err.code === '23514' || err.code === '23502' || err.code === '22P02') {
    return res.status(400).json({ error: 'The data was rejected by a database constraint.' });
  }
  if (err.code === '23001') {
    return res.status(409).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`API listening on port ${config.port}`);
  });
}

module.exports = app;
