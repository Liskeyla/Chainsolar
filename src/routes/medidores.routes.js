/**
 * Rutas del medidor IoT simulado.
 */
const express = require('express');
const { autenticar } = require('../middleware/auth.middleware');
const { getDb } = require('../db/database');
const { procesarLectura } = require('../services/mercado.service');

const router = express.Router();

router.get('/estado', autenticar, (req, res) => {
  const medidor = req.app.locals.medidor;
  const db = getDb();
  const misMedidores = db
    .prepare('SELECT id, serial, tipo, capacidad_kwp, activo FROM medidores WHERE usuario_id = ?')
    .all(req.usuario.id);
  res.json({ simulador: medidor.estado(), medidores: misMedidores });
});

router.post('/iniciar', autenticar, (req, res) => {
  const medidor = req.app.locals.medidor;
  const db = getDb();
  const ids = db.prepare('SELECT id FROM medidores WHERE usuario_id = ? AND activo = 1').all(req.usuario.id).map((m) => m.id);
  medidor.iniciar(ids);
  res.json({ mensaje: 'Medidor iniciado', estado: medidor.estado() });
});

router.post('/pausar', autenticar, (req, res) => {
  req.app.locals.medidor.pausar();
  res.json({ mensaje: 'Medidor pausado', estado: req.app.locals.medidor.estado() });
});

router.post('/lectura-manual', autenticar, async (req, res) => {
  try {
    const db = getDb();
    const m = db.prepare('SELECT * FROM medidores WHERE usuario_id = ? AND activo = 1 LIMIT 1').get(req.usuario.id);
    if (!m) return res.status(404).json({ error: 'No tiene medidor' });

    const medidorSim = req.app.locals.medidor;
    const lectura = medidorSim.generarLectura(m);
    // onLectura ya procesa; si no, procesamos aquí
    // El callback onLectura se llama dentro de generarLectura
    const recientes = db
      .prepare('SELECT * FROM lecturas WHERE medidor_id = ? ORDER BY id DESC LIMIT 20')
      .all(m.id);
    res.json({ lectura, lecturas: recientes });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/lecturas', autenticar, (req, res) => {
  const db = getDb();
  const m = db.prepare('SELECT id FROM medidores WHERE usuario_id = ? LIMIT 1').get(req.usuario.id);
  if (!m) return res.json([]);
  const lecturas = db
    .prepare('SELECT * FROM lecturas WHERE medidor_id = ? ORDER BY id DESC LIMIT 50')
    .all(m.id);
  res.json(lecturas);
});

module.exports = router;
