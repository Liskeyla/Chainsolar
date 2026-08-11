/**
 * Blockchain — Cadena de bloques SolarChain con PoW, pendientes y consenso.
 */
const Block = require('./Block');
const Transaction = require('./Transaction');
const { config } = require('../config');

class Blockchain {
  /**
   * @param {object} opts
   * @param {import('better-sqlite3').Database} opts.db
   * @param {import('./SmartContract')} opts.smartContract
   * @param {string} opts.nodoId
   */
  constructor({ db, smartContract, nodoId }) {
    this.db = db;
    this.smartContract = smartContract;
    this.nodoId = nodoId || config.nodeId;
    this.dificultad = config.dificultad;
    this.recompensaNodo = config.recompensaNodo;
    this.cadena = [];
    this.transaccionesPendientes = [];
    this.cargarDesdeDb();
  }

  cargarDesdeDb() {
    const bloques = this.db.prepare('SELECT * FROM bloques ORDER BY indice ASC').all();
    this.cadena = bloques.map((b) =>
      Block.fromJSON({
        indice: b.indice,
        timestamp: b.timestamp,
        hashPrevio: b.hash_previo,
        merkleRoot: b.merkle_root,
        nonce: b.nonce,
        dificultad: b.dificultad,
        hash: b.hash,
        minadoPorNodo: b.minado_por_nodo,
        transacciones: JSON.parse(b.transacciones_json),
      })
    );

    const pendientes = this.db.prepare('SELECT tx_json FROM pending_txs').all();
    this.transaccionesPendientes = pendientes.map((p) =>
      Transaction.fromJSON(JSON.parse(p.tx_json))
    );

    if (this.cadena.length === 0) {
      this.crearBloqueGenesis();
    }
  }

  /**
   * Bloque índice 0 con hash previo de 64 ceros y tx de registro del admin.
   */
  crearBloqueGenesis(adminTx = null) {
    const tx =
      adminTx ||
      new Transaction({
        tipo: 'REGISTRO_USUARIO',
        origenWallet: null,
        destinoWallet: '0xGENESIS_ADMIN',
        kwh: 0,
        tokens: 0,
        payload: { mensaje: 'Bloque génesis SolarChain', rol: 'admin' },
        timestamp: '2026-01-01T00:00:00.000Z',
      });
    if (!tx.hash) {
      tx.hash = tx.calcularHash();
      tx.firma = 'GENESIS_SIGNATURE';
    }

    const genesis = new Block({
      indice: 0,
      timestamp: '2026-01-01T00:00:00.000Z',
      transacciones: [tx],
      hashPrevio: '0'.repeat(64),
      dificultad: this.dificultad,
      minadoPorNodo: this.nodoId,
    });
    genesis.minar(this.dificultad);
    this.cadena = [genesis];
    this._persistirBloque(genesis);
    this._persistirTxConfirmadas(genesis);
    return genesis;
  }

  obtenerUltimoBloque() {
    return this.cadena[this.cadena.length - 1];
  }

