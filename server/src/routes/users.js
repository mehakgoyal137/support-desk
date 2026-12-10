const express = require('express');
const db = require('../db');

const router = express.Router();

// Used to fill assignee / collaborator dropdowns and the assignee filter.
router.get('/', async (req, res) => {
  const role = req.query.role;
  const { rows } = await db.query(
    `SELECT id, name, email, role FROM users
     WHERE ($1::text IS NULL OR role = $1)
     ORDER BY role DESC, name`,
    [role === 'agent' || role === 'supervisor' ? role : null],
  );
  res.json({ users: rows });
});

module.exports = router;
