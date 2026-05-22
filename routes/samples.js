const express = require('express');
const router = express.Router();
const { getDB } = require('../database/init.js');

// GET /api/samples - list all samples (with optional filters)
router.get('/', (req, res) => {
  const { material, color, surface, drawing_type, machine } = req.query;
  const db = getDB();
  
  let sql = 'SELECT * FROM samples WHERE 1=1';
  const params = [];
  if (material) { sql += ' AND material = ?'; params.push(material); }
  if (color) { sql += ' AND color = ?'; params.push(color); }
  if (surface) { sql += ' AND surface = ?'; params.push(surface); }
  if (drawing_type) { sql += ' AND drawing_type = ?'; params.push(drawing_type); }
  if (machine) { sql += ' AND machine = ?'; params.push(machine); }
  sql += ' ORDER BY created_at DESC';
  
  const stmt = db.prepare(sql);
  if (params.length > 0) stmt.bind(params);
  
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  res.json(rows);
});

// GET /api/samples/:id - get single sample
router.get('/:id', (req, res) => {
  const db = getDB();
  const stmt = db.prepare('SELECT * FROM samples WHERE id = ?');
  stmt.bind([parseInt(req.params.id)]);
  if (stmt.step()) {
    res.json(stmt.getAsObject());
  } else {
    res.status(404).json({ error: 'Not found' });
  }
  stmt.free();
});

// GET /api/samples/materials - list all materials from materials table
router.get('/materials/list', (req, res) => {
  const db = getDB();
  const rows = [];
  const stmt = db.prepare('SELECT value FROM materials ORDER BY id');
  while (stmt.step()) rows.push(stmt.getAsObject().value);
  stmt.free();
  res.json(rows);
});

module.exports = router;