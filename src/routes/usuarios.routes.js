/**
 * Rutas de usuarios y KPIs del dashboard.
 */
const express = require('express');
const { autenticar } = require('../middleware/auth.middleware');
const { kpisUsuario, historialGeneracionConsumo } = require('../services/balance.service');
const { getDb } = require('../db/database');

const router = express.Router();

router.get('/kpis', autenticar, (req, res) => {
  const kpis = kpisUsuario(req.usuario.id);
  res.json(kpis);
});

router.get('/historial-energia', autenticar, (req, res) => {
  const data = historialGeneracionConsumo(req.usuario.id, parseInt(req.query.limite || '48', 10));
  res.json(data);
});

router.get('/mis-transacciones', autenticar, (req, res) => {
  const db = getDb();
  const w = req.wallet.address;
  const txs = db
    .prepare(
      `SELECT * FROM transacciones
       WHERE origen_wallet = ? OR destino_wallet = ?
       ORDER BY timestamp DESC LIMIT 10`
    )
    .all(w, w);
  res.json(txs);
});

router.get('/perfil', autenticar, (req, res) => {
  res.json({ usuario: req.usuario, wallet: {
    address: req.wallet.address,
    saldo_tokens: req.wallet.saldo_tokens,
    energia_disponible_kwh: req.wallet.energia_disponible_kwh,
  }});
});

module.exports = router;
