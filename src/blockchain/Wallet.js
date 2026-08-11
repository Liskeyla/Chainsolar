/**
 * Wallet — Par de claves simulado y saldo de tokens/energía.
 * address = "0x" + primeros 40 hex del SHA-256(clave pública).
 */
const crypto = require('node:crypto');

class Wallet {
  constructor({
    address = null,
    clavePublica = null,
    clavePrivada = null,
    saldoTokens = 100,
    energiaDisponibleKwh = 0,
    usuarioId = null,
  } = {}) {
    if (!clavePublica || !clavePrivada) {
      const par = Wallet.generarParClaves();
      this.clavePublica = par.clavePublica;
      this.clavePrivada = par.clavePrivada;
    } else {
      this.clavePublica = clavePublica;
      this.clavePrivada = clavePrivada;
    }
    this.address = address || Wallet.derivarAddress(this.clavePublica);
    this.saldoTokens = Number(saldoTokens);
    this.energiaDisponibleKwh = Number(energiaDisponibleKwh);
    this.usuarioId = usuarioId;
  }

  static generarParClaves() {
    const privada = crypto.randomBytes(32).toString('hex');
    const publica = crypto.createHash('sha256').update(privada).digest('hex');
    return { clavePrivada: privada, clavePublica: publica };
  }

  static derivarAddress(clavePublica) {
    const hash = crypto.createHash('sha256').update(clavePublica).digest('hex');
    return '0x' + hash.slice(0, 40);
  }

  acreditarTokens(cantidad) {
    this.saldoTokens = Number((this.saldoTokens + Number(cantidad)).toFixed(8));
  }

  debitarTokens(cantidad) {
    const c = Number(cantidad);
    if (this.saldoTokens < c) throw new Error('Saldo de tokens insuficiente');
    this.saldoTokens = Number((this.saldoTokens - c).toFixed(8));
  }

  acreditarEnergia(kwh) {
    this.energiaDisponibleKwh = Number((this.energiaDisponibleKwh + Number(kwh)).toFixed(8));
  }

  debitarEnergia(kwh) {
    const c = Number(kwh);
    if (this.energiaDisponibleKwh < c) throw new Error('Energía disponible insuficiente');
    this.energiaDisponibleKwh = Number((this.energiaDisponibleKwh - c).toFixed(8));
  }

  toJSON() {
    return {
      address: this.address,
      clavePublica: this.clavePublica,
      saldoTokens: this.saldoTokens,
      energiaDisponibleKwh: this.energiaDisponibleKwh,
      usuarioId: this.usuarioId,
    };
  }
}

module.exports = Wallet;
