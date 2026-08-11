/**
 * Rutas P2P entre nodos de la red SolarChain.
 */
const express = require('express');
const Transaction = require('../blockchain/Transaction');
const Block = require('../blockchain/Block');
const { config } = require('../config');

const router = express.Router();

router.get('/cadena', (req, res) => {
  const bc = req.app.locals.blockchain;
  res.json({
    nodoId: req.app.locals.node.id,
    altura: bc.cadena.length,
    ultimoHash: bc.obtenerUltimoBloque()?.hash,
    cadena: bc.toJSON(),
  });
});

router.get('/estado', (req, res) => {
  const node = req.app.locals.node;
  const bc = req.app.locals.blockchain;
  const validacion = bc.validarCadena();
  res.json({
    id: node.id,
    nombre: node.nombre,
    url: node.url,
    altura: bc.cadena.length,
    ultimoHash: bc.obtenerUltimoBloque()?.hash,
    pendientes: bc.transaccionesPendientes.length,
    valida: validacion.valida,
    pares: node.listarPares(),
  });
});

router.post('/registrar', (req, res) => {
  const { id, nombre, url } = req.body || {};
  if (!id || !url) return res.status(400).json({ error: 'id y url requeridos' });
  const node = req.app.locals.node;
  node.registrarParLocal({ id, nombre: nombre || id, url });
  res.json({
    mensaje: 'Nodo registrado',
    yo: { id: node.id, nombre: node.nombre, url: node.url },
    nodo: { id, nombre: nombre || id, url },
  });
});

router.post('/recibir-tx', (req, res) => {
  try {
    const tx = Transaction.fromJSON(req.body);
    const bc = req.app.locals.blockchain;
    // Evitar revalidar reglas de negocio estrictas en réplica; solo integridad
    if (!tx.esValida()) {
      return res.status(400).json({ error: 'TX inválida' });
    }
    const existe = bc.transaccionesPendientes.some((t) => t.hash === tx.hash);
    const db = require('../db/database').getDb();
    const enCadena = db.prepare('SELECT hash FROM transacciones WHERE hash = ?').get(tx.hash);
    if (!existe && !enCadena) {
      // Insertar como pendiente sin re-ejecutar smart contract de negocio
      bc.transaccionesPendientes.push(tx);
      db.prepare(`INSERT OR IGNORE INTO pending_txs (hash, tx_json) VALUES (?, ?)`).run(
        tx.hash,
        JSON.stringify(tx.toJSON())
      );
      db.prepare(
        `INSERT OR IGNORE INTO transacciones
         (hash, tipo, origen_wallet, destino_wallet, kwh, tokens, payload_json, timestamp, firma, estado)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente')`
      ).run(
        tx.hash,
        tx.tipo,
        tx.origenWallet,
        tx.destinoWallet,
        tx.kwh,
        tx.tokens,
        JSON.stringify(tx.payload || {}),
        tx.timestamp,
        tx.firma
      );
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/recibir-bloque', (req, res) => {
  try {
    const bloque = Block.fromJSON(req.body);
    const bc = req.app.locals.blockchain;
    const ultimo = bc.obtenerUltimoBloque();

    // Si es el siguiente bloque esperado
    if (bloque.indice === ultimo.indice + 1 && bloque.hashPrevio === ultimo.hash) {
      if (bloque.hash !== bloque.calcularHash()) {
        return res.status(400).json({ error: 'Hash de bloque inválido' });
      }
      const prefijo = '0'.repeat(bloque.dificultad);
      if (!bloque.hash.startsWith(prefijo)) {
        return res.status(400).json({ error: 'PoW inválido' });
      }
      bc.cadena.push(bloque);
      bc._persistirBloque(bloque);
      bc._persistirTxConfirmadas(bloque);
      // Quitar de pendientes las txs incluidas
      const hashes = new Set(bloque.transacciones.map((t) => t.hash));
      bc.transaccionesPendientes = bc.transaccionesPendientes.filter((t) => !hashes.has(t.hash));
      for (const h of hashes) {
        require('../db/database').getDb().prepare('DELETE FROM pending_txs WHERE hash = ?').run(h);
      }
      if (req.app.locals.broadcastEvent) {
        req.app.locals.broadcastEvent('bloque', bloque.toJSON());
      }
      return res.json({ ok: true, accion: 'agregado' });
    }

    // Si el bloque es de una cadena más larga, pedir sincronización
    if (bloque.indice > ultimo.indice) {
      const node = req.app.locals.node;
      const from = req.headers['x-node-id'];
      // Intentar sincronizar desde el origen
      setImmediate(() => node.sincronizar());
      return res.json({ ok: true, accion: 'sincronizando' });
    }

    res.json({ ok: true, accion: 'ignorado' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/sincronizar', async (req, res) => {
  try {
    const resultados = await req.app.locals.node.sincronizar();
    res.json({ resultados, altura: req.app.locals.blockchain.cadena.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/pares', (req, res) => {
  res.json(req.app.locals.node.listarPares());
});

module.exports = router;
