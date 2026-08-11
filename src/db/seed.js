/**
 * seed.js — Datos demo: 1 admin, 6 hogares, lecturas 24h, ofertas y bloques minados.
 * Uso: npm run seed
 * Multi-nodo: SEED_ALL=1 npm run seed  (siembra nodo1, copia lógica a 2 y 3)
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const { config } = require('../config');
const { resetDb, closeDb, ensureDataDir } = require('./database');
const Wallet = require('../blockchain/Wallet');
const Transaction = require('../blockchain/Transaction');
const Blockchain = require('../blockchain/Blockchain');
const SmartContract = require('../blockchain/SmartContract');
const Block = require('../blockchain/Block');
const MedidorSimulado = require('../iot/MedidorSimulado');

const HOGARES = [
  { nombre: 'Admin SolarChain', email: 'admin@solarchain.ec', password: 'Admin123*', rol: 'admin', direccion: 'Centro de Control, Quito', kwp: 0 },
  { nombre: 'Casa Los Pinos', email: 'casa1@solarchain.ec', password: 'Demo123*', rol: 'productor', direccion: 'Calle Los Pinos 12', kwp: 3 },
  { nombre: 'Casa El Sol', email: 'casa2@solarchain.ec', password: 'Demo123*', rol: 'productor', direccion: 'Av. Solar 45', kwp: 5 },
  { nombre: 'Casa Horizonte', email: 'casa3@solarchain.ec', password: 'Demo123*', rol: 'productor', direccion: 'Pasaje Horizonte 8', kwp: 8 },
  { nombre: 'Casa Jardines', email: 'casa4@solarchain.ec', password: 'Demo123*', rol: 'consumidor', direccion: 'Urb. Jardines 3', kwp: 0 },
  { nombre: 'Casa Mirador', email: 'casa5@solarchain.ec', password: 'Demo123*', rol: 'consumidor', direccion: 'Calle Mirador 21', kwp: 0 },
  { nombre: 'Casa Prosumer', email: 'casa6@solarchain.ec', password: 'Demo123*', rol: 'prosumidor', direccion: 'Av. Dual 77', kwp: 4 },
];

async function sembrarNodo(dbPath, nodeId) {
  console.log(`\n>>> Sembrando ${dbPath} (${nodeId})...`);
  ensureDataDir(dbPath);
  if (fs.existsSync(path.resolve(dbPath))) {
    try { fs.unlinkSync(path.resolve(dbPath)); } catch (_) {}
    try { fs.unlinkSync(path.resolve(dbPath) + '-wal'); } catch (_) {}
    try { fs.unlinkSync(path.resolve(dbPath) + '-shm'); } catch (_) {}
  }

  const db = resetDb(dbPath);
  const sc = new SmartContract(db);
  const bc = new Blockchain({ db, smartContract: sc, nodoId: nodeId });

  // Limpiar génesis vacío y recrear con admin real después
  // (el constructor ya creó génesis; lo dejamos y agregamos usuarios)

  const hashPwd = {};
  for (const h of HOGARES) {
    hashPwd[h.email] = await bcrypt.hash(h.password, 10);
  }

  const usuarios = [];
  for (const h of HOGARES) {
    const wallet = new Wallet({ saldoTokens: config.saldoInicialTokens });
    const info = db
      .prepare(
        `INSERT INTO usuarios (nombre, direccion_hogar, email, password_hash, rol, wallet_address, activo)
         VALUES (?, ?, ?, ?, ?, ?, 1)`
      )
      .run(h.nombre, h.direccion, h.email, hashPwd[h.email], h.rol, wallet.address);

    db.prepare(
      `INSERT INTO wallets (address, usuario_id, saldo_tokens, energia_disponible_kwh, clave_publica, clave_privada)
       VALUES (?, ?, ?, 0, ?, ?)`
    ).run(wallet.address, info.lastInsertRowid, config.saldoInicialTokens, wallet.clavePublica, wallet.clavePrivada);

    let tipo = 'consumo';
    if (h.rol === 'productor') tipo = 'generacion';
    if (h.rol === 'prosumidor') tipo = 'bidireccional';
    if (h.rol === 'admin') tipo = 'consumo';

    const med = db
      .prepare(
        `INSERT INTO medidores (usuario_id, serial, tipo, capacidad_kwp, activo)
         VALUES (?, ?, ?, ?, 1)`
      )
      .run(info.lastInsertRowid, `SEED-MED-${info.lastInsertRowid}`, tipo, h.kwp);

    usuarios.push({
      ...h,
      id: info.lastInsertRowid,
      wallet,
      medidorId: med.lastInsertRowid,
      address: wallet.address,
    });
  }

  // Actualizar génesis con admin (ya hay génesis; agregamos tx registro admin en pendientes y minamos)
  const admin = usuarios.find((u) => u.rol === 'admin');
  const txAdmin = new Transaction({
    tipo: 'REGISTRO_USUARIO',
    origenWallet: null,
    destinoWallet: admin.address,
    kwh: 0,
    tokens: 100,
    payload: { mensaje: 'Admin seed', email: admin.email },
    timestamp: '2026-01-01T00:01:00.000Z',
  });
  txAdmin.hash = txAdmin.calcularHash();
  txAdmin.firmar(admin.wallet.clavePrivada);

  // Simular 24h de lecturas (48 ticks de 30 min) para productores/prosumidor
  const sim = new MedidorSimulado({ db, onLectura: null });
  sim.minutoSimulado = 0;

  for (let tick = 0; tick < 48; tick++) {
    const hora = tick * 0.5;
    for (const u of usuarios) {
      if (u.rol === 'admin') continue;
      const med = db.prepare('SELECT * FROM medidores WHERE id = ?').get(u.medidorId);
      let kwhGen = 0;
      let kwhCons = 0;
      if (med.tipo === 'generacion' || med.tipo === 'bidireccional') {
        kwhGen = sim.calcularGeneracion(hora, med.capacidad_kwp);
      }
      if (med.tipo === 'consumo' || med.tipo === 'bidireccional') {
        kwhCons = sim.calcularConsumo(hora);
      }
      // Productores puros: consumo bajo residual
      if (med.tipo === 'generacion') kwhCons = Number((0.05 + Math.random() * 0.05).toFixed(4));

      const ts = new Date(Date.UTC(2026, 5, 1, Math.floor(hora), (hora % 1) * 60)).toISOString();
      const hashL = require('node:crypto')
        .createHash('sha256')
        .update(`${med.id}|${ts}|${kwhGen}|${kwhCons}`)
        .digest('hex');

      const ins = db
        .prepare(
          `INSERT INTO lecturas (medidor_id, timestamp, kwh_generado, kwh_consumido, hash_lectura, hora_simulada)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(med.id, ts, kwhGen, kwhCons, hashL, Math.floor(hora));

      const excedente = Number((kwhGen - kwhCons).toFixed(4));
      if (excedente > 0) {
        db.prepare(
          `UPDATE wallets SET energia_disponible_kwh = energia_disponible_kwh + ?,
             saldo_tokens = saldo_tokens + ?, actualizado_en = datetime('now') WHERE address = ?`
        ).run(excedente, excedente * config.tokensPorKwh, u.address);

        // Solo registramos txs de medición cada 6 ticks para no saturar
        if (tick % 6 === 0) {
          const txM = new Transaction({
            tipo: 'REGISTRO_MEDICION',
            origenWallet: u.address,
            destinoWallet: u.address,
            kwh: excedente,
            tokens: 0,
            payload: { lecturaId: Number(ins.lastInsertRowid), excedente, seed: true },
            timestamp: ts,
          });
          txM.hash = txM.calcularHash();
          txM.firmar(u.wallet.clavePrivada);
          bc.agregarTransaccion(txM, { origen: 'medidor' });

          const tokens = excedente * config.tokensPorKwh;
          const txE = new Transaction({
            tipo: 'EMISION_TOKENS',
            origenWallet: null,
            destinoWallet: u.address,
            kwh: excedente,
            tokens,
            payload: { lecturaId: Number(ins.lastInsertRowid), seed: true },
            timestamp: ts,
          });
          txE.hash = txE.calcularHash();
          txE.firmar(u.wallet.clavePrivada);
          bc.agregarTransaccion(txE, { origen: 'medidor', permitirEmision: true });
        }
      }
    }
    // Minar cada cierto número de pendientes
    if (bc.transaccionesPendientes.length >= 3) {
      bc.minarBloquePendiente(nodeId);
    }
  }

  // Vaciar pendientes restantes
  while (bc.transaccionesPendientes.length > 0) {
    bc.minarBloquePendiente(nodeId);
  }

  // Publicar 2 ofertas activas (casa1 y casa2)
  const casa1 = usuarios.find((u) => u.email === 'casa1@solarchain.ec');
  const casa2 = usuarios.find((u) => u.email === 'casa2@solarchain.ec');
  const casa4 = usuarios.find((u) => u.email === 'casa4@solarchain.ec');
  const casa5 = usuarios.find((u) => u.email === 'casa5@solarchain.ec');

  function crearOferta(vendedor, kwh, precio) {
    const w = db.prepare('SELECT * FROM wallets WHERE address = ?').get(vendedor.address);
    const disponible = Math.min(kwh, w.energia_disponible_kwh);
    if (disponible < 0.5) return null;
    const cant = Number(Math.min(disponible, kwh).toFixed(4));
    db.prepare(
      `UPDATE wallets SET energia_disponible_kwh = energia_disponible_kwh - ? WHERE address = ?`
    ).run(cant, vendedor.address);
    const of = db
      .prepare(
        `INSERT INTO ofertas (vendedor_wallet, kwh_ofertados, kwh_restantes, precio_token_kwh, estado)
         VALUES (?, ?, ?, ?, 'activa')`
      )
      .run(vendedor.address, cant, cant, precio);

    const tx = new Transaction({
      tipo: 'PUBLICAR_OFERTA',
      origenWallet: vendedor.address,
      kwh: cant,
      tokens: 0,
      payload: { ofertaId: of.lastInsertRowid, precio_token_kwh: precio, seed: true },
    });
    tx.hash = tx.calcularHash();
    tx.firmar(vendedor.wallet.clavePrivada);
    db.prepare('UPDATE ofertas SET tx_hash = ? WHERE id = ?').run(tx.hash, of.lastInsertRowid);
    bc.agregarTransaccion(tx, { ofertaYaReservada: true });
    return { ofertaId: of.lastInsertRowid, cant, precio, vendedor };
  }

  const of1 = crearOferta(casa1, 2.5, 1.2);
  const of2 = crearOferta(casa2, 3.0, 1.5);

  // Compras reales para llenar la cadena
  function comprar(comprador, ofertaId, kwh, precio, vendedor) {
    const costo = Number((kwh * precio).toFixed(8));
    const r = db.transaction(() => {
      db.prepare(
        `UPDATE wallets SET saldo_tokens = saldo_tokens - ?, energia_disponible_kwh = energia_disponible_kwh + ? WHERE address = ?`
      ).run(costo, kwh, comprador.address);
      db.prepare(
        `UPDATE wallets SET saldo_tokens = saldo_tokens + ? WHERE address = ?`
      ).run(costo, vendedor.address);
      const of = db.prepare('SELECT * FROM ofertas WHERE id = ?').get(ofertaId);
      const rest = Number((of.kwh_restantes - kwh).toFixed(4));
      db.prepare(`UPDATE ofertas SET kwh_restantes = ?, estado = ? WHERE id = ?`).run(
        rest,
        rest <= 0 ? 'agotada' : 'parcial',
        ofertaId
      );
      const tx = new Transaction({
        tipo: 'COMPRA_ENERGIA',
        origenWallet: vendedor.address,
        destinoWallet: comprador.address,
        kwh,
        tokens: costo,
        payload: { ofertaId, seed: true },
      });
      tx.hash = tx.calcularHash();
      tx.firmar(comprador.wallet.clavePrivada);
      return tx;
    })();
    bc.agregarTransaccion(r);
    return r;
  }

  if (of1) {
    comprar(casa4, of1.ofertaId, 1.0, of1.precio, casa1);
    comprar(casa5, of1.ofertaId, 0.8, of1.precio, casa1);
  }
  if (of2) {
    comprar(casa4, of2.ofertaId, 1.2, of2.precio, casa2);
  }

  // Más emisiones/registros para asegurar >= 5 bloques
  for (const u of [casa1, casa2, usuarios.find((x) => x.email === 'casa3@solarchain.ec')]) {
    const tx = new Transaction({
      tipo: 'REGISTRO_MEDICION',
      origenWallet: u.address,
      destinoWallet: u.address,
      kwh: 0.5,
      tokens: 0,
      payload: { seedExtra: true },
    });
    tx.hash = tx.calcularHash();
    tx.firmar(u.wallet.clavePrivada);
    db.prepare(
      `UPDATE wallets SET energia_disponible_kwh = energia_disponible_kwh + 0.5 WHERE address = ?`
    ).run(u.address);
    bc.agregarTransaccion(tx, { origen: 'medidor' });
  }

  while (bc.transaccionesPendientes.length > 0) {
    bc.minarBloquePendiente(nodeId);
  }

  // Asegurar al menos 5 bloques (génesis + 4)
  let guard = 0;
  while (bc.cadena.length < 6 && guard < 20) {
    guard++;
    const u = casa1;
    const tx = new Transaction({
      tipo: 'REGISTRO_MEDICION',
      origenWallet: u.address,
      destinoWallet: u.address,
      kwh: 0.1,
      tokens: 0,
      payload: { filler: guard },
    });
    tx.hash = tx.calcularHash();
    tx.firmar(u.wallet.clavePrivada);
    bc.agregarTransaccion(tx, { origen: 'medidor' });
    if (bc.transaccionesPendientes.length >= 1) {
      bc.minarBloquePendiente(nodeId);
    }
  }

  // Parámetros config
  const params = [
    ['dificultad', String(config.dificultad)],
    ['tokens_por_kwh', String(config.tokensPorKwh)],
    ['precio_min', String(config.precioMin)],
    ['precio_max', String(config.precioMax)],
    ['max_tx_por_bloque', String(config.maxTxPorBloque)],
    ['intervalo_bloque', String(config.intervaloBloque)],
  ];
  for (const [k, v] of params) {
    db.prepare(
      `INSERT INTO config_params (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor`
    ).run(k, v);
  }

  const validacion = bc.validarCadena();
  console.log(`  Usuarios: ${usuarios.length}`);
  console.log(`  Bloques: ${bc.cadena.length}`);
  console.log(`  Ofertas: ${db.prepare("SELECT COUNT(*) AS c FROM ofertas").get().c}`);
  console.log(`  Lecturas: ${db.prepare("SELECT COUNT(*) AS c FROM lecturas").get().c}`);
  console.log(`  Cadena válida: ${validacion.valida}`);

  closeDb();
  return { bloques: bc.cadena.length, valida: validacion.valida };
}

async function main() {
  const dataDir = path.resolve('./data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const nodos = [
    { path: './data/solarchain-nodo1.db', id: 'nodo1' },
  ];

  if (process.env.SEED_ALL === '1') {
    nodos.push(
      { path: './data/solarchain-nodo2.db', id: 'nodo2' },
      { path: './data/solarchain-nodo3.db', id: 'nodo3' }
    );
  }

  for (const n of nodos) {
    await sembrarNodo(n.path, n.id);
  }

  // Si solo sembramos nodo1, copiar DB a nodo2 y nodo3 para que arranquen alineados
  if (process.env.SEED_ALL !== '1') {
    const src = path.resolve('./data/solarchain-nodo1.db');
    for (const dest of ['./data/solarchain-nodo2.db', './data/solarchain-nodo3.db']) {
      const d = path.resolve(dest);
      fs.copyFileSync(src, d);
      console.log(`Copiado ${dest} desde nodo1`);
    }
  }

  console.log('\n✅ Seed completado.');
  console.log('Credenciales:');
  console.log('  admin@solarchain.ec / Admin123*');
  console.log('  casa1@solarchain.ec … casa6@solarchain.ec / Demo123*');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
