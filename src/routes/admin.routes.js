/**
 * Rutas de administración + Laboratorio de Integridad.
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const { autenticar } = require('../middleware/auth.middleware');
const { autorizar } = require('../middleware/roles.middleware');
const { getDb, registrarAuditoria } = require('../db/database');
const { config, guardarParametro, cargarDesdeDb } = require('../config');
const { indicadoresGlobales } = require('../services/balance.service');
const Block = require('../blockchain/Block');

const router = express.Router();

router.use(autenticar, autorizar('admin'));

router.get('/usuarios', (req, res) => {
  const users = getDb()
    .prepare(
      `SELECT id, nombre, email, rol, wallet_address, direccion_hogar, activo, creado_en
       FROM usuarios ORDER BY id`
    )
    .all();
  res.json(users);
});

router.patch('/usuarios/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { rol, activo } = req.body || {};
  const db = getDb();
  const u = db.prepare('SELECT id FROM usuarios WHERE id = ?').get(id);
  if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
  if (rol) {
    if (!['productor', 'consumidor', 'prosumidor', 'admin'].includes(rol)) {
      return res.status(400).json({ error: 'Rol inválido' });
    }
    db.prepare('UPDATE usuarios SET rol = ? WHERE id = ?').run(rol, id);
  }
  if (typeof activo !== 'undefined') {
    db.prepare('UPDATE usuarios SET activo = ? WHERE id = ?').run(activo ? 1 : 0, id);
  }
  registrarAuditoria(req.usuario.id, 'ADMIN_USUARIO', { id, rol, activo });
  res.json({ mensaje: 'Usuario actualizado' });
});

router.get('/parametros', (req, res) => {
  cargarDesdeDb(getDb());
  res.json({
    dificultad: config.dificultad,
    tokens_por_kwh: config.tokensPorKwh,
    precio_min: config.precioMin,
    precio_max: config.precioMax,
    max_tx_por_bloque: config.maxTxPorBloque,
    intervalo_bloque: config.intervaloBloque,
    recompensa_nodo: config.recompensaNodo,
  });
});

router.put('/parametros', (req, res) => {
  const db = getDb();
  const mapa = {
    dificultad: 'dificultad',
    tokens_por_kwh: 'tokens_por_kwh',
    precio_min: 'precio_min',
    precio_max: 'precio_max',
    max_tx_por_bloque: 'max_tx_por_bloque',
    intervalo_bloque: 'intervalo_bloque',
    recompensa_nodo: 'recompensa_nodo',
  };
  for (const [k, clave] of Object.entries(mapa)) {
    if (typeof req.body[k] !== 'undefined') {
      guardarParametro(db, clave, req.body[k]);
    }
  }
  req.app.locals.blockchain.dificultad = config.dificultad;
  registrarAuditoria(req.usuario.id, 'ADMIN_PARAMETROS', req.body);
  res.json({ mensaje: 'Parámetros actualizados', parametros: {
    dificultad: config.dificultad,
    tokens_por_kwh: config.tokensPorKwh,
    precio_min: config.precioMin,
    precio_max: config.precioMax,
    max_tx_por_bloque: config.maxTxPorBloque,
    intervalo_bloque: config.intervaloBloque,
  }});
});

router.get('/indicadores', (req, res) => {
  res.json(indicadoresGlobales());
});

router.get('/nodos', async (req, res) => {
  const local = req.app.locals.node;
  const bc = req.app.locals.blockchain;
  const validacion = bc.validarCadena();
  const nodos = [
    {
      id: local.id,
      nombre: local.nombre,
      url: local.url,
      altura: bc.cadena.length,
      ultimoHash: bc.obtenerUltimoBloque()?.hash,
      valida: validacion.valida,
      local: true,
    },
  ];

  const pares = local.listarPares().filter((p) => p.url !== local.url);
  for (const p of pares) {
    try {
      const r = await fetch(`${p.url}/api/nodos/estado`);
      if (r.ok) {
        const data = await r.json();
        nodos.push({
          id: data.id,
          nombre: data.nombre,
          url: data.url,
          altura: data.altura,
          ultimoHash: data.ultimoHash,
          valida: data.valida,
          sincronizado: data.ultimoHash === bc.obtenerUltimoBloque()?.hash,
          local: false,
        });
      } else {
        nodos.push({ id: p.id, nombre: p.nombre, url: p.url, offline: true });
      }
    } catch (_) {
      nodos.push({ id: p.id, nombre: p.nombre, url: p.url, offline: true });
    }
  }
  res.json(nodos);
});

router.get('/auditoria', (req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM auditoria ORDER BY id DESC LIMIT 100')
    .all();
  res.json(rows);
});

// ========== LABORATORIO DE INTEGRIDAD ==========

/** Guarda respaldo de la cadena actual. */
function respaldarCadena(db, bc) {
  const bloques = bc.toJSON();
  const txs = db.prepare('SELECT * FROM transacciones').all();
  db.prepare(
    `INSERT INTO cadena_backup (id, bloques_json, transacciones_json, creado_en)
     VALUES (1, ?, ?, datetime('now'))
     ON CONFLICT(id) DO UPDATE SET bloques_json=excluded.bloques_json,
       transacciones_json=excluded.transacciones_json, creado_en=datetime('now')`
  ).run(JSON.stringify(bloques), JSON.stringify(txs));
}

