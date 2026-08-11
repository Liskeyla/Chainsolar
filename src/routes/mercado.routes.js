/**
 * Rutas del mercado P2P de energía.
 */
const express = require('express');
const { autenticar } = require('../middleware/auth.middleware');
const { autorizar } = require('../middleware/roles.middleware');
const {
  publicarOferta,
  comprarEnergia,
  cancelarOferta,
  listarOfertasActivas,
  misOfertas,
} = require('../services/mercado.service');

const router = express.Router();

router.get('/ofertas', autenticar, (req, res) => {
  const ofertas = listarOfertasActivas(req.wallet?.address);
  res.json(ofertas);
});

router.get('/mis-ofertas', autenticar, (req, res) => {
  res.json(misOfertas(req.wallet.address));
});

router.get('/energia-disponible', autenticar, (req, res) => {
  const sc = req.app.locals.blockchain.smartContract;
  const info = sc.energiaNetaDisponible(req.wallet.address);
  res.json(info);
});

router.post(
  '/ofertas',
  autenticar,
  autorizar('productor', 'prosumidor'),
  async (req, res) => {
    try {
      const kwh = Number(req.body?.kwh);
      const precio = Number(req.body?.precio_token_kwh);
      if (!(kwh > 0) || !(precio > 0)) {
        return res.status(400).json({ error: 'kwh y precio_token_kwh deben ser > 0' });
      }
      const result = await publicarOferta({
        vendedorWallet: req.wallet.address,
        kwh,
        precio,
        clavePrivada: req.wallet.clave_privada,
        blockchain: req.app.locals.blockchain,
        node: req.app.locals.node,
        usuarioId: req.usuario.id,
      });
      res.status(201).json(result);
    } catch (e) {
      res.status(400).json({
        error: e.message,
        codigo: e.codigo,
        reglasEvaluadas: e.reglasEvaluadas || [],
      });
    }
  }
);

router.post(
  '/comprar',
  autenticar,
  autorizar('consumidor', 'prosumidor'),
  async (req, res) => {
    try {
      const ofertaId = parseInt(req.body?.ofertaId, 10);
      const kwh = Number(req.body?.kwh);
      if (!ofertaId || !(kwh > 0)) {
        return res.status(400).json({ error: 'ofertaId y kwh requeridos' });
      }
      const result = await comprarEnergia({
        compradorWallet: req.wallet.address,
        ofertaId,
        kwh,
        clavePrivada: req.wallet.clave_privada,
        blockchain: req.app.locals.blockchain,
        node: req.app.locals.node,
        usuarioId: req.usuario.id,
      });
      res.json(result);
    } catch (e) {
      res.status(400).json({
        error: e.message,
        codigo: e.codigo,
        reglasEvaluadas: e.reglasEvaluadas || [],
      });
    }
  }
);

router.post(
  '/ofertas/:id/cancelar',
  autenticar,
  autorizar('productor', 'prosumidor'),
  async (req, res) => {
    try {
      const result = await cancelarOferta({
        ofertaId: parseInt(req.params.id, 10),
        vendedorWallet: req.wallet.address,
        clavePrivada: req.wallet.clave_privada,
        blockchain: req.app.locals.blockchain,
        node: req.app.locals.node,
        usuarioId: req.usuario.id,
      });
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  }
);

module.exports = router;
