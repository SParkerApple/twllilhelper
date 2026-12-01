const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function createOutboxStore(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const sql = new DatabaseSync(path.join(directory, 'outbox.sqlite'));
  sql.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA cache_size=-2048;
    CREATE TABLE IF NOT EXISTS outbox (guild TEXT NOT NULL, id TEXT NOT NULL,
      status TEXT NOT NULL, due INTEGER NOT NULL, case_number INTEGER, body TEXT NOT NULL,
      PRIMARY KEY(guild,id));
    CREATE INDEX IF NOT EXISTS outbox_due ON outbox(guild,status,due);
    CREATE INDEX IF NOT EXISTS outbox_case ON outbox(guild,case_number);`);
  const insert = sql.prepare('INSERT OR IGNORE INTO outbox VALUES (?,?,?,?,?,?)');
  const replace = sql.prepare('UPDATE outbox SET status=?,due=?,case_number=?,body=? WHERE guild=? AND id=?');
  const get = sql.prepare('SELECT body FROM outbox WHERE guild=? AND id=?');
  const pending = sql.prepare("SELECT body FROM outbox WHERE guild=? AND status='pending' AND due<=? ORDER BY due,rowid LIMIT ?");
  const cases = sql.prepare('SELECT body FROM outbox WHERE guild=? AND case_number=?');
  const decode = row => row ? JSON.parse(row.body) : undefined;
  function put(guild, entry) {
    insert.run(guild, entry.id, entry.status || 'pending', entry.nextAttemptAt || 0,
      entry.caseNumber || null, JSON.stringify(entry));
  }
  function drain(state) {
    let count = 0;
    sql.exec('BEGIN IMMEDIATE');
    try {
      for (const [guild, config] of Object.entries(state.guilds || {})) {
        for (const [id, original] of Object.entries(config.moderation?.outbox || {})) {
          const entry = { ...original, id: original.id || id };
          if (entry.status === 'pending' && entry.recipientId && ['50007','10013','50278'].includes(String(entry.lastError))) entry.status = 'undeliverable';
          put(guild, entry); count++;
        }
      }
      sql.exec('COMMIT');
    } catch (error) { sql.exec('ROLLBACK'); throw error; }
    // Drop only the in-memory copy after the durable transaction commits.
    for (const config of Object.values(state.guilds || {})) if (config.moderation?.outbox) delete config.moderation.outbox;
    return count;
  }
  return {
    put, drain,
    get: (guild, id) => decode(get.get(guild, id)),
    pending: (guild, limit = 20) => pending.all(guild, Date.now(), limit).map(decode),
    forCase: (guild, number) => cases.all(guild, number).map(decode),
    patch(guild, id, patch) {
      const current = decode(get.get(guild, id));
      if (!current) throw new Error('Missing outbox entry');
      const entry = { ...current, ...patch };
      replace.run(entry.status, entry.nextAttemptAt || 0, entry.caseNumber || null, JSON.stringify(entry), guild, id);
    },
    close: () => sql.close(),
  };
}

function migrateLegacy(directory) {
  const file = path.join(directory, 'settings.json');
  if (!fs.existsSync(file)) return 0;
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!state.guilds || !state.warnings) throw new Error('Invalid database format');
  if (!Object.values(state.guilds).some(g => Object.keys(g.moderation?.outbox || {}).length)) return 0;
  const backup = path.join(directory, 'settings.before-sqlite-outbox.json');
  try { fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  const store = createOutboxStore(directory);
  try {
    const count = store.drain(state);
    fs.writeFileSync(file + '.migrating', JSON.stringify(state));
    fs.renameSync(file + '.migrating', file);
    return count;
  } finally { store.close(); }
}
if (require.main === module) {
  const directory = path.resolve(process.env.DATA_DIR || path.join(__dirname, '../data'));
  console.log('Log queue migration:', migrateLegacy(directory), 'records preserved on disk.');
}
module.exports = { createOutboxStore, migrateLegacy };
