/**
 * Conexión SQLite + migraciones (schema.sql).
 * Un archivo .db por nodo.
 */
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { config } = require('../config');

let dbInstance = null;

function ensureDataDir(dbPath) {
  const dir = path.dirname(path.resolve(dbPath));
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function getDb(dbPath = config.dbPath) {
  if (dbInstance) return dbInstance;
  ensureDataDir(dbPath);
  dbInstance = new Database(path.resolve(dbPath));
  dbInstance.pragma('journal_mode = WAL');
  dbInstance.pragma('foreign_keys = ON');
  migrar(dbInstance);
  return dbInstance;
}

function migrar(db) {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(sql);

  // Parámetros por defecto si no existen
  const defaults = [
    ['dificultad', String(config.dificultad)],
    ['tokens_por_kwh', String(config.tokensPorKwh)],
    ['precio_min', String(config.precioMin)],
    ['precio_max', String(config.precioMax)],
    ['max_tx_por_bloque', String(config.maxTxPorBloque)],
    ['intervalo_bloque', String(config.intervaloBloque)],
    ['recompensa_nodo', String(config.recompensaNodo)],
  ];
  const upsert = db.prepare(
    `INSERT INTO config_params (clave, valor) VALUES (?, ?)
     ON CONFLICT(clave) DO NOTHING`
  );
  for (const [k, v] of defaults) upsert.run(k, v);
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

/** Reinicia la conexión (útil en seed multi-nodo). */
function resetDb(dbPath) {
  closeDb();
  config.dbPath = dbPath;
  return getDb(dbPath);
}

function registrarAuditoria(usuarioId, accion, detalle) {
  const db = getDb();
  db.prepare(
    'INSERT INTO auditoria (usuario_id, accion, detalle) VALUES (?, ?, ?)'
  ).run(usuarioId || null, accion, typeof detalle === 'string' ? detalle : JSON.stringify(detalle));
}

module.exports = { getDb, closeDb, resetDb, migrar, registrarAuditoria, ensureDataDir };
