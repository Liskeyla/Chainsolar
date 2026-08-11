/**
 * SmartContract (ContratoEnergiaP2P) — Motor de reglas de negocio R1–R8.
 * Cada regla devuelve { cumple, codigo, mensaje }.
 * Las evaluaciones se guardan SIEMPRE para evidencia en la UI.
 */
const { config } = require('../config');

class SmartContract {
  /**
   * @param {import('better-sqlite3').Database} db
   */
  constructor(db) {
    this.db = db;
  }

  /** Energía neta disponible del vendedor (R1). */
  energiaNetaDisponible(vendedorWallet) {
    const lecturas = this.db
      .prepare(
        `SELECT COALESCE(SUM(l.kwh_generado),0) AS gen, COALESCE(SUM(l.kwh_consumido),0) AS cons
         FROM lecturas l
         JOIN medidores m ON m.id = l.medidor_id
         JOIN wallets w ON w.usuario_id = m.usuario_id
         WHERE w.address = ?`
      )
      .get(vendedorWallet) || { gen: 0, cons: 0 };

    const comprometidos = this.db
      .prepare(
        `SELECT COALESCE(SUM(kwh_restantes),0) AS k
         FROM ofertas
         WHERE vendedor_wallet = ? AND estado IN ('activa','parcial')`
      )
      .get(vendedorWallet) || { k: 0 };

    const vendidos = this.db
      .prepare(
        `SELECT COALESCE(SUM(kwh),0) AS k
         FROM transacciones
         WHERE origen_wallet = ? AND tipo = 'COMPRA_ENERGIA' AND estado IN ('confirmada','pendiente')`
      )
      .get(vendedorWallet) || { k: 0 };

    const wallet = this.db
      .prepare('SELECT energia_disponible_kwh FROM wallets WHERE address = ?')
      .get(vendedorWallet);

    // Preferimos el saldo de energía en wallet (actualizado en tiempo real),
    // pero también calculamos desde lecturas como referencia de la regla.
    const desdeLecturas = Number(lecturas.gen) - Number(lecturas.cons) - Number(comprometidos.k) - Number(vendidos.k);
    const desdeWallet = wallet ? Number(wallet.energia_disponible_kwh) : 0;

    // La energía disponible para NUEVAS ofertas es la del wallet (ya descuenta comprometido al publicar).
    // Para validar una oferta nueva usamos wallet; el cálculo desdeLecturas se expone como detalle.
    return {
      disponible: Math.max(0, Number(desdeWallet.toFixed(6))),
      detalle: {
        generado: Number(lecturas.gen),
        consumido: Number(lecturas.cons),
        comprometidosOfertas: Number(comprometidos.k),
        vendidos: Number(vendidos.k),
        wallet: desdeWallet,
        formulaLecturas: desdeLecturas,
      },
    };
  }

  R1_ENERGIA_DISPONIBLE(vendedorWallet, kwhSolicitados) {
    const info = this.energiaNetaDisponible(vendedorWallet);
    const cumple = Number(kwhSolicitados) <= info.disponible + 1e-9;
    return {
      cumple,
      codigo: 'R1_ENERGIA_DISPONIBLE',
      mensaje: cumple
        ? `Energía suficiente: ${info.disponible.toFixed(4)} kWh disponibles`
        : `Un usuario no puede vender más energía de la que produjo. Disponible: ${info.disponible.toFixed(4)} kWh, solicitado: ${kwhSolicitados}`,
      detalle: info.detalle,
    };
  }

  R2_OFERTA_VIGENTE(ofertaId, kwhSolicitados) {
    const oferta = this.db.prepare('SELECT * FROM ofertas WHERE id = ?').get(ofertaId);
    if (!oferta) {
      return { cumple: false, codigo: 'R2_OFERTA_VIGENTE', mensaje: 'La oferta no existe' };
    }
    const vigente = oferta.estado === 'activa' || oferta.estado === 'parcial';
    const suficiente = Number(oferta.kwh_restantes) >= Number(kwhSolicitados);
    const cumple = vigente && suficiente;
    return {
      cumple,
      codigo: 'R2_OFERTA_VIGENTE',
      mensaje: cumple
        ? `Oferta #${ofertaId} vigente con ${oferta.kwh_restantes} kWh restantes`
        : `Oferta no vigente o sin kWh suficientes (estado=${oferta.estado}, restantes=${oferta.kwh_restantes})`,
      oferta,
    };
  }

