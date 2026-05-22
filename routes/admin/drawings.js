const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getDB, saveDB } = require('../../database/init.js');

// Configure multer for drawing uploads
var uploadsPath = path.join(__dirname, '..', '..', 'public', 'uploads', 'drawings');

var storage = multer.diskStorage({
  destination: function(req, file, cb) {
    var type = req.body.type;
    if (!type || !['vector','bitmap','depth'].includes(type)) {
      return cb(new Error('[UPLOAD ERROR] Invalid or missing type: ' + type + ' body:' + JSON.stringify(req.body)));
    }
    var dir = path.join(uploadsPath, type);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: function(req, file, cb) {
    var ext = path.extname(file.originalname);
    var safeFilename = Date.now() + '-' + Math.random().toString(36).substr(2, 9) + ext;
    cb(null, safeFilename);
  }
});

var upload = multer({ 
  storage: storage,
  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 10  // Max 10 files at once
  }
});

// GET /api/admin/drawings/styles - get all styles for filter dropdown (from styles table, fall back to drawings distinct styles)
router.get('/styles', function(req, res) {
  var db = getDB();
  // First try styles table
  var styles = [];
  var stmt = db.prepare('SELECT value, label FROM styles ORDER BY id');
  while (stmt.step()) {
    var row = stmt.getAsObject();
    styles.push(row.value);
  }
  stmt.free();
  if (styles.length > 0) { res.json(styles); return; }
  // Fall back to distinct styles from drawings
  var stmt2 = db.prepare('SELECT DISTINCT style FROM drawings WHERE style IS NOT NULL AND style != ""');
  var rawStyles = [];
  while (stmt2.step()) {
    var style = stmt2.getAsObject().style;
    if (style) {
      style.split(',').forEach(function(s) {
        s = s.trim();
        if (s && rawStyles.indexOf(s) === -1) rawStyles.push(s);
      });
    }
  }
  stmt2.free();
  res.json(rawStyles);
});

// POST /api/admin/drawings/styles - add a new style tag
router.post('/styles', function(req, res) {
  var db = getDB();
  var styleValue = (req.body.value || '').trim().toLowerCase();
  if (!styleValue) { res.json({ success: false, error: '标签值不能为空' }); return; }
  db.run('INSERT OR IGNORE INTO styles (value, label) VALUES (?, ?)', [styleValue, styleValue]);
  res.json({ success: true });
});

// GET /api/admin/drawings - list drawings with optional filters and pagination
router.get('/', function(req, res) {
  var type = req.query.type;
  var style = req.query.style;
  var page = parseInt(req.query.page) || 1;
  var limit = parseInt(req.query.limit) || 10;
  var offset = (page - 1) * limit;
  var db = getDB();
  
  var sql = 'SELECT * FROM drawings WHERE 1=1';
  var countSql = 'SELECT COUNT(*) as total FROM drawings WHERE 1=1';
  var params = [];
  var countParams = [];
  
  if (type && type !== '') {
    sql += ' AND type = ?';
    countSql += ' AND type = ?';
    params.push(type);
    countParams.push(type);
  }
  if (style && style !== '') {
    // Support comma-separated styles - use LIKE for partial match
    sql += ' AND style LIKE ?';
    countSql += ' AND style LIKE ?';
    params.push('%' + style + '%');
    countParams.push('%' + style + '%');
  }
  
  sql += ' ORDER BY id DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);
  
  // Get total count
  var countStmt = db.prepare(countSql);
  if (countParams.length > 0) countStmt.bind(countParams);
  var total = 0;
  if (countStmt.step()) {
    total = countStmt.getAsObject().total;
  }
  countStmt.free();
  
  var stmt = db.prepare(sql);
  if (params.length > 0) stmt.bind(params);
  
  var rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  
  res.json(rows);
});

// GET /api/admin/drawings/:id - get single drawing
router.get('/:id', function(req, res) {
  var db = getDB();
  var stmt = db.prepare('SELECT * FROM drawings WHERE id = ?');
  stmt.bind([parseInt(req.params.id)]);
  if (stmt.step()) {
    res.json(stmt.getAsObject());
  } else {
    res.status(404).json({ error: 'Not found' });
  }
  stmt.free();
});

// POST /api/admin/drawings - upload new drawing
router.post('/', upload.single('file'), function(req, res) {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }
  
  var type = req.body.type;
  var style = req.body.style || 'default';
  var description = req.body.description || '';
  
  if (!type) {
    return res.status(400).json({ error: 'type is required' });
  }
  
  // Use original filename for display (keep original Chinese characters)
  var originalFilename = req.file.originalname;
  // Use multer's generated filename (already stored on disk)
  var storedFilename = req.file.filename;
  
  var db = getDB();
  // Store path - static file server at /public serves from workspace/public
  var filepath = '/uploads/drawings/' + type + '/' + storedFilename;
  
  db.run(
    'INSERT INTO drawings (type, style, filename, filepath, description) VALUES (?, ?, ?, ?, ?)',
    [type, style, originalFilename, filepath, description]
  );
  saveDB();
  
  var lastId = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
  res.json({ 
    success: true,
    id: lastId, 
    filename: originalFilename, 
    filepath: filepath 
  });
});

