-- Esquema SolarChain (SQLite)

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  direccion_hogar TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('productor','consumidor','prosumidor','admin')),
  wallet_address TEXT UNIQUE,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS wallets (
  address TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  saldo_tokens REAL NOT NULL DEFAULT 100,
  energia_disponible_kwh REAL NOT NULL DEFAULT 0,
  clave_publica TEXT NOT NULL,
  clave_privada TEXT NOT NULL,
  actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS medidores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  serial TEXT NOT NULL UNIQUE,
  tipo TEXT NOT NULL CHECK (tipo IN ('generacion','consumo','bidireccional')),
  capacidad_kwp REAL NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS lecturas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  medidor_id INTEGER NOT NULL REFERENCES medidores(id),
  timestamp TEXT NOT NULL,
  kwh_generado REAL NOT NULL DEFAULT 0,
  kwh_consumido REAL NOT NULL DEFAULT 0,
  hash_lectura TEXT NOT NULL,
  tx_hash TEXT,
  hora_simulada INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ofertas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vendedor_wallet TEXT NOT NULL REFERENCES wallets(address),
  kwh_ofertados REAL NOT NULL,
  kwh_restantes REAL NOT NULL,
  precio_token_kwh REAL NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('activa','parcial','agotada','cancelada')),
  creada_en TEXT NOT NULL DEFAULT (datetime('now')),
  tx_hash TEXT
);

CREATE TABLE IF NOT EXISTS transacciones (
  hash TEXT PRIMARY KEY,
  tipo TEXT NOT NULL,
  origen_wallet TEXT,
  destino_wallet TEXT,
  kwh REAL DEFAULT 0,
  tokens REAL DEFAULT 0,
  payload_json TEXT,
  timestamp TEXT NOT NULL,
  firma TEXT,
  bloque_indice INTEGER,
  estado TEXT NOT NULL DEFAULT 'pendiente',
  qr_data_url TEXT
);

CREATE TABLE IF NOT EXISTS bloques (
  indice INTEGER PRIMARY KEY,
  timestamp TEXT NOT NULL,
  hash_previo TEXT NOT NULL,
  merkle_root TEXT NOT NULL,
  nonce INTEGER NOT NULL,
  dificultad INTEGER NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  transacciones_json TEXT NOT NULL,
  minado_por_nodo TEXT
);

CREATE TABLE IF NOT EXISTS nodos (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  ultimo_sync TEXT,
  estado TEXT NOT NULL DEFAULT 'activo'
);

CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER,
  accion TEXT NOT NULL,
  detalle TEXT,
  timestamp TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS config_params (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cadena_backup (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  bloques_json TEXT NOT NULL,
  transacciones_json TEXT NOT NULL,
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS pending_txs (
  hash TEXT PRIMARY KEY,
  tx_json TEXT NOT NULL,
  creada_en TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tx_bloque ON transacciones(bloque_indice);
CREATE INDEX IF NOT EXISTS idx_lecturas_medidor ON lecturas(medidor_id);
CREATE INDEX IF NOT EXISTS idx_ofertas_estado ON ofertas(estado);
CREATE INDEX IF NOT EXISTS idx_usuarios_email ON usuarios(email);