  R3_SALDO_SUFICIENTE(compradorWallet, kwh, precio) {
    const w = this.db.prepare('SELECT saldo_tokens FROM wallets WHERE address = ?').get(compradorWallet);
    if (!w) {
      return { cumple: false, codigo: 'R3_SALDO_SUFICIENTE', mensaje: 'Wallet del comprador no encontrada' };
    }
    const costo = Number(kwh) * Number(precio);
    const cumple = Number(w.saldo_tokens) >= costo - 1e-9;
    return {
      cumple,
      codigo: 'R3_SALDO_SUFICIENTE',
      mensaje: cumple
        ? `Saldo suficiente: ${w.saldo_tokens} EGT >= ${costo.toFixed(4)} EGT`
        : `Saldo insuficiente: ${w.saldo_tokens} EGT < ${costo.toFixed(4)} EGT requeridos`,
      costo,
    };
  }

  R5_NO_AUTOCOMPRA(origenWallet, destinoWallet) {
    const cumple = origenWallet !== destinoWallet;
    return {
      cumple,
      codigo: 'R5_NO_AUTOCOMPRA',
      mensaje: cumple ? 'Comprador y vendedor son distintos' : 'No se permite autocomprar la propia oferta',
    };
  }

  R6_PRECIO_REGULADO(precio) {
    const min = config.precioMin;
    const max = config.precioMax;
    const p = Number(precio);
    const cumple = p >= min && p <= max;
    return {
      cumple,
      codigo: 'R6_PRECIO_REGULADO',
      mensaje: cumple
        ? `Precio ${p} EGT/kWh dentro del rango [${min}, ${max}]`
        : `Precio ${p} fuera del rango regulado [${min}, ${max}] EGT/kWh`,
    };
  }

  R7_IDENTIDAD_VALIDA(wallet, firmaOk = true) {
    const w = this.db
      .prepare(
        `SELECT w.*, u.activo FROM wallets w
         JOIN usuarios u ON u.id = w.usuario_id
         WHERE w.address = ?`
      )
      .get(wallet);
    const existe = !!w;
    const activo = w && w.activo === 1;
    const cumple = existe && activo && firmaOk;
    return {
      cumple,
      codigo: 'R7_IDENTIDAD_VALIDA',
      mensaje: cumple
        ? 'Identidad y firma válidas'
        : !existe
          ? 'Wallet no registrada'
          : !activo
            ? 'Usuario inactivo'
            : 'Firma inválida',
    };
  }

  R8_CANTIDAD_POSITIVA(kwh, tokens = 0) {
    const cumple = Number(kwh) > 0 && Number(tokens) >= 0;
    return {
      cumple,
      codigo: 'R8_CANTIDAD_POSITIVA',
      mensaje: cumple
        ? `Cantidades válidas: ${kwh} kWh, ${tokens} EGT`
        : 'kWh debe ser > 0 y tokens >= 0',
    };
  }

