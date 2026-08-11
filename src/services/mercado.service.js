/**
 * mercado.service.js — Ofertas, compras y tokenización de energía.
 */
const QRCode = require('qrcode');
const Transaction = require('../blockchain/Transaction');
const { getDb, registrarAuditoria } = require('../db/database');
const { config } = require('../config');

async function generarQrTx(hash, puerto = config.port) {
  const url = `http://localhost:${puerto}/verificar.html?tx=${hash}`;
  const dataUrl = await QRCode.toDataURL(url, { width: 256, margin: 1 });
  getDb()
    .prepare('UPDATE transacciones SET qr_data_url = ? WHERE hash = ?')
    .run(dataUrl, hash);
  return dataUrl;
}

/**
 * Publicar oferta de energía excedente.
 */
async function publicarOferta({ vendedorWallet, kwh, precio, clavePrivada, blockchain, node, usuarioId }) {
  const db = getDb();
  const sc = blockchain.smartContract;

  const r8 = sc.R8_CANTIDAD_POSITIVA(kwh, 0);
  const r6 = sc.R6_PRECIO_REGULADO(precio);
  const r1 = sc.R1_ENERGIA_DISPONIBLE(vendedorWallet, kwh);
  const r7 = sc.R7_IDENTIDAD_VALIDA(vendedorWallet, true);
  const reglasEvaluadas = [r8, r6, r1, r7];
  const falla = reglasEvaluadas.find((r) => !r.cumple);
  if (falla) {
    const err = new Error(falla.mensaje);
    err.codigo = falla.codigo;
    err.reglasEvaluadas = reglasEvaluadas;
    throw err;
  }

  const atomic = db.transaction(() => {
    const upd = db
      .prepare(
        `UPDATE wallets SET energia_disponible_kwh = energia_disponible_kwh - ?, actualizado_en = datetime('now')
         WHERE address = ? AND energia_disponible_kwh >= ?`
      )
      .run(kwh, vendedorWallet, kwh);
    if (upd.changes === 0) throw new Error('No hay energía suficiente para ofertar');

    const info = db
      .prepare(
        `INSERT INTO ofertas (vendedor_wallet, kwh_ofertados, kwh_restantes, precio_token_kwh, estado)
         VALUES (?, ?, ?, ?, 'activa')`
      )
      .run(vendedorWallet, kwh, kwh, precio);

    const tx = new Transaction({
      tipo: 'PUBLICAR_OFERTA',
      origenWallet: vendedorWallet,
      destinoWallet: null,
      kwh: Number(kwh),
      tokens: 0,
      payload: { ofertaId: info.lastInsertRowid, precio_token_kwh: Number(precio) },
    });
    tx.hash = tx.calcularHash();
    tx.firmar(clavePrivada);

    db.prepare('UPDATE ofertas SET tx_hash = ? WHERE id = ?').run(tx.hash, info.lastInsertRowid);
    return { ofertaId: info.lastInsertRowid, tx };
  });

  const { ofertaId, tx } = atomic();
  blockchain.agregarTransaccion(tx, { tipo: 'PUBLICAR_OFERTA', ofertaYaReservada: true });
  if (node) await node.difundirTransaccion(tx);
  const qr = await generarQrTx(tx.hash);
  registrarAuditoria(usuarioId, 'PUBLICAR_OFERTA', { ofertaId, kwh, precio, tx: tx.hash });

  return { ofertaId, transaccion: tx.toJSON(), reglasEvaluadas, qr };
}

/**
 * Comprar energía de una oferta (ejecuta SmartContract).
 */
async function comprarEnergia({ compradorWallet, ofertaId, kwh, clavePrivada, blockchain, node, usuarioId }) {
  const sc = blockchain.smartContract;
  const resultado = sc.ejecutarCompra({
    compradorWallet,
    ofertaId,
    kwh,
    clavePrivadaComprador: clavePrivada,
  });

  if (!resultado.ejecutado) {
    const err = new Error(resultado.reglasEvaluadas.find((r) => !r.cumple)?.mensaje || 'Compra rechazada');
    err.reglasEvaluadas = resultado.reglasEvaluadas;
    err.codigo = resultado.reglasEvaluadas.find((r) => !r.cumple)?.codigo;
    throw err;
  }

  blockchain.agregarTransaccion(resultado.transaccion);
  if (node) await node.difundirTransaccion(resultado.transaccion);
  const qr = await generarQrTx(resultado.transaccion.hash);
  registrarAuditoria(usuarioId, 'COMPRA_ENERGIA', {
    ofertaId,
    kwh,
    tx: resultado.transaccion.hash,
  });

  return {
    ejecutado: true,
    transaccion: resultado.transaccion.toJSON(),
    reglasEvaluadas: resultado.reglasEvaluadas,
    qr,
    costo: resultado.costo,
  };
}

/**
 * Cancelar oferta propia: libera kWh restantes al wallet.
 */
