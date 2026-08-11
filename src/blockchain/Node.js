/**
 * Node — Nodo P2P de la red SolarChain.
 * Cada nodo tiene su Blockchain y su BD SQLite propias.
 */
const { config } = require('../config');

class Node {
  /**
   * @param {object} opts
   * @param {string} opts.id
   * @param {string} opts.nombre
   * @param {string} opts.url
   * @param {import('./Blockchain')} opts.blockchain
   * @param {import('better-sqlite3').Database} opts.db
   */
  constructor({ id, nombre, url, blockchain, db }) {
    this.id = id;
    this.nombre = nombre;
    this.url = url;
    this.blockchain = blockchain;
    this.db = db;
    this.pares = []; // [{id, nombre, url}]
  }

  registrarParLocal(par) {
    this.db
      .prepare(
        `INSERT INTO nodos (id, nombre, url, ultimo_sync, estado)
         VALUES (?, ?, ?, datetime('now'), 'activo')
         ON CONFLICT(id) DO UPDATE SET url=excluded.url, nombre=excluded.nombre, ultimo_sync=datetime('now'), estado='activo'`
      )
      .run(par.id, par.nombre, par.url);
    if (!this.pares.find((p) => p.url === par.url)) {
      this.pares.push(par);
    }
  }

  listarPares() {
    return this.db.prepare('SELECT * FROM nodos').all();
  }

  /** Difunde una transacción a todos los pares conocidos. */
  async difundirTransaccion(tx) {
    const pares = this.listarPares().filter((p) => p.url !== this.url);
    const body = JSON.stringify(tx.toJSON ? tx.toJSON() : tx);
    await Promise.allSettled(
      pares.map((p) =>
        fetch(`${p.url}/api/nodos/recibir-tx`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Node-Id': this.id },
          body,
        }).catch(() => null)
      )
    );
  }

  /** Difunde un bloque minado a los pares. */
  async difundirBloque(bloque) {
    const pares = this.listarPares().filter((p) => p.url !== this.url);
    const body = JSON.stringify(bloque.toJSON ? bloque.toJSON() : bloque);
    await Promise.allSettled(
      pares.map((p) =>
        fetch(`${p.url}/api/nodos/recibir-bloque`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Node-Id': this.id },
          body,
        }).catch(() => null)
      )
    );
  }

  /** Solicita la cadena de cada par y resuelve conflictos. */
  async sincronizar() {
    const pares = this.listarPares().filter((p) => p.url !== this.url);
    const resultados = [];
    for (const p of pares) {
      try {
        const res = await fetch(`${p.url}/api/nodos/cadena`);
        if (!res.ok) continue;
        const data = await res.json();
        const r = this.resolverConflictos(data.cadena || data);
        this.db
          .prepare(`UPDATE nodos SET ultimo_sync = datetime('now'), estado = 'sincronizado' WHERE id = ?`)
          .run(p.id);
        resultados.push({ par: p.id, ...r });
      } catch (e) {
        this.db
          .prepare(`UPDATE nodos SET estado = 'offline' WHERE id = ?`)
          .run(p.id);
        resultados.push({ par: p.id, error: e.message });
      }
    }
    return resultados;
  }

  /**
   * Consenso: si la cadena recibida es más larga y válida, reemplaza la propia.
   */
  resolverConflictos(nuevaCadena) {
    return this.blockchain.reemplazarCadena(nuevaCadena);
  }

  /** Registra este nodo en los pares configurados en .env */
  async registrarEnPares() {
    const urls = config.nodosPares || [];
    for (const url of urls) {
      try {
        const res = await fetch(`${url}/api/nodos/registrar`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: this.id,
            nombre: this.nombre,
            url: this.url,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.nodo) {
            this.registrarParLocal(data.nodo);
          } else {
            this.registrarParLocal({
              id: `remoto-${url}`,
              nombre: url,
              url,
            });
          }
          // También guardamos el par remoto
          this.registrarParLocal({
            id: data.yo?.id || `nodo-${url}`,
            nombre: data.yo?.nombre || url,
            url,
          });
        }
      } catch (_) {
        // Par aún no disponible; se reintentará
      }
    }
  }
}

module.exports = Node;
