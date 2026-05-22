const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getDB, saveDB } = require('../../database/init.js');

// Configure multer for reference image uploads
const refStorage = multer.diskStorage({
  destination: function(req, file, cb) {
    const dir = path.join(__dirname, '..', '..', 'public', 'uploads', 'reference_images');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: function(req, file, cb) {
    const ext = path.extname(file.originalname);
    cb(null, 'ref-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9) + ext);
  }
});
const uploadRef = multer({
  storage: refStorage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: function(req, file, cb) {
    const allowed = /jpeg|jpg|png|gif|webp/;
    const ext = allowed.test(path.extname(file.originalname).toLowerCase());
    const mime = allowed.test(file.mimetype);
    if (ext && mime) cb(null, true);
    else cb(new Error('Only image files (jpg, png, gif, webp) are allowed'));
  }
});

// POST /api/admin/samples/upload-ref-image - upload reference image, returns relative path
router.post('/upload-ref-image', uploadRef.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }
  const relativePath = '/uploads/reference_images/' + req.file.filename;
  res.json({ success: true, path: relativePath, filename: req.file.filename });
});

// POST /api/admin/samples/upload-ref-image-shallow - upload shallow effect reference image
router.post('/upload-ref-image-shallow', uploadRef.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }
  const relativePath = '/uploads/reference_images/' + req.file.filename;
  res.json({ success: true, path: relativePath, filename: req.file.filename });
});

// POST /api/admin/samples/upload-ref-image-deep - upload deep effect reference image
router.post('/upload-ref-image-deep', uploadRef.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }
  const relativePath = '/uploads/reference_images/' + req.file.filename;
  res.json({ success: true, path: relativePath, filename: req.file.filename });
});

// GET /api/admin/samples - list samples with optional filtering and pagination
router.get('/', (req, res) => {
  const { material, drawing_type, machine } = req.query;
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 20;
  const offset = (page - 1) * limit;
  const db = getDB();

  let sql = 'SELECT * FROM samples WHERE 1=1';
  let countSql = 'SELECT COUNT(*) as total FROM samples WHERE 1=1';
  const params = [];
  const countParams = [];

  if (material && material !== '') {
    sql += ' AND material = ?';
    countSql += ' AND material = ?';
    params.push(material);
    countParams.push(material);
  }
  if (drawing_type && drawing_type !== '') {
    sql += ' AND drawing_type = ?';
    countSql += ' AND drawing_type = ?';
    params.push(drawing_type);
    countParams.push(drawing_type);
  }
  if (machine && machine !== '') {
    sql += ' AND machine = ?';
    countSql += ' AND machine = ?';
    params.push(machine);
    countParams.push(machine);
  }

  sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);

  const countStmt = db.prepare(countSql);
  if (countParams.length > 0) countStmt.bind(countParams);
  let total = 0;
  if (countStmt.step()) {
    total = countStmt.getAsObject().total;
  }
  countStmt.free();

  const stmt = db.prepare(sql);
  if (params.length > 0) stmt.bind(params);

  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  res.json(rows);
});

// ===== Materials Management =====
// GET /api/admin/samples/materials
router.get('/materials', (req, res) => {
  const db = getDB();
  const rows = [];
  const stmt = db.prepare('SELECT * FROM materials ORDER BY id');
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  res.json(rows);
});

// POST /api/admin/samples/materials
router.post('/materials', (req, res) => {
  const db = getDB();
  const { value, label } = req.body;
  if (!value) return res.status(400).json({ error: 'value is required' });
  db.run('INSERT OR IGNORE INTO materials (value, label) VALUES (?, ?)', [value, label || value]);
  saveDB();
  res.json({ success: true });
});

// DELETE /api/admin/samples/materials/:value
router.delete('/materials/:value', (req, res) => {
  const db = getDB();
  db.run('DELETE FROM materials WHERE value = ?', [req.params.value]);
  saveDB();
  res.json({ success: true });
});