router.post('/lab/respaldar', (req, res) => {
  respaldarCadena(getDb(), req.app.locals.blockchain);
  res.json({ mensaje: 'Cadena respaldada' });
});

/**
 * a) Alterar transacción en un bloque SIN recalcular hash (simula atacante DB).
 */
router.post('/lab/alterar-tx', (req, res) => {
  const { bloqueIndice, txHash, campo, nuevoValor } = req.body || {};
  if (bloqueIndice === undefined || !txHash || !campo) {
    return res.status(400).json({ error: 'bloqueIndice, txHash y campo requeridos' });
  }
  if (!['kwh', 'tokens'].includes(campo)) {
    return res.status(400).json({ error: 'campo debe ser kwh o tokens' });
  }

  const db = getDb();
  const bc = req.app.locals.blockchain;
  respaldarCadena(db, bc);

  const row = db.prepare('SELECT * FROM bloques WHERE indice = ?').get(bloqueIndice);
  if (!row) return res.status(404).json({ error: 'Bloque no encontrado' });

  const txs = JSON.parse(row.transacciones_json);
  const tx = txs.find((t) => t.hash === txHash);
  if (!tx) return res.status(404).json({ error: 'TX no encontrada en el bloque' });

  const valorAnterior = tx[campo];
  tx[campo] = Number(nuevoValor);
  // El atacante también "arregla" el hash de la TX alterada (coherente con el nuevo valor)
  // y el merkle del bloque, pero OLVIDA recalcular el hash del encabezado del bloque.
  const txObj = require('../blockchain/Transaction').fromJSON(tx);
  tx.hash = txObj.calcularHash();
  // Firma queda inválida a propósito o se deja la antigua
  const bloqueTemp = Block.fromJSON({
    indice: row.indice,
    timestamp: row.timestamp,
    hashPrevio: row.hash_previo,
    merkleRoot: row.merkle_root,
    nonce: row.nonce,
    dificultad: row.dificultad,
    hash: row.hash,
    minadoPorNodo: row.minado_por_nodo,
    transacciones: txs,
  });
  const merkleNuevo = bloqueTemp.calcularMerkleRoot();

  db.prepare('UPDATE bloques SET transacciones_json = ?, merkle_root = ? WHERE indice = ?').run(
    JSON.stringify(txs),
    merkleNuevo,
    bloqueIndice
  );
  // También alterar kWh/tokens en tabla transacciones (misma PK hash antigua si falló el rename)
  try {
    db.prepare(`UPDATE transacciones SET ${campo} = ? WHERE hash = ?`).run(Number(nuevoValor), txHash);
  } catch (_) {}

  // Recargar cadena en memoria desde BD
  bc.cargarDesdeDb();

  const validacion = bc.validarCadena();
  const bloque = bc.cadena.find((b) => b.indice === bloqueIndice);
  const comparacion = {
    hashAlmacenado: bloque?.hash,
    hashRecalculado: bloque?.calcularHash(),
    merkleAlmacenado: bloque?.merkleRoot,
    merkleRecalculado: bloque?.calcularMerkleRoot(),
    valorAnterior,
    valorNuevo: Number(nuevoValor),
    txHashAnterior: txHash,
    txHashNuevo: tx.hash,
  };

  registrarAuditoria(req.usuario.id, 'LAB_ALTERAR_TX', {
    bloqueIndice,
    txHash,
    campo,
    nuevoValor,
    validacion,
  });

  if (req.app.locals.broadcastEvent) {
    req.app.locals.broadcastEvent('integridad', validacion);
  }

  res.json({
    mensaje: 'Transacción alterada (sin recalcular hash)',
    validacion,
    comparacion,
  });
});

