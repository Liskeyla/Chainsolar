/**
 * SolarChain — Servidor Express por nodo.
 * Arranque: npm run node1 | node2 | node3 | start-all
 */
require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');

const { config, cargarDesdeDb } = require('./config');
const { getDb, registrarAuditoria } = require('./db/database');
const Blockchain = require('./blockchain/Blockchain');
const SmartContract = require('./blockchain/SmartContract');
const Node = require('./blockchain/Node');
const MedidorSimulado = require('./iot/MedidorSimulado');
const { procesarLectura } = require('./services/mercado.service');

const authRoutes = require('./routes/auth.routes');
const usuariosRoutes = require('./routes/usuarios.routes');
const medidoresRoutes = require('./routes/medidores.routes');
const mercadoRoutes = require('./routes/mercado.routes');
const blockchainRoutes = require('./routes/blockchain.routes');
const nodosRoutes = require('./routes/nodos.routes');
const adminRoutes = require('./routes/admin.routes');

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

// --- Inicialización núcleo ---
const db = getDb(config.dbPath);
cargarDesdeDb(db);

const smartContract = new SmartContract(db);
const blockchain = new Blockchain({ db, smartContract, nodoId: config.nodeId });
const nodeUrl = `http://localhost:${config.port}`;
const node = new Node({
  id: config.nodeId,
  nombre: config.nodeName,
  url: nodeUrl,
  blockchain,
  db,
});

// Registrarse a sí mismo
node.registrarParLocal({ id: node.id, nombre: node.nombre, url: node.url });

const medidor = new MedidorSimulado({
  db,
  intervaloMs: config.intervaloMedidorMs,
  onLectura: (lectura, med) => {
    procesarLectura({ lectura, medidor: med, blockchain, node }).catch((e) =>
      console.error('[IoT] Error procesando lectura:', e.message)
    );
  },
});

// SSE clientes
const sseClients = new Set();
function broadcastEvent(tipo, data) {
  const payload = `event: ${tipo}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch (_) {}
  }
}

app.locals.db = db;
app.locals.blockchain = blockchain;
app.locals.smartContract = smartContract;
app.locals.node = node;
app.locals.medidor = medidor;
app.locals.broadcastEvent = broadcastEvent;

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    nodo: node.id,
    puerto: config.port,
    altura: blockchain.cadena.length,
  });
});

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: hello\ndata: ${JSON.stringify({ nodo: node.id })}\n\n`);
  sseClients.add(res);
  req.on('close', () => sseClients.delete(res));
});

app.use('/api/auth', authRoutes);
app.use('/api/usuarios', usuariosRoutes);
app.use('/api/medidores', medidoresRoutes);
app.use('/api/mercado', mercadoRoutes);
app.use('/api/blockchain', blockchainRoutes);
app.use('/api/nodos', nodosRoutes);
app.use('/api/admin', adminRoutes);

// Scheduler de minado automático
let ultimoMinado = Date.now();
setInterval(async () => {
  try {
    cargarDesdeDb(db);
    blockchain.dificultad = config.dificultad;
    const pendientes = blockchain.transaccionesPendientes.length;
    const porCantidad = pendientes >= config.maxTxPorBloque;
    const porTiempo =
      pendientes >= 1 && Date.now() - ultimoMinado >= config.intervaloBloque;
    if (porCantidad || porTiempo) {
      const bloque = blockchain.minarBloquePendiente(node.id);
      if (bloque) {
        ultimoMinado = Date.now();
        registrarAuditoria(null, 'MINADO_AUTO', {
          indice: bloque.indice,
          hash: bloque.hash,
          txs: bloque.transacciones.length,
        });
        await node.difundirBloque(bloque);
        broadcastEvent('bloque', bloque.toJSON());
      }
    }
  } catch (e) {
    console.error('[Scheduler] Error:', e.message);
  }
}, 3000);

// Registro en pares + sync periódico
setTimeout(() => {
  node.registrarEnPares().then(() => node.sincronizar()).catch(() => {});
}, 2000);

setInterval(() => {
  node.registrarEnPares().then(() => node.sincronizar()).catch(() => {});
}, 15000);

app.listen(config.port, () => {
  console.log('================================================');
  console.log(`  SolarChain — ${node.nombre} (${node.id})`);
  console.log(`  http://localhost:${config.port}`);
  console.log(`  BD: ${config.dbPath}`);
  console.log(`  Bloques: ${blockchain.cadena.length}`);
  console.log('================================================');
});

module.exports = app;
