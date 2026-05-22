const init = require('./database/init.js');

async function f() {
  await init.initDB();
  const d = init.getDB();
  const s = d.prepare('PRAGMA table_info(drawings)');
  while (s.step()) console.log(JSON.stringify(s.getAsObject()));
  s.free();
  const s2 = d.prepare('SELECT * FROM drawings WHERE type=? LIMIT 3');
  s2.bind(['depth']);
  while (s2.step()) console.log(JSON.stringify(s2.getAsObject()));
  s2.free();
}

f();