// ===== Machines Management =====
// GET /api/admin/samples/machines
router.get('/machines', (req, res) => {
  const db = getDB();
  const rows = [];
  const stmt = db.prepare('SELECT * FROM machines ORDER BY id');
  while (stmt.step()) {
    const row = stmt.getAsObject();
    if (row.supported_types) {
      try { row.supported_types = JSON.parse(row.supported_types); } catch (e) { row.supported_types = []; }
    } else {
      row.supported_types = [];
    }
    rows.push(row);
  }
  stmt.free();
  res.json(rows);
});

// POST /api/admin/samples/machines
router.post('/machines', (req, res) => {
  const db = getDB();
  const { value, label, supported_types } = req.body;
  if (!value) return res.status(400).json({ error: 'value is required' });
  const types = Array.isArray(supported_types) ? supported_types : [];
  db.run('INSERT OR IGNORE INTO machines (value, label, supported_types) VALUES (?, ?, ?)',
    [value, label || value, JSON.stringify(types)]);
  saveDB();
  res.json({ success: true });
});

// PUT /api/admin/samples/machines/:value
router.put('/machines/:value', (req, res) => {
  const db = getDB();
  const { label, supported_types } = req.body;
  const types = Array.isArray(supported_types) ? supported_types : [];
  db.run('UPDATE machines SET label = ?, supported_types = ? WHERE value = ?',
    [label, JSON.stringify(types), req.params.value]);
  saveDB();
  res.json({ success: true });
});

// DELETE /api/admin/samples/machines/:value
router.delete('/machines/:value', (req, res) => {
  const db = getDB();
  db.run('DELETE FROM machines WHERE value = ?', [req.params.value]);
  saveDB();
  res.json({ success: true });
});

// ===== Drawing Types Management =====
// GET /api/admin/samples/drawing-types
router.get('/drawing-types', (req, res) => {
  const db = getDB();
  const rows = [];
  const stmt = db.prepare('SELECT * FROM drawing_types ORDER BY id');
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  res.json(rows);
});

// POST /api/admin/samples/drawing-types
router.post('/drawing-types', (req, res) => {
  const db = getDB();
  const { value, label } = req.body;
  if (!value) return res.status(400).json({ error: 'value is required' });
  db.run('INSERT OR IGNORE INTO drawing_types (value, label) VALUES (?, ?)', [value, label || value]);
  saveDB();
  res.json({ success: true });
});

// PUT /api/admin/samples/drawing-types/:value
router.put('/drawing-types/:value', (req, res) => {
  const db = getDB();
  const { label } = req.body;
  db.run('UPDATE drawing_types SET label = ? WHERE value = ?', [label, req.params.value]);
  saveDB();
  res.json({ success: true });
});

// DELETE /api/admin/samples/drawing-types/:value
router.delete('/drawing-types/:value', (req, res) => {
  const db = getDB();
  db.run('DELETE FROM drawing_types WHERE value = ?', [req.params.value]);
  saveDB();
  res.json({ success: true });
});

// GET /api/admin/samples/:id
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

// PUT /api/admin/samples/:id
router.put('/:id', (req, res) => {
  const { id } = req.params;
  const db = getDB();

  const machineVal = req.body.machine || 'F2U UV';
  const drawingTypeVal = req.body.drawing_type;
  if (machineVal === 'xTool M2' && drawingTypeVal === 'depth') {
    return res.status(400).json({ error: 'xTool M2 不支持深度图类型' });
  }

  const allowed = [
    'material', 'drawing_type', 'machine',
    'refer_power', 'refer_speed', 'refer_count', 'refer_density', 'refer_freq', 'refer_custom',
    'refer_dot_time', 'refer_dpi', 'refer_layer_height', 'refer_spacing',
    'image_refer', 'image_shallow', 'image_deep'
  ];

  const updates = [];
  const values = [];
  allowed.forEach(f => {
    if (req.body[f] !== undefined) {
      updates.push(f + ' = ?');
      values.push(req.body[f]);
    }
  });

  if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });

  values.push(parseInt(id));
  db.run(`UPDATE samples SET ${updates.join(', ')} WHERE id = ?`, values);
  saveDB();
  res.json({ success: true });
});