  /**
   * Valida la tx contra el SmartContract antes de encolar.
   * Si falla, lanza Error con código de regla.
   */
  agregarTransaccion(tx, contexto = {}) {
    if (!(tx instanceof Transaction)) tx = Transaction.fromJSON(tx);
    if (!tx.hash) tx.hash = tx.calcularHash();
    if (!tx.esValida()) {
      const err = new Error('Transacción inválida (hash/firma)');
      err.codigo = 'R7_IDENTIDAD_VALIDA';
      throw err;
    }

    if (this.smartContract) {
      const resultado = this.smartContract.validarTransaccion(tx, contexto);
      if (!resultado.cumple) {
        const err = new Error(resultado.mensaje || 'Regla de contrato violada');
        err.codigo = resultado.codigo;
        err.reglasEvaluadas = resultado.reglasEvaluadas || [];
        throw err;
      }
    }

    // Evitar duplicados
    if (this.transaccionesPendientes.some((t) => t.hash === tx.hash)) return tx;
    const existe = this.db.prepare('SELECT hash FROM transacciones WHERE hash = ?').get(tx.hash);
    if (existe) return tx;

    this.transaccionesPendientes.push(tx);
    this.db
      .prepare(
        `INSERT OR REPLACE INTO pending_txs (hash, tx_json) VALUES (?, ?)`
      )
      .run(tx.hash, JSON.stringify(tx.toJSON()));

    this.db
      .prepare(
        `INSERT OR REPLACE INTO transacciones
         (hash, tipo, origen_wallet, destino_wallet, kwh, tokens, payload_json, timestamp, firma, bloque_indice, estado)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'pendiente')`
      )
      .run(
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

    return tx;
  }

  /**
   * Crea, mina y persiste un bloque con las transacciones pendientes.
   */
  minarBloquePendiente(nodoId = this.nodoId) {
    if (this.transaccionesPendientes.length === 0) {
      return null;
    }

    this.dificultad = config.dificultad;
    const ultimo = this.obtenerUltimoBloque();
    const txs = [...this.transaccionesPendientes];
    const bloque = new Block({
      indice: ultimo.indice + 1,
      timestamp: new Date().toISOString(),
      transacciones: txs,
      hashPrevio: ultimo.hash,
      dificultad: this.dificultad,
      minadoPorNodo: nodoId,
    });

    const t0 = Date.now();
    bloque.minar(this.dificultad);
    const ms = Date.now() - t0;

    this.cadena.push(bloque);
    this._persistirBloque(bloque);
    this._persistirTxConfirmadas(bloque);

    // Limpiar pendientes
    this.transaccionesPendientes = [];
    this.db.prepare('DELETE FROM pending_txs').run();

    console.log(
      `[${nodoId}] Bloque #${bloque.indice} minado en ${ms}ms | hash=${bloque.hash.slice(0, 16)}… | txs=${txs.length}`
    );

    return bloque;
  }

  _persistirBloque(bloque) {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO bloques
         (indice, timestamp, hash_previo, merkle_root, nonce, dificultad, hash, transacciones_json, minado_por_nodo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        bloque.indice,
        bloque.timestamp,
        bloque.hashPrevio,
        bloque.merkleRoot,
        bloque.nonce,
        bloque.dificultad,
        bloque.hash,
        JSON.stringify(bloque.transacciones.map((t) => t.toJSON())),
        bloque.minadoPorNodo
      );
  }

  _persistirTxConfirmadas(bloque) {
    const upd = this.db.prepare(
      `UPDATE transacciones SET bloque_indice = ?, estado = 'confirmada' WHERE hash = ?`
    );
    const ins = this.db.prepare(
      `INSERT OR REPLACE INTO transacciones
       (hash, tipo, origen_wallet, destino_wallet, kwh, tokens, payload_json, timestamp, firma, bloque_indice, estado)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmada')`
    );
    for (const tx of bloque.transacciones) {
      const existe = this.db.prepare('SELECT hash FROM transacciones WHERE hash = ?').get(tx.hash);
      if (existe) {
        upd.run(bloque.indice, tx.hash);
      } else {
        ins.run(
          tx.hash,
          tx.tipo,
          tx.origenWallet,
          tx.destinoWallet,
          tx.kwh,
          tx.tokens,
          JSON.stringify(tx.payload || {}),
          tx.timestamp,
          tx.firma,
          bloque.indice
        );
      }
    }
  }

  /**
   * Valida toda la cadena. Devuelve bloques inválidos con motivo (efecto cascada).
   */
  validarCadena() {
    const bloquesInvalidos = [];
    let cascadaDesde = null;

    for (let i = 0; i < this.cadena.length; i++) {
      const bloque = this.cadena[i];
      const motivos = [];

      // a) hash recalculado
      const hashRecalc = bloque.calcularHash();
      if (bloque.hash !== hashRecalc) {
        motivos.push({
          motivo: 'HASH_ALTERADO',
          detalle: `Almacenado: ${bloque.hash} | Recalculado: ${hashRecalc}`,
          hashAlmacenado: bloque.hash,
          hashRecalculado: hashRecalc,
        });
      }

      // b) encadenamiento
      if (i > 0) {
        const prev = this.cadena[i - 1];
        if (bloque.hashPrevio !== prev.hash) {
          motivos.push({
            motivo: 'ENCADENAMIENTO_ROTO',
            detalle: `hashPrevio=${bloque.hashPrevio} ≠ hash anterior=${prev.hash}`,
            hashAlmacenado: bloque.hashPrevio,
            hashRecalculado: prev.hash,
          });
        }
      } else if (bloque.hashPrevio !== '0'.repeat(64)) {
        motivos.push({
          motivo: 'GENESIS_INVALIDO',
          detalle: 'El génesis debe tener hash previo de 64 ceros',
        });
      }

      // c) PoW
      const prefijo = '0'.repeat(bloque.dificultad);
      if (!bloque.hash || !bloque.hash.startsWith(prefijo)) {
        motivos.push({
          motivo: 'POW_INVALIDO',
          detalle: `Hash no empieza con ${bloque.dificultad} ceros`,
        });
      }

      // d) Merkle
      const merkleRecalc = bloque.calcularMerkleRoot();
      if (bloque.merkleRoot !== merkleRecalc) {
        motivos.push({
          motivo: 'MERKLE_ALTERADO',
          detalle: `Almacenado: ${bloque.merkleRoot} | Recalculado: ${merkleRecalc}`,
          hashAlmacenado: bloque.merkleRoot,
          hashRecalculado: merkleRecalc,
        });
      }

      // e) transacciones
      if (!bloque.tieneTransaccionesValidas()) {
        motivos.push({
          motivo: 'TX_INVALIDAS',
          detalle: 'Una o más transacciones fallan esValida()',
        });
      }

      if (motivos.length > 0) {
        if (cascadaDesde === null) cascadaDesde = i;
        bloquesInvalidos.push({
          indice: bloque.indice,
          motivos,
          cascada: false,
        });
      } else if (cascadaDesde !== null && i > cascadaDesde) {
        // Efecto cascada: bloques posteriores a una ruptura se marcan inválidos
        bloquesInvalidos.push({
          indice: bloque.indice,
          motivos: [
            {
              motivo: 'CASCADA',
              detalle: `Inválido por cascada desde bloque #${cascadaDesde}`,
            },
          ],
          cascada: true,
        });
      }
    }

    return {
      valida: bloquesInvalidos.length === 0,
      altura: this.cadena.length,
      bloquesInvalidos,
      ultimoHash: this.obtenerUltimoBloque()?.hash || null,
    };
  }

  /**
   * Recorre TODA la cadena y calcula tokens y kWh netos de una wallet.
   */
  obtenerBalance(wallet) {
    let tokens = 0;
    let kwh = 0;
    for (const bloque of this.cadena) {
      for (const tx of bloque.transacciones) {
        if (tx.destinoWallet === wallet) {
          tokens += Number(tx.tokens || 0);
          if (tx.tipo === 'COMPRA_ENERGIA' || tx.tipo === 'REGISTRO_MEDICION') {
            // kWh recibido en compra o excedente
          }
          if (tx.tipo === 'COMPRA_ENERGIA' && tx.destinoWallet === wallet) {
            kwh += Number(tx.kwh || 0);
          }
          if (tx.tipo === 'EMISION_TOKENS' && tx.destinoWallet === wallet) {
            // solo tokens
          }
          if (tx.tipo === 'REGISTRO_MEDICION' && tx.destinoWallet === wallet) {
            const excedente = Number(tx.payload?.excedente ?? tx.kwh ?? 0);
            if (excedente > 0) kwh += excedente;
          }
        }
        if (tx.origenWallet === wallet) {
          if (tx.tipo === 'COMPRA_ENERGIA') {
            tokens -= Number(tx.tokens || 0);
          }
          if (tx.tipo === 'TRANSFERENCIA_TOKENS') {
            tokens -= Number(tx.tokens || 0);
          }
          if (tx.tipo === 'PUBLICAR_OFERTA' || (tx.tipo === 'COMPRA_ENERGIA' && tx.origenWallet === wallet)) {
            // vendedor: en COMPRA origen es vendedor → recibe tokens, pierde kWh
          }
        }
        // COMPRA_ENERGIA: origen=vendedor (recibe tokens, entrega kWh), destino=comprador
        if (tx.tipo === 'COMPRA_ENERGIA') {
          if (tx.origenWallet === wallet) {
            tokens += Number(tx.tokens || 0);
            kwh -= Number(tx.kwh || 0);
          }
        }
      }
    }
    return {
      wallet,
      tokens: Number(tokens.toFixed(8)),
      kwh: Number(kwh.toFixed(8)),
    };
  }

  /**
   * Consenso: cadena más larga válida reemplaza a la propia.
   */
  reemplazarCadena(nuevaCadena) {
    const bloques = (nuevaCadena || []).map((b) => Block.fromJSON(b));
    if (bloques.length <= this.cadena.length) {
      return { reemplazada: false, motivo: 'Cadena recibida no es más larga' };
    }
    const temp = Object.create(Blockchain.prototype);
    temp.cadena = bloques;
    temp.dificultad = this.dificultad;
    temp.transaccionesPendientes = [];
    temp.db = this.db;
    temp.smartContract = this.smartContract;
    temp.nodoId = this.nodoId;
    temp.obtenerUltimoBloque = () => temp.cadena[temp.cadena.length - 1];

    const validacion = Blockchain.prototype.validarCadena.call(temp);
    if (!validacion.valida) {
      return { reemplazada: false, motivo: 'Cadena recibida inválida', validacion };
    }

    // Reemplazar en memoria y BD
    this.db.prepare('DELETE FROM bloques').run();
    this.cadena = bloques;
    for (const b of this.cadena) {
      this._persistirBloque(b);
      this._persistirTxConfirmadas(b);
    }
    return { reemplazada: true, altura: this.cadena.length };
  }

  toJSON() {
    return this.cadena.map((b) => b.toJSON());
  }
}

module.exports = Blockchain;