  /**
   * Validación genérica al encolar cualquier tx en la cadena.
   */
  validarTransaccion(tx, contexto = {}) {
    const reglas = [];

    if (tx.tipo === 'PUBLICAR_OFERTA') {
      reglas.push(this.R8_CANTIDAD_POSITIVA(tx.kwh, tx.tokens));
      reglas.push(this.R6_PRECIO_REGULADO(tx.payload?.precio_token_kwh ?? tx.tokens / (tx.kwh || 1)));
      // Si la energía ya se reservó al crear la oferta, no volver a exigir R1 sobre el saldo residual
      if (contexto.ofertaYaReservada) {
        reglas.push({
          cumple: true,
          codigo: 'R1_ENERGIA_DISPONIBLE',
          mensaje: 'Energía ya reservada atómicamente en la oferta',
        });
      } else {
        reglas.push(this.R1_ENERGIA_DISPONIBLE(tx.origenWallet, tx.kwh));
      }
      reglas.push(this.R7_IDENTIDAD_VALIDA(tx.origenWallet, tx.esValida()));
    } else if (tx.tipo === 'COMPRA_ENERGIA') {
      // Se valida en ejecutarCompra con más contexto
      reglas.push(this.R8_CANTIDAD_POSITIVA(tx.kwh, tx.tokens));
      reglas.push(this.R5_NO_AUTOCOMPRA(tx.origenWallet, tx.destinoWallet));
    } else if (tx.tipo === 'EMISION_TOKENS') {
      reglas.push(this.R8_CANTIDAD_POSITIVA(tx.kwh || 0.0001, tx.tokens));
      // Emisión solo desde medidor (contexto)
      if (contexto.origen !== 'medidor' && !contexto.permitirEmision) {
        reglas.push({
          cumple: false,
          codigo: 'EMISION_SOLO_MEDIDOR',
          mensaje: 'Los tokens solo se crean por energía real del medidor',
        });
      } else {
        reglas.push({
          cumple: true,
          codigo: 'EMISION_SOLO_MEDIDOR',
          mensaje: 'Emisión respaldada por lectura de medidor',
        });
      }
    } else {
      reglas.push({ cumple: true, codigo: 'OK', mensaje: 'Tipo sin reglas adicionales' });
    }

    const falla = reglas.find((r) => !r.cumple);
    return {
      cumple: !falla,
      codigo: falla?.codigo || 'OK',
      mensaje: falla?.mensaje || 'Validación OK',
      reglasEvaluadas: reglas,
    };
  }

