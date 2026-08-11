/**
 * Block — Contenedor de transacciones con Proof of Work y Merkle Root.
 */
const crypto = require('node:crypto');
const Transaction = require('./Transaction');

class Block {
  constructor({
    indice = 0,
    timestamp = new Date().toISOString(),
    transacciones = [],
    hashPrevio = '0'.repeat(64),
    nonce = 0,
    dificultad = 3,
    merkleRoot = null,
    hash = null,
    minadoPorNodo = null,
  } = {}) {
    this.indice = indice;
    this.timestamp = timestamp;
    this.transacciones = transacciones.map((t) =>
      t instanceof Transaction ? t : Transaction.fromJSON(t)
    );
    this.hashPrevio = hashPrevio;
    this.nonce = nonce;
    this.dificultad = dificultad;
    this.merkleRoot = merkleRoot || this.calcularMerkleRoot();
    this.hash = hash;
    this.minadoPorNodo = minadoPorNodo;
  }

  /**
   * Árbol de Merkle real con SHA-256.
   * Si el número de hojas es impar, se duplica la última.
   * Sin transacciones: SHA-256("").
   */
  calcularMerkleRoot() {
    if (!this.transacciones.length) {
      return crypto.createHash('sha256').update('').digest('hex');
    }
    let nivel = this.transacciones.map((tx) => {
      const h = tx.hash || tx.calcularHash();
      return h;
    });
    while (nivel.length > 1) {
      if (nivel.length % 2 === 1) {
        nivel.push(nivel[nivel.length - 1]);
      }
      const siguiente = [];
      for (let i = 0; i < nivel.length; i += 2) {
        const combinado = nivel[i] + nivel[i + 1];
        siguiente.push(crypto.createHash('sha256').update(combinado).digest('hex'));
      }
      nivel = siguiente;
    }
    return nivel[0];
  }

  /** Hash del encabezado del bloque. */
  calcularHash() {
    const datos = [
      this.indice,
      this.timestamp,
      this.hashPrevio,
      this.merkleRoot,
      this.nonce,
      this.dificultad,
    ].join('|');
    return crypto.createHash('sha256').update(datos).digest('hex');
  }

  /**
   * Proof of Work: incrementa nonce hasta que el hash empiece con N ceros.
   */
  minar(dificultad = this.dificultad) {
    this.dificultad = dificultad;
    this.merkleRoot = this.calcularMerkleRoot();
    const prefijo = '0'.repeat(dificultad);
    this.nonce = 0;
    this.hash = this.calcularHash();
    while (!this.hash.startsWith(prefijo)) {
      this.nonce += 1;
      this.hash = this.calcularHash();
    }
    return this;
  }

  /** Todas las transacciones deben pasar esValida(). */
  tieneTransaccionesValidas() {
    return this.transacciones.every((tx) => tx.esValida());
  }

  toJSON() {
    return {
      indice: this.indice,
      timestamp: this.timestamp,
      transacciones: this.transacciones.map((t) => t.toJSON()),
      hashPrevio: this.hashPrevio,
      nonce: this.nonce,
      dificultad: this.dificultad,
      merkleRoot: this.merkleRoot,
      hash: this.hash,
      minadoPorNodo: this.minadoPorNodo,
    };
  }

  static fromJSON(obj) {
    return new Block(obj);
  }
}

module.exports = Block;