async function cancelarOferta({ ofertaId, vendedorWallet, clavePrivada, blockchain, node, usuarioId }) {
  const db = getDb();
  const oferta = db.prepare('SELECT * FROM ofertas WHERE id = ?').get(ofertaId);
  if (!oferta) throw new Error('Oferta no encontrada');
  if (oferta.vendedor_wallet !== vendedorWallet) throw new Error('No es el dueño de la oferta');
  if (!['activa', 'parcial'].includes(oferta.estado)) throw new Error('Oferta no cancelable');

  const atomic = db.transaction(() => {
    db.prepare(`UPDATE ofertas SET estado = 'cancelada' WHERE id = ?`).run(ofertaId);
    if (oferta.kwh_restantes > 0) {
      db.prepare(
        `UPDATE wallets SET energia_disponible_kwh = energia_disponible_kwh + ?, actualizado_en = datetime('now') WHERE address = ?`
      ).run(oferta.kwh_restantes, vendedorWallet);
    }
    const tx = new Transaction({
      tipo: 'CANCELAR_OFERTA',
      origenWallet: vendedorWallet,
      destinoWallet: null,
      kwh: oferta.kwh_restantes,
      tokens: 0,
      payload: { ofertaId },
    });
    tx.hash = tx.calcularHash();
    tx.firmar(clavePrivada);
    return tx;
  });

  const tx = atomic();
  blockchain.agregarTransaccion(tx);
  if (node) await node.difundirTransaccion(tx);
  registrarAuditoria(usuarioId, 'CANCELAR_OFERTA', { ofertaId, tx: tx.hash });
  return { transaccion: tx.toJSON() };
}

/**
 * Procesa una lectura IoT: REGISTRO_MEDICION + EMISION_TOKENS si hay excedente.
 */
async function procesarLectura({ lectura, medidor, blockchain, node }) {
  const db = getDb();
  const wallet = db
    .prepare(
      `SELECT w.* FROM wallets w WHERE w.usuario_id = ?`
    )
    .get(medidor.usuario_id);
  if (!wallet) return null;

  const excedente = Number((lectura.kwh_generado - lectura.kwh_consumido).toFixed(4));
  const txs = [];

  const txMed = new Transaction({
    tipo: 'REGISTRO_MEDICION',
    origenWallet: wallet.address,
    destinoWallet: wallet.address,
    kwh: Math.max(0, excedente),
    tokens: 0,
    payload: {
      medidorId: medidor.id,
      lecturaId: lectura.id,
      kwh_generado: lectura.kwh_generado,
      kwh_consumido: lectura.kwh_consumido,
      excedente,
      hora_simulada: lectura.hora_simulada,
    },
  });
  txMed.hash = txMed.calcularHash();
  txMed.firmar(wallet.clave_privada);

  const atomic = db.transaction(() => {
    if (excedente > 0) {
      db.prepare(
        `UPDATE wallets SET energia_disponible_kwh = energia_disponible_kwh + ?, actualizado_en = datetime('now') WHERE address = ?`
      ).run(excedente, wallet.address);
    }
    db.prepare('UPDATE lecturas SET tx_hash = ? WHERE id = ?').run(txMed.hash, lectura.id);
  });
  atomic();

  blockchain.agregarTransaccion(txMed, { origen: 'medidor' });
  txs.push(txMed);
  if (node) await node.difundirTransaccion(txMed);

  if (excedente > 0) {
    const tokens = Number((excedente * config.tokensPorKwh).toFixed(8));
    const txEmi = new Transaction({
      tipo: 'EMISION_TOKENS',
      origenWallet: null,
      destinoWallet: wallet.address,
      kwh: excedente,
      tokens,
      payload: { lecturaId: lectura.id, regla: 'TOKENS_POR_KWH', tasa: config.tokensPorKwh },
    });
    txEmi.hash = txEmi.calcularHash();
    txEmi.firmar(wallet.clave_privada);

    db.prepare(
      `UPDATE wallets SET saldo_tokens = saldo_tokens + ?, actualizado_en = datetime('now') WHERE address = ?`
    ).run(tokens, wallet.address);

    blockchain.agregarTransaccion(txEmi, { origen: 'medidor', permitirEmision: true });
    txs.push(txEmi);
    if (node) await node.difundirTransaccion(txEmi);
    await generarQrTx(txEmi.hash);
  }

  await generarQrTx(txMed.hash);
  return { lectura, transacciones: txs.map((t) => t.toJSON()) };
}

function listarOfertasActivas(excluirWallet = null) {
  const db = getDb();
  let sql = `
    SELECT o.*, u.nombre AS vendedor_nombre, u.direccion_hogar
    FROM ofertas o
    JOIN wallets w ON w.address = o.vendedor_wallet
    JOIN usuarios u ON u.id = w.usuario_id
    WHERE o.estado IN ('activa','parcial')`;
  const params = [];
  if (excluirWallet) {
    sql += ' AND o.vendedor_wallet != ?';
    params.push(excluirWallet);
  }
  sql += ' ORDER BY o.creada_en DESC';
  return db.prepare(sql).all(...params);
}

function misOfertas(wallet) {
  return getDb()
    .prepare('SELECT * FROM ofertas WHERE vendedor_wallet = ? ORDER BY id DESC')
    .all(wallet);
}

module.exports = {
  publicarOferta,
  comprarEnergia,
  cancelarOferta,
  procesarLectura,
  listarOfertasActivas,
  misOfertas,
  generarQrTx,
};
