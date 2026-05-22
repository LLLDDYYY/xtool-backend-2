const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

let db = null;
let CURRENT_SCHEMA_VERSION = 2;

async function initDB(forceReload) {
  forceReload = forceReload || false;
  const SQL = await initSqlJs();

  const dbPath = path.join(__dirname, 'xtool.db');

  // --- Always verify against file on disk; discard stale in-memory db ---
  if (db && !forceReload) {
    try {
      // Read current schema state directly from FILE (not from cached db)
      const tmpDb = new SQL.Database(fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null);
      const vs = tmpDb.exec("SELECT value FROM db_version WHERE key = 'schema_version'");
      const fileVersion = (vs.length > 0 && vs[0].values.length > 0) ? parseInt(vs[0].values[0][0]) || 0 : 0;
      const cols = tmpDb.exec('PRAGMA table_info(samples)');
      const columns = cols.length > 0 ? cols[0].values.map(r => r[1]) : [];
      const expectedColsV1 = [
        'id', 'material', 'drawing_type', 'machine',
        'refer_power', 'refer_speed', 'refer_count', 'refer_density', 'refer_freq', 'refer_custom',
        'refer_dot_time', 'refer_dpi', 'refer_layer_height', 'refer_spacing',
        'image_refer', 'image_shallow', 'image_deep', 'created_at'
      ];
      const hasAllExpectedCols = expectedColsV1.every(c => columns.includes(c));
      tmpDb.close();

      if (fileVersion < CURRENT_SCHEMA_VERSION || !hasAllExpectedCols) {
        console.log('[initDB] Stale in-memory db detected (file v' + fileVersion + ', expected v' + CURRENT_SCHEMA_VERSION + '), discarding and reloading...');
        db.close();
        db = null;
      }
    } catch (e) { /* ignore, keep current db */ }
  }

  if (db) return db; // Already initialized and schema matches

  let data = null;
  if (fs.existsSync(dbPath)) {
    data = fs.readFileSync(dbPath);
  }

  db = data ? new SQL.Database(data) : new SQL.Database();

  db.run(`
    CREATE TABLE IF NOT EXISTS drawings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK(type IN ('vector','bitmap','depth')),
      style TEXT DEFAULT 'default',
      filename TEXT NOT NULL,
      filepath TEXT NOT NULL,
      description TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  try {
    db.run("ALTER TABLE drawings ADD COLUMN style TEXT DEFAULT 'default'");
  } catch (e) {}

  db.run(`CREATE TABLE IF NOT EXISTS db_version (key TEXT PRIMARY KEY, value TEXT)`);
  let schemaVersion = 0;
  try {
    const vs = db.exec("SELECT value FROM db_version WHERE key = 'schema_version'");
    if (vs.length > 0 && vs[0].values.length > 0) {
      schemaVersion = parseInt(vs[0].values[0][0]) || 0;
    }
  } catch (e) { schemaVersion = 0; }

  // --- Always write version stamp to disk immediately after first load ---
  // This ensures that even on the very first request, the file on disk has the
  // correct version, so if a stale in-memory db is reused the version check
  // at the top of initDB() will detect the mismatch and force a reload.
  if (schemaVersion < CURRENT_SCHEMA_VERSION) {
    db.run("INSERT OR REPLACE INTO db_version (key, value) VALUES ('schema_version', ?)",
      [String(CURRENT_SCHEMA_VERSION)]);
    schemaVersion = CURRENT_SCHEMA_VERSION;
  }

  // =========================================================
  // SAMPLES TABLE - rebuilt when schema version mismatches
  // =========================================================
  const tableInfo = db.exec("PRAGMA table_info(samples)");
  const columns = tableInfo.length > 0 ? tableInfo[0].values.map(r => r[1]) : [];

  // Check expected columns for current version
  const expectedColsV1 = [
    'id', 'material', 'drawing_type', 'machine',
    'refer_power', 'refer_speed', 'refer_count', 'refer_density', 'refer_freq', 'refer_custom',
    'refer_dot_time', 'refer_dpi', 'refer_layer_height', 'refer_spacing',
    'image_refer', 'image_shallow', 'image_deep', 'created_at'
  ];
  const hasAllExpectedCols = expectedColsV1.every(c => columns.includes(c));

  if (schemaVersion < CURRENT_SCHEMA_VERSION || !hasAllExpectedCols) {
    // Migrate: preserve data, rebuild to correct schema, bump version
    console.log(`Migrating samples schema: v${schemaVersion} -> v${CURRENT_SCHEMA_VERSION}...`);

    const allRows = [];
    if (columns.length > 0) {
      const sel = db.prepare('SELECT * FROM samples');
      while (sel.step()) { allRows.push(sel.getAsObject()); }
      sel.free();
    }

    db.run('DROP TABLE IF EXISTS samples_backup');
    if (columns.length > 0) {
      try { db.run('ALTER TABLE samples RENAME TO samples_backup'); } catch (e) {}
    }

    db.run(`
      CREATE TABLE samples (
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
      )
    `);

    if (allRows.length > 0) {
      const ins = db.prepare(`
        INSERT INTO samples (id, material, drawing_type, machine,
          refer_power, refer_speed, refer_count, refer_density, refer_freq, refer_custom,
          refer_dot_time, refer_dpi, refer_layer_height, refer_spacing,
          image_refer, image_shallow, image_deep, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of allRows) {
        ins.run([
          row.id, row.material, row.drawing_type, row.machine || 'F2U UV',
          row.refer_power || 0, row.refer_speed || 0, row.refer_count || 0,
          row.refer_density || 0, row.refer_freq || 0, row.refer_custom || '{}',
          row.refer_dot_time || 0, row.refer_dpi || 0,
          row.refer_layer_height || 0, row.refer_spacing || 0,
          row.image_refer || '', '', '', row.created_at
        ]);
      }
      ins.free();
    }

    try { db.run('DROP TABLE IF EXISTS samples_backup'); } catch (e) {}

    db.run("INSERT OR REPLACE INTO db_version (key, value) VALUES ('schema_version', ?)",
      [String(CURRENT_SCHEMA_VERSION)]);
    schemaVersion = CURRENT_SCHEMA_VERSION;
    console.log('Samples schema migration complete (v' + CURRENT_SCHEMA_VERSION + ').');
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS styles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      value TEXT UNIQUE NOT NULL,
      label TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      value TEXT UNIQUE NOT NULL,
      label TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const adminExists = db.exec("SELECT id FROM admin_users WHERE username = 'admin'");
  if (adminExists.length === 0) {
    db.run("INSERT INTO admin_users (username, password) VALUES ('admin', 'admin123')");
    console.log('Default admin created: admin / admin123');
  }

  const styleCount = db.exec("SELECT COUNT(*) FROM styles")[0].values[0][0];
  if (styleCount === 0) {
    const defaultStyles = ['default','cute','digital','realistic','geometric','vintage','minimal','other'];
    const styleLabels = { default: '默认', cute: '可爱风', digital: '数码风', realistic: '写实风', geometric: '几何风', vintage: '复古风', minimal: '简约风', other: '其他' };
    defaultStyles.forEach(function(s) {
      db.run("INSERT OR IGNORE INTO styles (value, label) VALUES (?, ?)", [s, styleLabels[s] || s]);
    });
    console.log('Default styles initialized');
  }

  const materialCount = db.exec("SELECT COUNT(*) FROM materials")[0].values[0][0];
  if (materialCount === 0) {
    const defaultMaterials = ['木材','金属','亚克力','玻璃','皮革','布料','纸张','陶瓷','eva','ffc','玻璃纤维','软木','ppsu','ps','k9','白色pp','白色pe','半透明白色亚克力','珍珠白磨砂亚克力','透明亚克力','透明环氧树脂','超白玻璃','钠钙玻璃','釉面','玛瑙','黄色荧光亚克力'];
    defaultMaterials.forEach(function(m) {
      db.run("INSERT OR IGNORE INTO materials (value, label) VALUES (?, ?)", [m, m]);
    });
    console.log('Default materials initialized');
  }

  // Machines table
  db.run(`
    CREATE TABLE IF NOT EXISTS machines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      value TEXT UNIQUE NOT NULL,
      label TEXT DEFAULT '',
      supported_types TEXT DEFAULT '[]',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const machineCount = db.exec("SELECT COUNT(*) FROM machines")[0].values[0][0];
  if (machineCount === 0) {
    const defaultMachines = [
      { value: 'F2U UV', label: 'xTool F2 Ultra UV', supported_types: ['vector', 'bitmap', 'depth'] },
      { value: 'xTool M2', label: 'xTool M2', supported_types: ['vector', 'bitmap'] },
    ];
    defaultMachines.forEach(function(m) {
      db.run("INSERT OR IGNORE INTO machines (value, label, supported_types) VALUES (?, ?, ?)",
        [m.value, m.label, JSON.stringify(m.supported_types)]);
    });
    console.log('Default machines initialized');
  }

  // Drawing types table
  db.run(`
    CREATE TABLE IF NOT EXISTS drawing_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      value TEXT UNIQUE NOT NULL,
      label TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const dtCount = db.exec("SELECT COUNT(*) FROM drawing_types")[0].values[0][0];
  if (dtCount === 0) {
    const defaultDrawingTypes = [
      { value: 'vector', label: '矢量图' },
      { value: 'bitmap', label: 'Jarvis位图' },
      { value: 'depth',  label: '浮雕深度图' },
    ];
    defaultDrawingTypes.forEach(function(dt) {
      db.run("INSERT OR IGNORE INTO drawing_types (value, label) VALUES (?, ?)", [dt.value, dt.label]);
    });
    console.log('Default drawing types initialized');
  }

  saveDB();
  console.log('Database initialized at:', dbPath);
  return db;
}

function saveDB() {
  if (db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(path.join(__dirname, 'xtool.db'), buffer);
  }
}

function getDB() {
  return db;
}

module.exports = { initDB, getDB, saveDB };