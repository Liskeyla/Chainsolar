/**
 * MedidorSimulado — IoT virtual con curvas solares y de consumo realistas.
 * El tiempo simulado avanza 30 minutos por tick (~8 min = 1 día).
 */
const crypto = require('node:crypto');
const { config } = require('../config');

class MedidorSimulado {
  /**
   * @param {object} opts
   * @param {import('better-sqlite3').Database} opts.db
   * @param {Function} opts.onLectura — callback(lectura, txs)
   * @param {number} [opts.intervaloMs]
   */
  constructor({ db, onLectura, intervaloMs }) {
    this.db = db;
    this.onLectura = onLectura;
    this.intervaloMs = intervaloMs || config.intervaloMedidorMs;
    this.activo = false;
    this.timer = null;
    /** Minutos simulados desde medianoche (0–1439). */
    this.minutoSimulado = 8 * 60; // empieza a las 08:00
    this.medidoresActivos = new Set(); // ids de medidor
  }

  horaSimulada() {
    return (this.minutoSimulado % (24 * 60)) / 60; // 0–24
  }

  /**
   * Generación solar: 0 entre 19:00–06:00; campana senoidal con pico a las 13:00.
   */
  calcularGeneracion(hora, capacidadKwp) {
    if (hora < 6 || hora >= 19) return 0;
    // Campana centrada en 13:00, ancho ~6.5h
    const x = (hora - 13) / 6.5;
    const campana = Math.max(0, Math.cos((Math.PI / 2) * x));
    const nubosidad = 0.6 + Math.random() * 0.4; // 0.6–1.0
    // kWh en 0.5 h de intervalo simulado
    const kw = capacidadKwp * campana * nubosidad;
    return Number((kw * 0.5).toFixed(4)); // 30 min
  }

  /**
   * Consumo residencial: base + picos 07:00 y 20:00 + ruido.
   */
  calcularConsumo(hora) {
    const base = 0.15; // kWh / 30 min
    const picoManana = 0.35 * Math.exp(-Math.pow((hora - 7) / 1.2, 2));
    const picoNoche = 0.4 * Math.exp(-Math.pow((hora - 20) / 1.5, 2));
    const ruido = (Math.random() - 0.5) * 0.05;
    return Number(Math.max(0.02, base + picoManana + picoNoche + ruido).toFixed(4));
  }

  iniciar(medidorIds = null) {
    if (this.activo) return;
    this.activo = true;
    if (medidorIds) {
      this.medidoresActivos = new Set(medidorIds);
    }
    this.timer = setInterval(() => this.tick(), this.intervaloMs);
    console.log(`[IoT] Medidor simulado iniciado (cada ${this.intervaloMs}ms)`);
  }

  pausar() {
    this.activo = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    console.log('[IoT] Medidor simulado pausado');
  }

  tick() {
    const medidores = this.db
      .prepare('SELECT * FROM medidores WHERE activo = 1')
      .all()
      .filter((m) => this.medidoresActivos.size === 0 || this.medidoresActivos.has(m.id));

    const hora = this.horaSimulada();
    for (const m of medidores) {
      this.generarLectura(m, hora);
    }
    this.minutoSimulado = (this.minutoSimulado + 30) % (24 * 60);
  }

  /**
   * Genera una lectura para un medidor (automática o manual).
   */
  generarLectura(medidor, hora = null) {
    if (typeof medidor === 'number') {
      medidor = this.db.prepare('SELECT * FROM medidores WHERE id = ?').get(medidor);
    }
    if (!medidor) throw new Error('Medidor no encontrado');

    const h = hora !== null ? hora : this.horaSimulada();
    let kwhGen = 0;
    let kwhCons = 0;

    if (medidor.tipo === 'generacion' || medidor.tipo === 'bidireccional') {
      kwhGen = this.calcularGeneracion(h, Number(medidor.capacidad_kwp) || 0);
    }
    if (medidor.tipo === 'consumo' || medidor.tipo === 'bidireccional') {
      kwhCons = this.calcularConsumo(h);
    }

    const timestamp = new Date().toISOString();
    const hashLectura = crypto
      .createHash('sha256')
      .update(`${medidor.id}|${timestamp}|${kwhGen}|${kwhCons}`)
      .digest('hex');

    const info = this.db
      .prepare(
        `INSERT INTO lecturas (medidor_id, timestamp, kwh_generado, kwh_consumido, hash_lectura, hora_simulada)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(medidor.id, timestamp, kwhGen, kwhCons, hashLectura, Math.floor(h));

    const lectura = {
      id: info.lastInsertRowid,
      medidor_id: medidor.id,
      timestamp,
      kwh_generado: kwhGen,
      kwh_consumido: kwhCons,
      hash_lectura: hashLectura,
      hora_simulada: Math.floor(h),
      excedente: Number((kwhGen - kwhCons).toFixed(4)),
    };

    if (typeof this.onLectura === 'function') {
      this.onLectura(lectura, medidor);
    }

    return lectura;
  }

  estado() {
    return {
      activo: this.activo,
      intervaloMs: this.intervaloMs,
      horaSimulada: this.horaSimulada().toFixed(2),
      minutoSimulado: this.minutoSimulado,
    };
  }
}

module.exports = MedidorSimulado;
