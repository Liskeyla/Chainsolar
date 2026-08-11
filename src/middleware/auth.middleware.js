/**
 * Middleware JWT — verifica Authorization: Bearer <token>
 */
const jwt = require('jsonwebtoken');
const { config } = require('../config');
const { getDb } = require('../db/database');

function autenticar(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Token requerido' });
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const usuario = getDb()
      .prepare(
        `SELECT id, nombre, email, rol, wallet_address, direccion_hogar, activo
         FROM usuarios WHERE id = ?`
      )
      .get(payload.sub);
    if (!usuario || !usuario.activo) {
      return res.status(401).json({ error: 'Usuario inválido o inactivo' });
    }
    const wallet = getDb()
      .prepare('SELECT address, saldo_tokens, energia_disponible_kwh, clave_privada FROM wallets WHERE usuario_id = ?')
      .get(usuario.id);
    req.usuario = usuario;
    req.wallet = wallet;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
}

/** Autenticación opcional (para endpoints semi-públicos). */
function autenticarOpcional(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next();
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const usuario = getDb()
      .prepare(`SELECT id, nombre, email, rol, wallet_address, activo FROM usuarios WHERE id = ?`)
      .get(payload.sub);
    if (usuario && usuario.activo) {
      req.usuario = usuario;
      req.wallet = getDb()
        .prepare('SELECT address, saldo_tokens, energia_disponible_kwh, clave_privada FROM wallets WHERE usuario_id = ?')
        .get(usuario.id);
    }
  } catch (_) {}
  next();
}

module.exports = { autenticar, autenticarOpcional };
