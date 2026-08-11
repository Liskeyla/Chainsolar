/**
 * Middleware de roles — autoriza por rol(es) permitido(s).
 */
function autorizar(...rolesPermitidos) {
  return (req, res, next) => {
    if (!req.usuario) {
      return res.status(401).json({ error: 'No autenticado' });
    }
    if (!rolesPermitidos.includes(req.usuario.rol)) {
      return res.status(403).json({
        error: `Rol '${req.usuario.rol}' no autorizado. Se requiere: ${rolesPermitidos.join(', ')}`,
      });
    }
    next();
  };
}

module.exports = { autorizar };
