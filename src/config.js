/**
 * Parámetros globales del sistema SolarChain.
 * Los valores pueden sobrescribirse desde .env o desde el panel admin (tabla config_params).
 */
require('dotenv').config();

const config = {
  nodeId: process.env.NODE_ID || 'nodo1',
  nodeName: process.env.NODE_NAME || 'Nodo Principal',
  port: parseInt(process.env.PORT || '3001', 10),
  dbPath: process.env.DB_PATH || './data/solarchain-nodo1.db',

  jwtSecret: process.env.JWT_SECRET || 'solarchain_default_secret',
  jwtExpires: process.env.JWT_EXPIRES || '8h',

  // Blockchain / contrato
  dificultad: parseInt(process.env.DIFICULTAD || '3', 10),
  tokensPorKwh: parseFloat(process.env.TOKENS_POR_KWH || '1'),
  precioMin: parseFloat(process.env.PRECIO_MIN || '0.5'),
  precioMax: parseFloat(process.env.PRECIO_MAX || '5'),
  maxTxPorBloque: parseInt(process.env.MAX_TX_POR_BLOQUE || '3', 10),
  intervaloBloque: parseInt(process.env.INTERVALO_BLOQUE || '30000', 10),
  recompensaNodo: parseFloat(process.env.RECOMPENSA_NODO || '0.1'),

  intervaloMedidorMs: parseInt(process.env.INTERVALO_MEDIDOR_MS || '10000', 10),

  nodosPares: (process.env.NODOS_PARES || '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean),

  saldoInicialTokens: 100,
  tokenSymbol: 'EGT',
};

/**
 * Sincroniza parámetros mutables desde la BD (si existe tabla config_params).
 */
function cargarDesdeDb(db) {
  try {
    const rows = db.prepare('SELECT clave, valor FROM config_params').all();
    for (const row of rows) {
      const n = Number(row.valor);
      const val = Number.isFinite(n) ? n : row.valor;
      switch (row.clave) {
        case 'dificultad':
          config.dificultad = parseInt(val, 10);
          break;
        case 'tokens_por_kwh':
          config.tokensPorKwh = parseFloat(val);
          break;
        case 'precio_min':
          config.precioMin = parseFloat(val);
          break;
        case 'precio_max':
          config.precioMax = parseFloat(val);
          break;
        case 'max_tx_por_bloque':
          config.maxTxPorBloque = parseInt(val, 10);
          break;
        case 'intervalo_bloque':
          config.intervaloBloque = parseInt(val, 10);
          break;
        case 'recompensa_nodo':
          config.recompensaNodo = parseFloat(val);
          break;
        default:
          break;
      }
    }
  } catch (_) {
    // Tabla aún no creada
  }
  return config;
}

function guardarParametro(db, clave, valor) {
  db.prepare(
    `INSERT INTO config_params (clave, valor) VALUES (?, ?)
     ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`
  ).run(clave, String(valor));
  cargarDesdeDb(db);
}

module.exports = { config, cargarDesdeDb, guardarParametro };