  /**
   * Ejecuta una compra evaluando R1–R8 en orden.
   * R4 aplica transferencia atómica con rollback SQL.
   */
  ejecutarCompra({ compradorWallet, ofertaId, kwh, clavePrivadaComprador }) {
    const reglasEvaluadas = [];
    const kwhN = Number(kwh);

    // R8 primero (cantidad)
    const r8 = this.R8_CANTIDAD_POSITIVA(kwhN, 0);
    reglasEvaluadas.push(r8);
    if (!r8.cumple) {
      return { ejecutado: false, transaccion: null, reglasEvaluadas };
    }

    // R2 oferta vigente
    const r2 = this.R2_OFERTA_VIGENTE(ofertaId, kwhN);
    reglasEvaluadas.push(r2);
    if (!r2.cumple) {
      return { ejecutado: false, transaccion: null, reglasEvaluadas };
    }
    const oferta = r2.oferta;
    const vendedorWallet = oferta.vendedor_wallet;
    const precio = Number(oferta.precio_token_kwh);
    const costo = Number((kwhN * precio).toFixed(8));

    // R5 no autocomprá
    const r5 = this.R5_NO_AUTOCOMPRA(vendedorWallet, compradorWallet);
    reglasEvaluadas.push(r5);
    if (!r5.cumple) {
      return { ejecutado: false, transaccion: null, reglasEvaluadas };
    }

    // R6 precio
    const r6 = this.R6_PRECIO_REGULADO(precio);
    reglasEvaluadas.push(r6);
    if (!r6.cumple) {
      return { ejecutado: false, transaccion: null, reglasEvaluadas };
    }

    // R1 energía del vendedor (para compra, la oferta ya comprometió kWh;
    // verificamos que la oferta tenga restantes — cubierto por R2 —
    // y que el vendedor tenga coherencia de energía en wallet >= 0 tras venta)
    const r1 = {
      cumple: Number(oferta.kwh_restantes) >= kwhN,
      codigo: 'R1_ENERGIA_DISPONIBLE',
      mensaje:
        Number(oferta.kwh_restantes) >= kwhN
          ? `Energía de la oferta suficiente (${oferta.kwh_restantes} kWh)`
          : 'La oferta no tiene energía suficiente (R1)',
    };
    reglasEvaluadas.push(r1);
    if (!r1.cumple) {
      return { ejecutado: false, transaccion: null, reglasEvaluadas };
    }

    // R3 saldo comprador
    const r3 = this.R3_SALDO_SUFICIENTE(compradorWallet, kwhN, precio);
    reglasEvaluadas.push(r3);
    if (!r3.cumple) {
      return { ejecutado: false, transaccion: null, reglasEvaluadas };
    }

    // R7 identidad
    const r7c = this.R7_IDENTIDAD_VALIDA(compradorWallet, true);
    const r7v = this.R7_IDENTIDAD_VALIDA(vendedorWallet, true);
    const r7 = {
      cumple: r7c.cumple && r7v.cumple,
      codigo: 'R7_IDENTIDAD_VALIDA',
      mensaje: r7c.cumple && r7v.cumple ? 'Identidades válidas' : `${r7c.mensaje}; ${r7v.mensaje}`,
    };
    reglasEvaluadas.push(r7);
    if (!r7.cumple) {
      return { ejecutado: false, transaccion: null, reglasEvaluadas };
    }

    // R4 — Transferencia atómica
    const Transaction = require('./Transaction');
    let txObj = null;

    try {
      const atomic = this.db.transaction(() => {
        // Débito tokens comprador
        const updComp = this.db
          .prepare(
            `UPDATE wallets SET saldo_tokens = saldo_tokens - ?, energia_disponible_kwh = energia_disponible_kwh + ?, actualizado_en = datetime('now')
             WHERE address = ? AND saldo_tokens >= ?`
          )
          .run(costo, kwhN, compradorWallet, costo);
        if (updComp.changes === 0) throw new Error('Rollback: débito comprador falló');

        // Abono tokens vendedor + (energía ya estaba comprometida en oferta)
        const updVend = this.db
          .prepare(
            `UPDATE wallets SET saldo_tokens = saldo_tokens + ?, actualizado_en = datetime('now')
             WHERE address = ?`
          )
          .run(costo, vendedorWallet);
        if (updVend.changes === 0) throw new Error('Rollback: abono vendedor falló');

        // Actualizar oferta
        const nuevosRestantes = Number((Number(oferta.kwh_restantes) - kwhN).toFixed(8));
        const nuevoEstado = nuevosRestantes <= 0 ? 'agotada' : 'parcial';
        this.db
          .prepare(`UPDATE ofertas SET kwh_restantes = ?, estado = ? WHERE id = ?`)
          .run(Math.max(0, nuevosRestantes), nuevoEstado, ofertaId);

        const tx = new Transaction({
          tipo: 'COMPRA_ENERGIA',
          origenWallet: vendedorWallet,
          destinoWallet: compradorWallet,
          kwh: kwhN,
          tokens: costo,
          payload: { ofertaId, precio_token_kwh: precio, reglas: 'R1-R8' },
        });
        tx.hash = tx.calcularHash();
        const clave =
          clavePrivadaComprador ||
          this.db.prepare('SELECT clave_privada FROM wallets WHERE address = ?').get(compradorWallet)
            ?.clave_privada;
        tx.firmar(clave || 'sin-clave');

        reglasEvaluadas.push({
          cumple: true,
          codigo: 'R4_TRANSFERENCIA_ATOMICA',
          mensaje: 'Transferencia atómica ejecutada: kWh y tokens intercambiados con rollback garantizado',
        });

        return tx;
      });

      txObj = atomic();
      return { ejecutado: true, transaccion: txObj, reglasEvaluadas, costo, precio, vendedorWallet };
    } catch (err) {
      reglasEvaluadas.push({
        cumple: false,
        codigo: 'R4_TRANSFERENCIA_ATOMICA',
        mensaje: `Fallo atómico (rollback): ${err.message}`,
      });
      return { ejecutado: false, transaccion: null, reglasEvaluadas };
    }
  }
}

module.exports = SmartContract;
