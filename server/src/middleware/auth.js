const jwt = require('jsonwebtoken');
const { config } = require('../config');
const db = require('../db');
const { unauthorized, forbidden } = require('../lib/errors');

const TOKEN_TTL = '8h';

function signToken(user) {
  return jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: TOKEN_TTL });
}

/**
 * Reads the Bearer token and loads the user fresh from the database on every request.
 * The role is NOT trusted from the token, so changing someone's role takes effect immediately.
 */
async function requireAuth(req, res, next) {
  const match = (req.get('authorization') || '').match(/^Bearer (.+)$/);
  if (!match) throw unauthorized();

  let payload;
  try {
    payload = jwt.verify(match[1], config.jwtSecret);
  } catch {
    throw unauthorized('Your session has expired. Please sign in again.');
  }

  const { rows } = await db.query('SELECT id, name, email, role FROM users WHERE id = $1', [payload.sub]);
  if (!rows[0]) throw unauthorized();
  req.user = rows[0];
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) throw forbidden(`This action requires the ${roles.join(' or ')} role.`);
    next();
  };
}

module.exports = { signToken, requireAuth, requireRole };
