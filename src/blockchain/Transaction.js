/**
 * Transaction — Unidad atómica de la cadena SolarChain.
 * Hash SHA-256 nativo; firma simulada con HMAC-SHA256.
 */
const crypto = require('node:crypto');

const TIPOS_PERMITIDOS = [
  'REGISTRO_MEDICION',
  'EMISION_TOKENS',
  'PUBLICAR_OFERTA',
  'COMPRA_ENERGIA',
  'TRANSFERENCIA_TOKENS',
  'CANCELAR_OFERTA',
  'REGISTRO_USUARIO',
];

class Transaction {
  /**
   * @param {object} datos
   */
  constructor(datos = {}) {
    this.tipo = datos.tipo;
    this.origenWallet = datos.origenWallet || null;
    this.destinoWallet = datos.destinoWallet || null;
    this.kwh = Number(datos.kwh || 0);
    this.tokens = Number(datos.tokens || 0);
    this.payload = datos.payload || {};
    this.timestamp = datos.timestamp || new Date().toISOString();
    this.hash = datos.hash || null;
    this.firma = datos.firma || null;

    if (!TIPOS_PERMITIDOS.includes(this.tipo)) {
      throw new Error(`Tipo de transacción no permitido: ${this.tipo}`);
    }
  }

  /** Concatenación determinista de campos (excluye hash y firma). */
  _payloadCanonico() {
    return [
      this.tipo,
      this.origenWallet || '',
      this.destinoWallet || '',
      Number(this.kwh).toFixed(8),
      Number(this.tokens).toFixed(8),
      JSON.stringify(this.payload || {}),
      this.timestamp,
    ].join('|');
  }

  /** SHA-256 de los campos de negocio. */
  calcularHash() {
    return crypto.createHash('sha256').update(this._payloadCanonico()).digest('hex');
  }

  /**
   * Firma digital simulada: HMAC-SHA256(hash, claveSecretaUsuario).
   * En una blockchain real sería ECDSA; aquí modelamos el concepto.
   */
  firmar(claveSecretaUsuario) {
    if (!this.hash) this.hash = this.calcularHash();
    this.firma = crypto
      .createHmac('sha256', String(claveSecretaUsuario))
      .update(this.hash)
      .digest('hex');
    return this;
  }

  /**
   * Verifica integridad (hash) y autenticidad (firma).
   * @param {string} [claveSecreta] — si se omite, solo valida el hash.
   */
  esValida(claveSecreta = null) {
    if (!this.hash) return false;
    if (this.hash !== this.calcularHash()) return false;
    if (!this.firma) return false;
    if (claveSecreta) {
      const esperada = crypto
        .createHmac('sha256', String(claveSecreta))
        .update(this.hash)
        .digest('hex');
      return esperada === this.firma;
    }
    return true;
  }

  toJSON() {
    return {
      tipo: this.tipo,
      origenWallet: this.origenWallet,
      destinoWallet: this.destinoWallet,
      kwh: this.kwh,
      tokens: this.tokens,
      payload: this.payload,
      timestamp: this.timestamp,
      hash: this.hash,
      firma: this.firma,
    };
  }

  static fromJSON(obj) {
    return new Transaction(obj);
  }
}

Transaction.TIPOS = TIPOS_PERMITIDOS;

module.exports = Transaction;
