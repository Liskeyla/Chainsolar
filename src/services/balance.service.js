/**
 * balance.service.js — Consultas de saldos, energía y KPIs.
 */
const { getDb } = require('../db/database');

function obtenerWallet(address) {
  const db = getDb();
  return db
    .prepare(
      `SELECT w.*, u.nombre, u.email, u.rol
       FROM wallets w JOIN usuarios u ON u.id = w.usuario_id
       WHERE w.address = ?`
    )
    .get(address);
}

function kpisUsuario(usuarioId) {
  const db = getDb();
  const wallet = db.prepare('SELECT * FROM wallets WHERE usuario_id = ?').get(usuarioId);
  if (!wallet) return null;

  const hoy = new Date().toISOString().slice(0, 10);
  const lecturasHoy = db
    .prepare(
      `SELECT COALESCE(SUM(l.kwh_generado),0) AS gen, COALESCE(SUM(l.kwh_consumido),0) AS cons
       FROM lecturas l JOIN medidores m ON m.id = l.medidor_id
       WHERE m.usuario_id = ? AND date(l.timestamp) = date(?)`
    )
    .get(usuarioId, hoy);

  const comprada = db
    .prepare(
      `SELECT COALESCE(SUM(kwh),0) AS k, COALESCE(SUM(tokens),0) AS t
       FROM transacciones WHERE destino_wallet = ? AND tipo = 'COMPRA_ENERGIA'`
    )
    .get(wallet.address);

  const vendida = db
    .prepare(
      `SELECT COALESCE(SUM(kwh),0) AS k, COALESCE(SUM(tokens),0) AS t
       FROM transacciones WHERE origen_wallet = ? AND tipo = 'COMPRA_ENERGIA'`
    )
    .get(wallet.address);

  const tokensGanados = db
    .prepare(
      `SELECT COALESCE(SUM(tokens),0) AS t FROM transacciones
       WHERE destino_wallet = ? AND tipo IN ('EMISION_TOKENS','COMPRA_ENERGIA')`
    )
    .get(wallet.address);

  const tokensGastados = db
    .prepare(
      `SELECT COALESCE(SUM(tokens),0) AS t FROM transacciones
       WHERE destino_wallet = ? AND tipo = 'COMPRA_ENERGIA'`
    )
    .get(wallet.address);
  // tokens gastados = lo que el usuario pagó como comprador (destino en nuestro modelo es comprador que recibe kWh y paga tokens — wait)
  // En nuestro modelo COMPRA: origen=vendedor (recibe tokens), destino=comprador (paga tokens, recibe kWh)
  // Así que tokens gastados por el usuario = SUM tokens WHERE destino_wallet = user AND tipo COMPRA
  // tokens ganados por venta = SUM tokens WHERE origen_wallet = user AND tipo COMPRA
  // tokens ganados por emisión = SUM tokens WHERE destino AND EMISION

  const emision = db
    .prepare(
      `SELECT COALESCE(SUM(tokens),0) AS t FROM transacciones
       WHERE destino_wallet = ? AND tipo = 'EMISION_TOKENS'`
    )
    .get(wallet.address);

  const gen = Number(lecturasHoy?.gen || 0);
  const cons = Number(lecturasHoy?.cons || 0);

  return {
    wallet: wallet.address,
    saldoTokens: wallet.saldo_tokens,
    energiaDisponible: wallet.energia_disponible_kwh,
    kwhGeneradosHoy: gen,
    kwhConsumidosHoy: cons,
    excedenteDisponible: wallet.energia_disponible_kwh,
    energiaComprada: Number(comprada?.k || 0),
    energiaVendida: Number(vendida?.k || 0),
    tokensGanados: Number(emision?.t || 0) + Number(vendida?.t || 0),
    tokensGastados: Number(comprada?.t || 0),
    origenEnergia: {
      propia: Math.max(0, gen - Number(vendida?.k || 0)),
      comprada: Number(comprada?.k || 0),
    },
  };
}

function historialGeneracionConsumo(usuarioId, limite = 48) {
  const db = getDb();
  return db
    .prepare(
      `SELECT l.timestamp, l.kwh_generado, l.kwh_consumido, l.hora_simulada
       FROM lecturas l JOIN medidores m ON m.id = l.medidor_id
       WHERE m.usuario_id = ?
       ORDER BY l.id DESC LIMIT ?`
    )
    .all(usuarioId, limite)
    .reverse();
}

function indicadoresGlobales() {
  const db = getDb();
  const intercambios = db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(kwh),0) AS kwh, COALESCE(AVG(CASE WHEN kwh>0 THEN tokens/kwh END),0) AS precio_prom
       FROM transacciones WHERE tipo = 'COMPRA_ENERGIA'`
    )
    .get();

  const circulacion = db.prepare('SELECT COALESCE(SUM(saldo_tokens),0) AS t FROM wallets').get();
  const emitidos = db
    .prepare(`SELECT COALESCE(SUM(tokens),0) AS t FROM transacciones WHERE tipo = 'EMISION_TOKENS'`)
    .get();

  const top = db
    .prepare(
      `SELECT u.nombre, w.address, COALESCE(SUM(t.tokens),0) AS tokens_emitidos,
              COALESCE(SUM(CASE WHEN t.tipo='REGISTRO_MEDICION' THEN t.kwh ELSE 0 END),0) AS kwh
       FROM transacciones t
       JOIN wallets w ON w.address = t.destino_wallet
       JOIN usuarios u ON u.id = w.usuario_id
       WHERE t.tipo = 'EMISION_TOKENS'
       GROUP BY w.address
       ORDER BY tokens_emitidos DESC
       LIMIT 5`
    )
    .all();

  return {
    energiaIntercambiada: Number(intercambios?.kwh || 0),
    numIntercambios: Number(intercambios?.n || 0),
    tokensEnCirculacion: Number(circulacion?.t || 0),
    tokensEmitidos: Number(emitidos?.t || 0),
    precioPromedioKwh: Number(Number(intercambios?.precio_prom || 0).toFixed(4)),
    topProductores: top,
  };
}

module.exports = {
  obtenerWallet,
  kpisUsuario,
  historialGeneracionConsumo,
  indicadoresGlobales,
};
