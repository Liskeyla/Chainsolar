# SolarChain — Microred de Energía entre Vecinos

Plataforma web que simula un **mercado descentralizado peer-to-peer** de energía solar excedente entre hogares de un mismo vecindario, respaldado por una **blockchain propia** implementada desde cero (sin librerías de blockchain externas).

Token: **EGT** (Energy Grid Token) — 1 EGT por cada 1 kWh de excedente medido.

---

## Requisitos

- Node.js **18–22** (recomendado 20 o 22 LTS). En Node 24+ `better-sqlite3` puede exigir compilar con Python/Build Tools.
- npm
- En Windows, si falla el install nativo, usa un Node LTS portable (p. ej. 22.x).

## Instalación

```bash
cd solarchain
npm install
cp .env.example .env   # en Windows: copy .env.example .env
npm run seed
npm run start-all
```

Abrir: [http://localhost:3001](http://localhost:3001)

## Despliegue en Vercel (solo frontend)

El backend (Express + SQLite + nodos) **no corre en Vercel**. El sitio público muestra la UI en **modo demostración** con datos simulados (`public/js/mock-api.js`).

1. Entra a [vercel.com](https://vercel.com) → **Add New Project** → importa `Liskeyla/Chainsolar`.
2. Configuración:
   - **Framework Preset:** Other
   - **Root Directory:** `.` (raíz del repo)
   - **Build Command:** dejar vacío (usa `vercel.json`)
   - **Output Directory:** `public`
3. Deploy. La URL `*.vercel.app` activa el mock automáticamente.
4. Prueba con `casa1@solarchain.ec` / `Demo123*` o `admin@solarchain.ec` / `Admin123*`.

Para forzar demo en local: abre `http://localhost:3001/index.html?demo=1` (con el backend apagado no aplica; el mock solo intercepta si no hay API o si estás en Vercel / `sc_demo=1`).

> **Nota:** la blockchain real, el minado PoW y los 3 nodos siguen siendo locales: `npm run seed && npm run start-all`.

| Script | Descripción |
|--------|-------------|
| `npm run node1` | Nodo 1 · puerto 3001 · `solarchain-nodo1.db` |
| `npm run node2` | Nodo 2 · puerto 3002 |
| `npm run node3` | Nodo 3 · puerto 3003 |
| `npm run start-all` | Los 3 nodos con `concurrently` |
| `npm run seed` | Siembra nodo1 y copia la BD a nodo2/nodo3 |

## Credenciales de prueba

| Email | Contraseña | Rol |
|-------|------------|-----|
| `admin@solarchain.ec` | `Admin123*` | admin |
| `casa1@solarchain.ec` | `Demo123*` | productor (3 kWp) |
| `casa2@solarchain.ec` | `Demo123*` | productor (5 kWp) |
| `casa3@solarchain.ec` | `Demo123*` | productor (8 kWp) |
| `casa4@solarchain.ec` | `Demo123*` | consumidor |
| `casa5@solarchain.ec` | `Demo123*` | consumidor |
| `casa6@solarchain.ec` | `Demo123*` | prosumidor (4 kWp) |

---

## Arquitectura (ASCII)

```
                    ┌─────────────────────────────────────┐
                    │         Frontend (HTML/CSS/JS)       │
                    │  dashboard · mercado · medidor ·     │
                    │  explorador · verificar · admin      │
                    └─────────────────┬───────────────────┘
                                      │ HTTP / SSE
          ┌───────────────────────────┼───────────────────────────┐
          │                           │                           │
   ┌──────▼──────┐             ┌──────▼──────┐             ┌──────▼──────┐
   │   NODO 1    │◄─── P2P ───►│   NODO 2    │◄─── P2P ───►│   NODO 3    │
   │  :3001      │             │  :3002      │             │  :3003      │
   │ Blockchain  │             │ Blockchain  │             │ Blockchain  │
   │ SQLite #1   │             │ SQLite #2   │             │ SQLite #3   │
   │ SmartContract│            │ SmartContract│            │ SmartContract│
   │ MedidorIoT  │             │             │             │             │
   └─────────────┘             └─────────────┘             └─────────────┘

   Consenso: cadena más larga válida (reemplazarCadena)
   Minado: PoW SHA-256 · dificultad configurable (default 3)
```

---

## Contrato inteligente — reglas R1–R8

| Código | Descripción |
|--------|-------------|
| **R1_ENERGIA_DISPONIBLE** | No se puede ofertar más kWh que la energía neta disponible (generada − consumida − comprometida − vendida). |
| **R2_OFERTA_VIGENTE** | La oferta debe existir, estar `activa`/`parcial` y tener `kwh_restantes` suficientes. |
| **R3_SALDO_SUFICIENTE** | El comprador debe tener EGT ≥ kWh × precio. |
| **R4_TRANSFERENCIA_ATOMICA** | Débito/abono de tokens y kWh en una sola transacción SQL con rollback total si falla. |
| **R5_NO_AUTOCOMPRA** | `origenWallet !== destinoWallet`. |
| **R6_PRECIO_REGULADO** | Precio entre `PRECIO_MIN` y `PRECIO_MAX` (admin). |
| **R7_IDENTIDAD_VALIDA** | Wallet existente, usuario activo y firma HMAC válida. |
| **R8_CANTIDAD_POSITIVA** | `kwh > 0` y `tokens >= 0`. |

Cada compra guarda el array `reglasEvaluadas` (✔/✘) para mostrarlo en la UI.

---

## Endpoints API

### Auth
| Método | Ruta | Auth | Descripción |
|--------|------|------|-------------|
| POST | `/api/auth/registro` | No | Registro + wallet (100 EGT) |
| POST | `/api/auth/login` | No | Login JWT 8h |
| GET | `/api/auth/me` | Sí | Usuario actual |

### Usuarios
| Método | Ruta | Auth | Descripción |
|--------|------|------|-------------|
| GET | `/api/usuarios/kpis` | Sí | KPIs dashboard |
| GET | `/api/usuarios/historial-energia` | Sí | Serie gen/consumo |
| GET | `/api/usuarios/mis-transacciones` | Sí | Últimas 10 TX |

### Medidores IoT
| Método | Ruta | Auth | Descripción |
|--------|------|------|-------------|
| GET | `/api/medidores/estado` | Sí | Estado simulador |
| POST | `/api/medidores/iniciar` | Sí | Iniciar ticks |
| POST | `/api/medidores/pausar` | Sí | Pausar |
| POST | `/api/medidores/lectura-manual` | Sí | Lectura demo |
| GET | `/api/medidores/lecturas` | Sí | Histórico |

### Mercado
| Método | Ruta | Auth / Rol | Descripción |
|--------|------|------------|-------------|
| GET | `/api/mercado/ofertas` | Sí | Ofertas activas |
| GET | `/api/mercado/mis-ofertas` | Sí | Mis ofertas |
| GET | `/api/mercado/energia-disponible` | Sí | Energía neta R1 |
| POST | `/api/mercado/ofertas` | productor/prosumidor | Publicar |
| POST | `/api/mercado/comprar` | consumidor/prosumidor | Comprar + reglas |
| POST | `/api/mercado/ofertas/:id/cancelar` | productor/prosumidor | Cancelar |

### Blockchain
| Método | Ruta | Auth | Descripción |
|--------|------|------|-------------|
| GET | `/api/blockchain/estado` | No | Altura, validez |
| GET | `/api/blockchain/cadena` | No | Cadena completa |
| GET | `/api/blockchain/validar` | No | validarCadena() |
| GET | `/api/blockchain/bloque/:indice` | No | Detalle bloque |
| GET | `/api/blockchain/transaccion/:hash` | No | Verificador QR |
| GET | `/api/blockchain/buscar?q=` | No | Buscador |
| POST | `/api/blockchain/minar` | Sí | Minar manual |
| GET | `/api/events` | No | Server-Sent Events |

### Nodos P2P
| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/api/nodos/cadena` | Cadena del nodo |
| GET | `/api/nodos/estado` | Estado + pares |
| POST | `/api/nodos/registrar` | Registrar par |
| POST | `/api/nodos/recibir-tx` | Difusión TX |
| POST | `/api/nodos/recibir-bloque` | Difusión bloque |
| POST | `/api/nodos/sincronizar` | Consenso |

### Admin
| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/api/admin/usuarios` | Listar usuarios |
| PATCH | `/api/admin/usuarios/:id` | Rol / activo |
| GET/PUT | `/api/admin/parametros` | Config contrato |
| GET | `/api/admin/indicadores` | Métricas red |
| GET | `/api/admin/nodos` | Estado 3 nodos |
| POST | `/api/admin/lab/alterar-tx` | Alterar TX en SQLite |
| POST | `/api/admin/lab/alterar-hash-previo` | Romper encadenamiento |
| POST | `/api/admin/lab/restaurar` | Restaurar backup |
| POST | `/api/admin/lab/respaldar` | Crear backup |

---

## Guion de demostración (10 minutos)

1. **Arranque** — `npm run seed && npm run start-all`. Abrir http://localhost:3001.
2. **Login** — Entrar como `casa1@solarchain.ec` / `Demo123*`. Ver KPIs y cadena válida (punto verde).
3. **Medidor** — Ir a Medidor IoT → **Iniciar** o **Generar lectura manual**. Observar REGISTRO_MEDICION + EMISION_TOKENS (saldo EGT sube con excedente).
4. **Oferta** — Mercado → Vender. Ver energía disponible. Publicar oferta (p. ej. 1 kWh a 1.2 EGT). Si se supera el disponible, R1 bloquea el botón.
5. **Compra** — Logout → login `casa4@solarchain.ec`. Mercado → Comprar → elegir oferta → confirmar. Ver panel de reglas R1–R8 (todas ✔) y **Descargar QR**.
6. **Minado** — Esperar ~30 s o acumular ≥3 TX; en consola aparece el bloque minado. Diffusión a nodos 2 y 3.
7. **QR / Verificar** — Abrir el enlace del QR o `/verificar.html?tx=…`. Sello verde: *TRANSACCIÓN VÁLIDA — INTEGRIDAD CONFIRMADA*.
8. **Explorador** — Cadena horizontal, clic en un bloque, botón **VALIDAR INTEGRIDAD**.
9. **Alteración (rúbrica)** — Login admin → Laboratorio de Integridad:
   - Crear respaldo.
   - **Alterar transacción** (cambiar kWh a 999 sin recalcular hash).
   - Ver comparación hash almacenado vs recalculado, cascada de bloques inválidos.
   - Explorador en rojo; verificador QR de TX posteriores en sello rojo.
10. **Restaurar** — Botón **Restaurar cadena original** → cadena válida de nuevo.

### Demo multi-nodo

- Minar en nodo 1 (actividad + espera).
- Admin → Estado de nodos: altura y **mismo último hash** en 3001/3002/3003.

---

## Estructura del proyecto

```
solarchain/
├── package.json
├── .env.example
├── README.md
├── src/
│   ├── server.js
│   ├── config.js
│   ├── db/  database.js · schema.sql · seed.js
│   ├── blockchain/  Transaction · Block · Blockchain · Wallet · Node · SmartContract
│   ├── iot/MedidorSimulado.js
│   ├── routes/  auth · usuarios · medidores · mercado · blockchain · nodos · admin
│   ├── middleware/  auth · roles
│   └── services/  mercado · balance
└── public/  HTML + css/estilos.css + js/*
```

## Notas técnicas

- Hash: SHA-256 nativo (`node:crypto`). Firma simulada: HMAC-SHA256.
- Merkle tree real (duplicar última hoja si impar).
- PoW: nonce hasta `dificultad` ceros iniciales.
- Tokens solo por emisión ligada a lectura de medidor (admin no puede acuñar).
- Contraseñas: bcryptjs 10 rondas. SQL parametrizado. Wallets en transacciones atómicas.