// POST /api/admin/drawings/batch - batch upload drawings
router.post('/batch', upload.array('files', 10), function(req, res) {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ error: 'No files uploaded' });
  }
  
  var styles = JSON.parse(req.body.styles || '[]');  // Array of styles for each file
  var types = JSON.parse(req.body.types || '[]');     // Array of types for each file
  
  var db = getDB();
  var results = [];
  
  req.files.forEach(function(file, index) {
    var fileType = types[index] || 'vector';
    // Validate type to prevent wrong directory
    if (!['vector','bitmap','depth'].includes(fileType)) {
      fileType = 'vector';
    }
    var style = styles[index] || 'default';
    var originalFilename = file.originalname;
    var storedFilename = file.filename;
    
    // Create type-specific directory if needed and move file
    var typeDir = path.join(uploadsPath, fileType);
    if (!fs.existsSync(typeDir)) {
      fs.mkdirSync(typeDir, { recursive: true });
    }
    
    // Move file to correct directory if it's not already there
    var currentPath = file.path;
    var targetPath = path.join(typeDir, storedFilename);
    if (currentPath !== targetPath) {
      try {
        fs.renameSync(currentPath, targetPath);
      } catch (err) {
        // If rename fails (cross-device), copy and delete
        fs.copyFileSync(currentPath, targetPath);
        fs.unlinkSync(currentPath);
      }
    }
    
    var filepath = '/uploads/drawings/' + fileType + '/' + storedFilename;
    
    db.run(
      'INSERT INTO drawings (type, style, filename, filepath, description) VALUES (?, ?, ?, ?, ?)',
      [fileType, style, originalFilename, filepath, '']
    );
    
    var lastId = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
    results.push({
      success: true,
      id: lastId,
      filename: originalFilename,
      filepath: filepath,
      style: style,
      type: fileType
    });
  });
  
  saveDB();
  res.json({ success: true, results: results });
});

router.put('/:id', function(req, res) {
  var id = req.params.id;
  var db = getDB();
  
  var stmt = db.prepare('SELECT * FROM drawings WHERE id = ?');
  stmt.bind([parseInt(id)]);
  if (!stmt.step()) {
    stmt.free();
    return res.status(404).json({ error: 'Not found' });
  }
  var row = stmt.getAsObject();
  stmt.free();
  
  var type = req.body.type || row.type;
  var style = req.body.style || row.style;
  var description = req.body.description !== undefined ? req.body.description : row.description;
  
  db.run('UPDATE drawings SET type = ?, style = ?, description = ? WHERE id = ?',
    [type, style, description, parseInt(id)]);
  saveDB();
  
  res.json({ success: true });
});

// DELETE /api/admin/drawings/:id - delete drawing
router.delete('/:id', function(req, res) {
  var id = req.params.id;
  var db = getDB();
  
  var stmt = db.prepare('SELECT * FROM drawings WHERE id = ?');
  stmt.bind([parseInt(id)]);
  if (!stmt.step()) {
    stmt.free();
    return res.status(404).json({ error: 'Not found' });
  }
  var row = stmt.getAsObject();
  stmt.free();
  
  // Delete file - filepath is like /uploads/drawings/...
  var fullPath = path.join(__dirname, '..', '..', 'public', row.filepath);
  if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  
  // Get all drawings except the one being deleted
  var allStmt = db.prepare('SELECT id, type, style, filename, filepath, description, created_at FROM drawings WHERE id != ? ORDER BY id');
  allStmt.bind([parseInt(id)]);
  var drawings = [];
  while (allStmt.step()) {
    drawings.push(allStmt.getAsObject());
  }
  allStmt.free();
  
  // Delete the drawing
  db.run('DELETE FROM drawings WHERE id = ?', [parseInt(id)]);
  
  // Reorder IDs: recreate table with sequential IDs
  if (drawings.length > 0) {
    db.run('CREATE TABLE IF NOT EXISTS drawings_new (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, style TEXT DEFAULT "default", filename TEXT NOT NULL, filepath TEXT NOT NULL, description TEXT DEFAULT "", created_at DATETIME DEFAULT CURRENT_TIMESTAMP)');
    
    drawings.forEach(function(d) {
      db.run('INSERT INTO drawings_new (type, style, filename, filepath, description, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [d.type, d.style || 'default', d.filename, d.filepath, d.description, d.created_at]);
    });
    
    db.run('DROP TABLE drawings');
    db.run('ALTER TABLE drawings_new RENAME TO drawings');
  }
  
  saveDB();
  res.json({ success: true });
});

module.exports = router;