/**
 * b) Alterar hash previo — rompe encadenamiento.
 */
router.post('/lab/alterar-hash-previo', (req, res) => {
  const { bloqueIndice } = req.body || {};
  if (bloqueIndice === undefined || Number(bloqueIndice) < 1) {
    return res.status(400).json({ error: 'bloqueIndice >= 1 requerido' });
  }
  const db = getDb();
  const bc = req.app.locals.blockchain;
  respaldarCadena(db, bc);

  const row = db.prepare('SELECT * FROM bloques WHERE indice = ?').get(bloqueIndice);
  if (!row) return res.status(404).json({ error: 'Bloque no encontrado' });

  const falso = 'deadbeef'.repeat(8);
  db.prepare('UPDATE bloques SET hash_previo = ? WHERE indice = ?').run(falso, bloqueIndice);
  bc.cargarDesdeDb();

  const validacion = bc.validarCadena();
  const bloque = bc.cadena.find((b) => b.indice === Number(bloqueIndice));
  const prev = bc.cadena.find((b) => b.indice === Number(bloqueIndice) - 1);

  registrarAuditoria(req.usuario.id, 'LAB_ALTERAR_HASH_PREVIO', { bloqueIndice, validacion });

  res.json({
    mensaje: 'Hash previo alterado',
    validacion,
    comparacion: {
      hashPrevioAlmacenado: bloque?.hashPrevio,
      hashPrevioEsperado: prev?.hash,
      hashAlmacenado: bloque?.hash,
      hashRecalculado: bloque?.calcularHash(),
    },
  });
});

/**
 * c) Restaurar cadena original desde backup.
 */
router.post('/lab/restaurar', (req, res) => {
  const db = getDb();
  const bc = req.app.locals.blockchain;
  const backup = db.prepare('SELECT * FROM cadena_backup WHERE id = 1').get();
  if (!backup) return res.status(404).json({ error: 'No hay respaldo' });

  const bloques = JSON.parse(backup.bloques_json);
  db.prepare('DELETE FROM bloques').run();
  const ins = db.prepare(
    `INSERT INTO bloques
     (indice, timestamp, hash_previo, merkle_root, nonce, dificultad, hash, transacciones_json, minado_por_nodo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const b of bloques) {
    ins.run(
      b.indice,
      b.timestamp,
      b.hashPrevio,
      b.merkleRoot,
      b.nonce,
      b.dificultad,
      b.hash,
      JSON.stringify(b.transacciones),
      b.minadoPorNodo
    );
  }

  // Restaurar transacciones de la tabla si hay backup
  try {
    const txs = JSON.parse(backup.transacciones_json);
    if (Array.isArray(txs) && txs.length) {
      db.prepare('DELETE FROM transacciones').run();
      const insTx = db.prepare(
        `INSERT INTO transacciones
         (hash, tipo, origen_wallet, destino_wallet, kwh, tokens, payload_json, timestamp, firma, bloque_indice, estado, qr_data_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const t of txs) {
        insTx.run(
          t.hash,
          t.tipo,
          t.origen_wallet,
          t.destino_wallet,
          t.kwh,
          t.tokens,
          t.payload_json,
          t.timestamp,
          t.firma,
          t.bloque_indice,
          t.estado,
          t.qr_data_url || null
        );
      }
    }
  } catch (_) {}

  bc.cargarDesdeDb();
  const validacion = bc.validarCadena();
  registrarAuditoria(req.usuario.id, 'LAB_RESTAURAR', { validacion });

  res.json({ mensaje: 'Cadena restaurada', validacion });
});

router.get('/lab/bloques-txs', (req, res) => {
  const bc = req.app.locals.blockchain;
  res.json(
    bc.cadena.map((b) => ({
      indice: b.indice,
      hash: b.hash,
      transacciones: b.transacciones.map((t) => ({
        hash: t.hash,
        tipo: t.tipo,
        kwh: t.kwh,
        tokens: t.tokens,
      })),
    }))
  );
});

module.exports = router;