// POST /api/admin/samples
router.post('/', (req, res) => {
  const {
    material, drawing_type, machine,
    refer_power, refer_speed, refer_count, refer_density, refer_freq, refer_custom,
    refer_dot_time, refer_dpi, refer_layer_height, refer_spacing,
    image_refer, image_shallow, image_deep
  } = req.body;

  if (!material || !drawing_type) {
    return res.status(400).json({ error: 'material, drawing_type are required' });
  }

  if ((machine === 'xTool M2') && (drawing_type === 'depth')) {
    return res.status(400).json({ error: 'xTool M2 不支持深度图类型' });
  }

  const db = getDB();
  db.run(`
    INSERT INTO samples (
      material, drawing_type, machine,
      refer_power, refer_speed, refer_count, refer_density, refer_freq, refer_custom,
      refer_dot_time, refer_dpi, refer_layer_height, refer_spacing,
      image_refer, image_shallow, image_deep
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    req.body.material, req.body.drawing_type, req.body.machine || 'F2U UV',
    req.body.refer_power || 0, req.body.refer_speed || 0, req.body.refer_count || 0,
    req.body.refer_density || 0, req.body.refer_freq || 0, req.body.refer_custom || '{}',
    req.body.refer_dot_time || 0, req.body.refer_dpi || 0,
    req.body.refer_layer_height || 0, req.body.refer_spacing || 0,
    req.body.image_refer || '', req.body.image_shallow || '', req.body.image_deep || ''
  ]);

  saveDB();
  res.json({ success: true });
});

// DELETE /api/admin/samples/:id
router.delete('/:id', (req, res) => {
  const { id } = req.params;
  const db = getDB();

  const stmt = db.prepare('SELECT * FROM samples WHERE id = ?');
  stmt.bind([parseInt(id)]);
  if (!stmt.step()) {
    stmt.free();
    return res.status(404).json({ error: 'Not found' });
  }
  const row = stmt.getAsObject();
  stmt.free();

  // Delete reference image file
  if (row.image_refer) {
    const fullPath = path.join(__dirname, '..', '..', 'public', row.image_refer);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  }

  const allStmt = db.prepare('SELECT * FROM samples WHERE id != ? ORDER BY id');
  allStmt.bind([parseInt(id)]);
  const samples = [];
  while (allStmt.step()) {
    samples.push(allStmt.getAsObject());
  }
  allStmt.free();

  db.run('DELETE FROM samples WHERE id = ?', [parseInt(id)]);

  if (samples.length > 0) {
    db.run(`CREATE TABLE IF NOT EXISTS samples_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      material TEXT NOT NULL,
      drawing_type TEXT NOT NULL,
      machine TEXT DEFAULT 'F2U UV',
      refer_power INTEGER DEFAULT 0,
      refer_speed INTEGER DEFAULT 0,
      refer_count INTEGER DEFAULT 0,
      refer_density INTEGER DEFAULT 0,
      refer_freq INTEGER DEFAULT 0,
      refer_custom TEXT DEFAULT '{}',
      refer_dot_time INTEGER DEFAULT 0,
      refer_dpi INTEGER DEFAULT 0,
      refer_layer_height INTEGER DEFAULT 0,
      refer_spacing INTEGER DEFAULT 0,
      image_refer TEXT DEFAULT '',
      image_shallow TEXT DEFAULT '',
      image_deep TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    samples.forEach(function(s) {
      db.run(`INSERT INTO samples_new (material, drawing_type, machine,
        refer_power, refer_speed, refer_count, refer_density, refer_freq, refer_custom,
        refer_dot_time, refer_dpi, refer_layer_height, refer_spacing,
        image_refer, image_shallow, image_deep, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.material, s.drawing_type, s.machine || 'F2U UV',
          s.refer_power, s.refer_speed, s.refer_count, s.refer_density, s.refer_freq, s.refer_custom,
          s.refer_dot_time, s.refer_dpi, s.refer_layer_height, s.refer_spacing,
          s.image_refer || '', s.image_shallow || '', s.image_deep || '']);
    });

    db.run('DROP TABLE samples');
    db.run('ALTER TABLE samples_new RENAME TO samples');
  }

  saveDB();
  res.json({ success: true });
});

// POST /api/admin/samples/import
router.post('/import', (req, res) => {
  const { format, data } = req.body;

  if (!format || !data) {
    return res.status(400).json({ error: 'format and data are required' });
  }

  try {
    let samples;
    if (format === 'json') {
      samples = JSON.parse(data);
    } else if (format === 'csv') {
      samples = parseCSV(data);
    } else {
      return res.status(400).json({ error: 'Unsupported format' });
    }

    if (!Array.isArray(samples)) {
      return res.status(400).json({ error: 'Data must be an array' });
    }

    const db = getDB();
    const insertStmt = db.prepare(`
      INSERT INTO samples (
        material, drawing_type, machine,
        refer_power, refer_speed, refer_count, refer_density, refer_freq, refer_custom,
        refer_dot_time, refer_dpi, refer_layer_height, refer_spacing,
        image_refer, image_shallow, image_deep
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let successCount = 0;
    let errorCount = 0;

    samples.forEach(sample => {
      try {
        insertStmt.run([
          sample.material, sample.drawing_type, sample.machine || 'F2U UV',
          sample.refer_power||0, sample.refer_speed||0, sample.refer_count||0,
          sample.refer_density||0, sample.refer_freq||0, sample.refer_custom||'{}',
          sample.refer_dot_time||0, sample.refer_dpi||0,
          sample.refer_layer_height||0, sample.refer_spacing||0,
          sample.image_refer||'', sample.image_shallow||'', sample.image_deep||''
        ]);
        successCount++;
      } catch (err) {
        errorCount++;
      }
    });

    insertStmt.free();
    saveDB();

    res.json({
      success: true,
      imported: successCount,
      errors: errorCount,
      message: `Imported ${successCount} samples successfully`
    });
  } catch (err) {
    res.status(400).json({ error: 'Failed to parse data', details: err.message });
  }
});

// GET /api/admin/samples/export
router.get('/export', (req, res) => {
  const db = getDB();
  const stmt = db.prepare('SELECT * FROM samples ORDER BY created_at DESC');
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();

  const exportData = rows.map(row => {
    const { id, created_at, ...exportable } = row;
    return exportable;
  });

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename=samples-export.json');
  res.send(JSON.stringify(exportData, null, 2));
});

function parseCSV(csvString) {
  const lines = csvString.trim().split('\n');
  const headers = lines[0].split(',').map(h => h.trim());
  const samples = [];

  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].split(',').map(v => v.trim());
    const sample = {};

    headers.forEach((header, index) => {
      const value = values[index];
      if (header === 'refer_power' || header === 'refer_speed' || header === 'refer_count' ||
          header === 'refer_density' || header === 'refer_freq' ||
          header === 'refer_dot_time' || header === 'refer_dpi' ||
          header === 'refer_layer_height' || header === 'refer_spacing') {
        sample[header] = parseInt(value) || 0;
      } else {
        sample[header] = value;
      }
    });

    samples.push(sample);
  }

  return samples;
}

// ===== Materials Management =====
// GET /api/admin/samples/materials
router.get('/materials', (req, res) => {
  const db = getDB();
  const rows = [];
  const stmt = db.prepare('SELECT * FROM materials ORDER BY id');
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  res.json(rows);
});

// POST /api/admin/samples/materials
router.post('/materials', (req, res) => {
  const db = getDB();
  const { value, label } = req.body;
  if (!value) return res.status(400).json({ error: 'value is required' });
  db.run('INSERT OR IGNORE INTO materials (value, label) VALUES (?, ?)', [value, label || value]);
  saveDB();
  res.json({ success: true });
});

// DELETE /api/admin/samples/materials/:value
router.delete('/materials/:value', (req, res) => {
  const db = getDB();
  db.run('DELETE FROM materials WHERE value = ?', [req.params.value]);
  saveDB();
  res.json({ success: true });
});

module.exports = router;