const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { signToken, requireAuth } = require('../middleware/auth');
const { badRequest, conflict, unauthorized } = require('../lib/errors');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const router = express.Router();

router.post('/register', async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (name.length < 2 || name.length > 120) {
    throw badRequest('Full name must be between 2 and 120 characters.');
  }
  if (!EMAIL_RE.test(email) || email.length > 200) {
    throw badRequest('Please enter a valid email address.');
  }
  if (password.length < 8 || password.length > 128) {
    throw badRequest('Password must be at least 8 characters.');
  }

  const existing = await db.query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows.length) {
    throw conflict('An account with this email already exists.');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  // Self-registration always creates an agent account; supervisor access is provisioned internally.
  const { rows } = await db.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, 'agent')
     RETURNING id, name, email, role`,
    [name, email, passwordHash]
  );
  const user = rows[0];

  res.status(201).json({
    token: signToken(user),
    user,
  });
});

router.post('/login', async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) throw badRequest('Email and password are required.');

  const { rows } = await db.query('SELECT * FROM users WHERE email = $1', [email]);
  const user = rows[0];
  // Same message for "no such user" and "wrong password" so the form does not reveal which emails exist.
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw unauthorized('Invalid email or password.');
  }

  res.json({
    token: signToken(user),
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
