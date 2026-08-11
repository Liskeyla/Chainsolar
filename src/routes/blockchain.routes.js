/**
 * Rutas del explorador de blockchain y verificador público.
 */
const express = require('express');
const { autenticar, autenticarOpcional } = require('../middleware/auth.middleware');
const { getDb } = require('../db/database');
const { generarQrTx } = require('../services/mercado.service');
const Block = require('../blockchain/Block');

const router = express.Router();

router.get('/estado', (req, res) => {
  const bc = req.app.locals.blockchain;
  const validacion = bc.validarCadena();
  res.json({
    altura: bc.cadena.length,
    pendientes: bc.transaccionesPendientes.length,
    dificultad: bc.dificultad,
    ultimoHash: bc.obtenerUltimoBloque()?.hash,
    valida: validacion.valida,
    nodoId: req.app.locals.node?.id,
  });
});

router.get('/cadena', (req, res) => {
  const bc = req.app.locals.blockchain;
  res.json({
    cadena: bc.toJSON(),
    altura: bc.cadena.length,
  });
});

router.get('/validar', (req, res) => {
  const resultado = req.app.locals.blockchain.validarCadena();
  res.json(resultado);
});

router.get('/bloque/:indice', (req, res) => {
  const i = parseInt(req.params.indice, 10);
  const bloque = req.app.locals.blockchain.cadena.find((b) => b.indice === i);
  if (!bloque) return res.status(404).json({ error: 'Bloque no encontrado' });
  res.json(bloque.toJSON());
});

router.get('/transaccion/:hash', async (req, res) => {
  const db = getDb();
  const hash = req.params.hash;
  let tx = db.prepare('SELECT * FROM transacciones WHERE hash = ?').get(hash);
  if (!tx) {
    // Buscar en bloques
    const bc = req.app.locals.blockchain;
    for (const b of bc.cadena) {
      const found = b.transacciones.find((t) => t.hash === hash);
      if (found) {
        tx = {
          ...found.toJSON(),
          bloque_indice: b.indice,
          estado: 'confirmada',
        };
        break;
      }
    }
  }
  if (!tx) return res.status(404).json({ error: 'Transacción no encontrada' });

  let qr = tx.qr_data_url;
  if (!qr && tx.hash) {
    try {
      qr = await generarQrTx(tx.hash);
    } catch (_) {}
  }

  const altura = req.app.locals.blockchain.cadena.length;
  const bloqueIndice = tx.bloque_indice ?? null;
  const confirmaciones =
    bloqueIndice !== null && bloqueIndice !== undefined
      ? Math.max(0, altura - 1 - bloqueIndice)
      : 0;

  const bloque =
    bloqueIndice !== null
      ? req.app.locals.blockchain.cadena.find((b) => b.indice === bloqueIndice)
      : null;

  const validacion = req.app.locals.blockchain.validarCadena();
  const bloqueRoto = validacion.bloquesInvalidos.find(
    (bi) => bi.indice === bloqueIndice || (bloqueIndice !== null && bi.indice <= bloqueIndice && validacion.bloquesInvalidos.some((x) => x.indice <= bloqueIndice))
  );
  // Integridad comprometida si la cadena es inválida Y el bloque de la tx está afectado
  let integridadOk = validacion.valida;
  if (!validacion.valida && bloqueIndice !== null) {
    const indicesInvalidos = new Set(validacion.bloquesInvalidos.map((b) => b.indice));
    // Cascada: si algún bloque <= bloqueIndice está inválido, o cualquier bloque anterior rompe y afecta
    const minInvalido = Math.min(...validacion.bloquesInvalidos.map((b) => b.indice));
    if (bloqueIndice >= minInvalido) integridadOk = false;
  }

  res.json({
    transaccion: {
      hash: tx.hash,
      tipo: tx.tipo,
      origen_wallet: tx.origen_wallet || tx.origenWallet,
      destino_wallet: tx.destino_wallet || tx.destinoWallet,
      kwh: tx.kwh,
      tokens: tx.tokens,
      timestamp: tx.timestamp,
      firma: tx.firma,
      estado: tx.estado || 'confirmada',
      payload: typeof tx.payload_json === 'string' ? JSON.parse(tx.payload_json) : tx.payload,
    },
    bloque: bloque
      ? { indice: bloque.indice, hash: bloque.hash, timestamp: bloque.timestamp }
      : null,
    confirmaciones,
    qr,
    integridad: {
      valida: integridadOk,
      cadenaValida: validacion.valida,
      sello: integridadOk
        ? 'TRANSACCIÓN VÁLIDA — INTEGRIDAD CONFIRMADA'
        : 'INTEGRIDAD COMPROMETIDA',
    },
  });
});

router.get('/buscar', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: 'Parámetro q requerido' });
  const bc = req.app.locals.blockchain;
  const db = getDb();
  const resultados = { bloques: [], transacciones: [], wallets: [] };

  for (const b of bc.cadena) {
    if (b.hash === q || b.hash.startsWith(q) || String(b.indice) === q) {
      resultados.bloques.push(b.toJSON());
    }
    for (const t of b.transacciones) {
      if (t.hash === q || t.hash.startsWith(q)) {
        resultados.transacciones.push({ ...t.toJSON(), bloque_indice: b.indice });
      }
      if (t.origenWallet === q || t.destinoWallet === q) {
        resultados.transacciones.push({ ...t.toJSON(), bloque_indice: b.indice });
      }
    }
  }

  const wallet = db
    .prepare(
      `SELECT w.address, w.saldo_tokens, w.energia_disponible_kwh, u.nombre, u.rol
       FROM wallets w JOIN usuarios u ON u.id = w.usuario_id
       WHERE w.address = ? OR w.address LIKE ?`
    )
    .all(q, q + '%');
  resultados.wallets = wallet;

  res.json(resultados);
});

router.get('/pendientes', autenticar, (req, res) => {
  res.json(req.app.locals.blockchain.transaccionesPendientes.map((t) => t.toJSON()));
});

router.post('/minar', autenticar, async (req, res) => {
  const bc = req.app.locals.blockchain;
  const node = req.app.locals.node;
  const bloque = bc.minarBloquePendiente(node.id);
  if (!bloque) return res.status(400).json({ error: 'No hay transacciones pendientes' });
  if (node) await node.difundirBloque(bloque);
  const { registrarAuditoria } = require('../db/database');
  registrarAuditoria(req.usuario.id, 'MINADO', { indice: bloque.indice, hash: bloque.hash });
  // Notificar SSE
  if (req.app.locals.broadcastEvent) {
    req.app.locals.broadcastEvent('bloque', bloque.toJSON());
  }
  res.json({ bloque: bloque.toJSON() });
});

module.exports = router;
