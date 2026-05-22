const express = require('express');
const router = express.Router();
const { getDB } = require('../database/init.js');

// GET /api/match?material=xxx&drawing_type=xxx
router.get('/', (req, res) => {
  const { material, drawing_type } = req.query;
  if (!material || !drawing_type) {
    return res.status(400).json({ error: 'material, drawing_type are required' });
  }

  const db = getDB();

  // Try exact match: material + drawing_type
  const stmt = db.prepare(`
    SELECT * FROM samples 
    WHERE material = ? AND drawing_type = ?
    LIMIT 1
  `);
  stmt.bind([material, drawing_type]);

  if (stmt.step()) {
    const sample = stmt.getAsObject();
    stmt.free();
    return res.json({ matched: true, source: 'exact', sample });
  }
  stmt.free();

  res.json({ matched: false, message: 'No matching sample found' });
});

module.exports = router;