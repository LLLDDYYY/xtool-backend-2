const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getDB, saveDB } = require('../database/init.js');

// Configure multer for drawing uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const type = req.params.type;
    const dir = path.join(__dirname, `../public/uploads/drawings/${type}`);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${Date.now()}-${Math.round(Math.random() * 1E9)}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  }
});
const upload = multer({ storage });

// POST /api/drawings/upload/:type - user uploads their own drawing
// Files are saved to 'user/' subdirectory and NOT inserted into the DB
router.post('/upload/:type', (req, res) => {
  const type = req.params.type;
  const validTypes = ['vector', 'bitmap', 'depth'];
  if (!validTypes.includes(type)) return res.status(400).json({ error: 'Invalid drawing type' });

  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => {
        // All user uploads go to a single 'user' directory, not the type subdir
        const dir = path.join(__dirname, '../public/uploads/drawings/user');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
      },
      filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        const safeName = Date.now() + '-' + Math.round(Math.random() * 1E9) + ext;
        cb(null, safeName);
      }
    }),
    limits: { fileSize: 50 * 1024 * 1024 }
  }).single('file');

  upload(req, res, (err) => {
    if (err) {
      console.error('Multer error:', err);
      return res.status(400).json({ error: err.message });
    }
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    // User-uploaded files are NOT stored in DB - they don't appear in library
    const filepath = '/uploads/drawings/user/' + req.file.filename;
    res.json({ success: true, id: null, filename: req.file.originalname, filepath, type: 'user' });
  });
});

// GET /api/drawings/:type - list drawings by type
router.get('/:type', (req, res) => {
  const { type } = req.params;
  const validTypes = ['vector', 'bitmap', 'depth'];
  if (!validTypes.includes(type)) {
    return res.status(400).json({ error: 'Invalid drawing type' });
  }
  const db = getDB();
  const stmt = db.prepare('SELECT * FROM drawings WHERE type = ? ORDER BY created_at DESC');
  stmt.bind([type]);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  res.json(rows);
});

// GET /api/drawings/:type/:id - get single drawing
router.get('/:type/:id', (req, res) => {
  const { type, id } = req.params;
  const db = getDB();
  const stmt = db.prepare('SELECT * FROM drawings WHERE id = ? AND type = ?');
  stmt.bind([parseInt(id), type]);
  if (stmt.step()) {
    res.json(stmt.getAsObject());
  } else {
    res.status(404).json({ error: 'Not found' });
  }
  stmt.free();
});

module.exports = router;