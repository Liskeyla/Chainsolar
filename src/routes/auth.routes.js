/**
 * Rutas de autenticación: registro y login.
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Wallet = require('../blockchain/Wallet');
const Transaction = require('../blockchain/Transaction');
const { getDb, registrarAuditoria } = require('../db/database');
const { config } = require('../config');
const { autenticar } = require('../middleware/auth.middleware');

const router = express.Router();

function emailValido(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ''));
}

router.post('/registro', async (req, res) => {
  try {
    const { nombre, direccion_hogar, email, password, rol, capacidad_kwp } = req.body || {};
    if (!nombre || !direccion_hogar || !email || !password || !rol) {
      return res.status(400).json({ error: 'Faltan campos obligatorios' });
    }
    if (!emailValido(email)) return res.status(400).json({ error: 'Email inválido' });
    if (password.length < 6) return res.status(400).json({ error: 'Contraseña mínimo 6 caracteres' });
    const rolesOk = ['productor', 'consumidor', 'prosumidor'];
    if (!rolesOk.includes(rol)) return res.status(400).json({ error: 'Rol inválido para registro' });
    if ((rol === 'productor' || rol === 'prosumidor') && !(Number(capacidad_kwp) > 0)) {
      return res.status(400).json({ error: 'Capacidad del panel (kWp) requerida' });
    }

    const db = getDb();
    if (db.prepare('SELECT id FROM usuarios WHERE email = ?').get(email.toLowerCase())) {
      return res.status(409).json({ error: 'Email ya registrado' });
    }

    const password_hash = await bcrypt.hash(password, 10);
    const wallet = new Wallet({ saldoTokens: config.saldoInicialTokens });

    const blockchain = req.app.locals.blockchain;
    const node = req.app.locals.node;

    const crear = db.transaction(() => {
      const u = db
        .prepare(
          `INSERT INTO usuarios (nombre, direccion_hogar, email, password_hash, rol, wallet_address)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(nombre.trim(), direccion_hogar.trim(), email.toLowerCase().trim(), password_hash, rol, wallet.address);

      db.prepare(
        `INSERT INTO wallets (address, usuario_id, saldo_tokens, energia_disponible_kwh, clave_publica, clave_privada)
         VALUES (?, ?, ?, 0, ?, ?)`
      ).run(wallet.address, u.lastInsertRowid, config.saldoInicialTokens, wallet.clavePublica, wallet.clavePrivada);

      let tipoMedidor = 'consumo';
      if (rol === 'productor') tipoMedidor = 'generacion';
      if (rol === 'prosumidor') tipoMedidor = 'bidireccional';

      db.prepare(
        `INSERT INTO medidores (usuario_id, serial, tipo, capacidad_kwp, activo)
         VALUES (?, ?, ?, ?, 1)`
      ).run(
        u.lastInsertRowid,
        `MED-${u.lastInsertRowid}-${Date.now().toString(36).toUpperCase()}`,
        tipoMedidor,
        Number(capacidad_kwp) || 0
      );

      return u.lastInsertRowid;
    });

    const usuarioId = crear();

    const tx = new Transaction({
      tipo: 'REGISTRO_USUARIO',
      origenWallet: null,
      destinoWallet: wallet.address,
      kwh: 0,
      tokens: config.saldoInicialTokens,
      payload: { usuarioId, rol, nombre },
    });
    tx.hash = tx.calcularHash();
    tx.firmar(wallet.clavePrivada);
    blockchain.agregarTransaccion(tx);
    if (node) await node.difundirTransaccion(tx);

    registrarAuditoria(usuarioId, 'REGISTRO', { email, rol, wallet: wallet.address });

    const token = jwt.sign({ sub: usuarioId, rol }, config.jwtSecret, { expiresIn: config.jwtExpires });
    res.status(201).json({
      mensaje: 'Registro exitoso',
      token,
      usuario: {
        id: usuarioId,
        nombre,
        email: email.toLowerCase(),
        rol,
        wallet_address: wallet.address,
      },
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Email y contraseña requeridos' });

    const db = getDb();
    const usuario = db
      .prepare('SELECT * FROM usuarios WHERE email = ?')
      .get(String(email).toLowerCase().trim());
    if (!usuario) return res.status(401).json({ error: 'Credenciales inválidas' });
    if (!usuario.activo) return res.status(403).json({ error: 'Usuario inactivo' });

    const ok = await bcrypt.compare(password, usuario.password_hash);
    if (!ok) return res.status(401).json({ error: 'Credenciales inválidas' });

    registrarAuditoria(usuario.id, 'LOGIN', { email: usuario.email });
    const token = jwt.sign({ sub: usuario.id, rol: usuario.rol }, config.jwtSecret, {
      expiresIn: config.jwtExpires,
    });

    res.json({
      token,
      usuario: {
        id: usuario.id,
        nombre: usuario.nombre,
        email: usuario.email,
        rol: usuario.rol,
        wallet_address: usuario.wallet_address,
        direccion_hogar: usuario.direccion_hogar,
      },
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/me', autenticar, (req, res) => {
  res.json({ usuario: req.usuario, wallet: {
    address: req.wallet?.address,
    saldo_tokens: req.wallet?.saldo_tokens,
    energia_disponible_kwh: req.wallet?.energia_disponible_kwh,
  }});
});

module.exports = router;
