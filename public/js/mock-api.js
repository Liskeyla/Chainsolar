/**
 * Mock API — modo demostración para Vercel (solo frontend, sin backend).
 * Se activa automáticamente en *.vercel.app o con ?demo=1 / localStorage sc_demo=1
 */
(function () {
  const USERS = {
    'admin@solarchain.ec': {
      id: 1,
      nombre: 'Admin SolarChain',
      email: 'admin@solarchain.ec',
      password: 'Admin123*',
      rol: 'admin',
      wallet_address: '0xadmin00000000000000000000000000000001',
      direccion_hogar: 'Centro de Control, Quito',
    },
    'casa1@solarchain.ec': {
      id: 2,
      nombre: 'Casa Los Pinos',
      email: 'casa1@solarchain.ec',
      password: 'Demo123*',
      rol: 'productor',
      wallet_address: '0xcasa100000000000000000000000000000002',
      direccion_hogar: 'Calle Los Pinos 12',
    },
    'casa2@solarchain.ec': {
      id: 3,
      nombre: 'Casa El Sol',
      email: 'casa2@solarchain.ec',
      password: 'Demo123*',
      rol: 'productor',
      wallet_address: '0xcasa200000000000000000000000000000003',
      direccion_hogar: 'Av. Solar 45',
    },
    'casa3@solarchain.ec': {
      id: 4,
      nombre: 'Casa Horizonte',
      email: 'casa3@solarchain.ec',
      password: 'Demo123*',
      rol: 'productor',
      wallet_address: '0xcasa300000000000000000000000000000004',
      direccion_hogar: 'Pasaje Horizonte 8',
    },
    'casa4@solarchain.ec': {
      id: 5,
      nombre: 'Casa Jardines',
      email: 'casa4@solarchain.ec',
      password: 'Demo123*',
      rol: 'consumidor',
      wallet_address: '0xcasa400000000000000000000000000000005',
      direccion_hogar: 'Urb. Jardines 3',
    },
    'casa5@solarchain.ec': {
      id: 6,
      nombre: 'Casa Mirador',
      email: 'casa5@solarchain.ec',
      password: 'Demo123*',
      rol: 'consumidor',
      wallet_address: '0xcasa500000000000000000000000000000006',
      direccion_hogar: 'Calle Mirador 21',
    },
    'casa6@solarchain.ec': {
      id: 7,
      nombre: 'Casa Prosumer',
      email: 'casa6@solarchain.ec',
      password: 'Demo123*',
      rol: 'prosumidor',
      wallet_address: '0xcasa600000000000000000000000000000007',
      direccion_hogar: 'Av. Dual 77',
    },
  };

  function hashFake(s) {
    let h = 0;
    const str = String(s);
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return (h.toString(16) + '0'.repeat(64)).slice(0, 64);
  }

  function qrUrl(txHash) {
    const url = `${location.origin}/verificar.html?tx=${txHash}`;
    return `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(url)}`;
  }

  function buildCadena() {
    const txs0 = [
      {
        tipo: 'REGISTRO_USUARIO',
        origenWallet: null,
        destinoWallet: USERS['admin@solarchain.ec'].wallet_address,
        kwh: 0,
        tokens: 100,
        payload: { mensaje: 'Génesis demo' },
        timestamp: '2026-01-01T00:00:00.000Z',
        hash: hashFake('genesis'),
        firma: 'demo',
      },
    ];
    const cadena = [];
    let prev = '0'.repeat(64);
    for (let i = 0; i < 6; i++) {
      const txs =
        i === 0
          ? txs0
          : [
              {
                tipo: i % 2 ? 'EMISION_TOKENS' : 'COMPRA_ENERGIA',
                origenWallet: USERS['casa1@solarchain.ec'].wallet_address,
                destinoWallet: USERS['casa4@solarchain.ec'].wallet_address,
                kwh: 0.5 + i * 0.1,
                tokens: 0.6 + i * 0.1,
                payload: { demo: true },
                timestamp: new Date(Date.UTC(2026, 5, 1, 8 + i)).toISOString(),
                hash: hashFake('tx-' + i),
                firma: 'demo',
              },
              {
                tipo: 'REGISTRO_MEDICION',
                origenWallet: USERS['casa2@solarchain.ec'].wallet_address,
                destinoWallet: USERS['casa2@solarchain.ec'].wallet_address,
                kwh: 1.2,
                tokens: 0,
                payload: { excedente: 1.2 },
                timestamp: new Date(Date.UTC(2026, 5, 1, 8 + i, 30)).toISOString(),
                hash: hashFake('med-' + i),
                firma: 'demo',
              },
            ];
      const hash = '000' + hashFake('block-' + i).slice(3);
      cadena.push({
        indice: i,
        timestamp: new Date(Date.UTC(2026, 5, 1, 8 + i)).toISOString(),
        transacciones: txs,
        hashPrevio: prev,
        nonce: 1000 + i * 17,
        dificultad: 3,
        merkleRoot: hashFake('merkle-' + i),
        hash,
        minadoPorNodo: i % 3 === 0 ? 'nodo1' : i % 3 === 1 ? 'nodo2' : 'nodo3',
      });
      prev = hash;
    }
    return cadena;
  }

  const state = {
    cadena: buildCadena(),
    valida: true,
    bloquesInvalidos: [],
    ofertas: [
      {
        id: 1,
        vendedor_wallet: USERS['casa1@solarchain.ec'].wallet_address,
        vendedor_nombre: 'Casa Los Pinos',
        direccion_hogar: 'Calle Los Pinos 12',
        kwh_ofertados: 2.5,
        kwh_restantes: 1.5,
        precio_token_kwh: 1.2,
        estado: 'parcial',
      },
      {
        id: 2,
        vendedor_wallet: USERS['casa2@solarchain.ec'].wallet_address,
        vendedor_nombre: 'Casa El Sol',
        direccion_hogar: 'Av. Solar 45',
        kwh_ofertados: 3,
        kwh_restantes: 3,
        precio_token_kwh: 1.5,
        estado: 'activa',
      },
    ],
    misOfertas: [],
    lecturas: [],
    medidorActivo: false,
    horaSim: 10,
    parametros: {
      dificultad: 3,
      tokens_por_kwh: 1,
      precio_min: 0.5,
      precio_max: 5,
      max_tx_por_bloque: 3,
      intervalo_bloque: 30000,
      recompensa_nodo: 0.1,
    },
  };

  for (let h = 6; h <= 18; h++) {
    state.lecturas.unshift({
      id: h,
      medidor_id: 1,
      timestamp: new Date().toISOString(),
      kwh_generado: Number((Math.sin(((h - 6) / 12) * Math.PI) * 1.5).toFixed(4)),
      kwh_consumido: Number((0.2 + Math.random() * 0.15).toFixed(4)),
      hash_lectura: hashFake('lec-' + h),
      tx_hash: hashFake('txlec-' + h),
      hora_simulada: h,
    });
  }

  function currentUser() {
    try {
      return JSON.parse(localStorage.getItem('sc_usuario') || 'null');
    } catch {
      return null;
    }
  }

  function ok(data) {
    return { ok: true, data };
  }
  function fail(msg, status, extra) {
    const err = new Error(msg);
    err.status = status || 400;
    err.data = { error: msg, ...(extra || {}) };
    throw err;
  }

  function reglasCompra(okAll = true) {
    return [
      { cumple: true, codigo: 'R8_CANTIDAD_POSITIVA', mensaje: 'Cantidades válidas' },
      { cumple: true, codigo: 'R2_OFERTA_VIGENTE', mensaje: 'Oferta vigente' },
      { cumple: true, codigo: 'R5_NO_AUTOCOMPRA', mensaje: 'Comprador ≠ vendedor' },
      { cumple: true, codigo: 'R6_PRECIO_REGULADO', mensaje: 'Precio dentro del rango' },
      { cumple: true, codigo: 'R1_ENERGIA_DISPONIBLE', mensaje: 'Energía de oferta suficiente' },
      { cumple: okAll, codigo: 'R3_SALDO_SUFICIENTE', mensaje: okAll ? 'Saldo suficiente' : 'Saldo insuficiente' },
      { cumple: true, codigo: 'R7_IDENTIDAD_VALIDA', mensaje: 'Identidades válidas' },
      {
        cumple: okAll,
        codigo: 'R4_TRANSFERENCIA_ATOMICA',
        mensaje: okAll ? 'Transferencia atómica ejecutada' : 'Rollback',
      },
    ];
  }

  async function handle(path, method, body) {
    const m = method.toUpperCase();
    const u = currentUser();
    const q = path.includes('?') ? path.split('?')[1] : '';
    const base = path.split('?')[0];
    const params = new URLSearchParams(q);

    // Auth
    if (base === '/api/auth/login' && m === 'POST') {
      const user = USERS[String(body.email || '').toLowerCase()];
      if (!user || user.password !== body.password) fail('Credenciales inválidas', 401);
      const { password, ...safe } = user;
      return { token: 'demo-jwt-' + user.id, usuario: safe };
    }
    if (base === '/api/auth/registro' && m === 'POST') {
      const email = String(body.email || '').toLowerCase();
      if (USERS[email]) fail('Email ya registrado', 409);
      const nuevo = {
        id: 100 + Object.keys(USERS).length,
        nombre: body.nombre,
        email,
        rol: body.rol,
        wallet_address: '0x' + hashFake(email).slice(0, 40),
        direccion_hogar: body.direccion_hogar,
      };
      USERS[email] = { ...nuevo, password: body.password };
      return { mensaje: 'Registro exitoso', token: 'demo-jwt-' + nuevo.id, usuario: nuevo };
    }
    if (base === '/api/auth/me' && m === 'GET') {
      if (!u) fail('Token requerido', 401);
      return { usuario: u, wallet: { address: u.wallet_address, saldo_tokens: 120, energia_disponible_kwh: 4.5 } };
    }

    // Usuarios
    if (base === '/api/usuarios/kpis') {
      return {
        wallet: u?.wallet_address,
        saldoTokens: 128.5,
        energiaDisponible: 4.25,
        kwhGeneradosHoy: 6.8,
        kwhConsumidosHoy: 2.1,
        excedenteDisponible: 4.25,
        energiaComprada: 1.2,
        energiaVendida: 2.5,
        tokensGanados: 45.2,
        tokensGastados: 8.4,
        origenEnergia: { propia: 5.5, comprada: 1.2 },
      };
    }
    if (base === '/api/usuarios/historial-energia') {
      return [...state.lecturas].reverse().map((l) => ({
        timestamp: l.timestamp,
        kwh_generado: l.kwh_generado,
        kwh_consumido: l.kwh_consumido,
        hora_simulada: l.hora_simulada,
      }));
    }
    if (base === '/api/usuarios/mis-transacciones') {
      const txs = [];
      state.cadena.forEach((b) =>
        b.transacciones.forEach((t) => {
          txs.push({
            hash: t.hash,
            tipo: t.tipo,
            kwh: t.kwh,
            tokens: t.tokens,
            estado: 'confirmada',
            timestamp: t.timestamp,
            origen_wallet: t.origenWallet,
            destino_wallet: t.destinoWallet,
            qr_data_url: qrUrl(t.hash),
          });
        })
      );
      return txs.slice(0, 10);
    }

    // Medidores
    if (base === '/api/medidores/estado') {
      return {
        simulador: {
          activo: state.medidorActivo,
          intervaloMs: 10000,
          horaSimulada: state.horaSim,
          minutoSimulado: state.horaSim * 60,
        },
        medidores: [
          {
            id: 1,
            serial: 'DEMO-MED-1',
            tipo: u?.rol === 'consumidor' ? 'consumo' : 'bidireccional',
            capacidad_kwp: 5,
            activo: 1,
          },
        ],
      };
    }
    if (base === '/api/medidores/iniciar' && m === 'POST') {
      state.medidorActivo = true;
      return { mensaje: 'Medidor iniciado', estado: { activo: true, horaSimulada: state.horaSim } };
    }
    if (base === '/api/medidores/pausar' && m === 'POST') {
      state.medidorActivo = false;
      return { mensaje: 'Medidor pausado', estado: { activo: false, horaSimulada: state.horaSim } };
    }
    if (base === '/api/medidores/lectura-manual' && m === 'POST') {
      state.horaSim = (state.horaSim + 0.5) % 24;
      const gen = state.horaSim >= 6 && state.horaSim < 19 ? Number((Math.random() * 1.2 + 0.3).toFixed(4)) : 0;
      const cons = Number((0.15 + Math.random() * 0.2).toFixed(4));
      const lec = {
        id: Date.now(),
        medidor_id: 1,
        timestamp: new Date().toISOString(),
        kwh_generado: gen,
        kwh_consumido: cons,
        hash_lectura: hashFake('manual-' + Date.now()),
        tx_hash: hashFake('txm-' + Date.now()),
        hora_simulada: Math.floor(state.horaSim),
      };
      state.lecturas.unshift(lec);
      return { lectura: lec, lecturas: state.lecturas.slice(0, 20) };
    }
    if (base === '/api/medidores/lecturas') return state.lecturas.slice(0, 50);

    // Mercado
    if (base === '/api/mercado/ofertas') {
      return state.ofertas.filter((o) => o.vendedor_wallet !== u?.wallet_address);
    }
    if (base === '/api/mercado/mis-ofertas') {
      return state.ofertas.filter((o) => o.vendedor_wallet === u?.wallet_address);
    }
    if (base === '/api/mercado/energia-disponible') {
      return { disponible: 4.25, detalle: { generado: 12, consumido: 5, wallet: 4.25 } };
    }
    if (base === '/api/mercado/ofertas' && m === 'POST') {
      const id = state.ofertas.length + 10;
      const of = {
        id,
        vendedor_wallet: u.wallet_address,
        vendedor_nombre: u.nombre,
        direccion_hogar: u.direccion_hogar,
        kwh_ofertados: Number(body.kwh),
        kwh_restantes: Number(body.kwh),
        precio_token_kwh: Number(body.precio_token_kwh),
        estado: 'activa',
      };
      state.ofertas.unshift(of);
      const txHash = hashFake('oferta-' + id);
      return {
        ofertaId: id,
        transaccion: { hash: txHash, tipo: 'PUBLICAR_OFERTA' },
        reglasEvaluadas: [
          { cumple: true, codigo: 'R1_ENERGIA_DISPONIBLE', mensaje: 'Energía suficiente' },
          { cumple: true, codigo: 'R6_PRECIO_REGULADO', mensaje: 'Precio OK' },
        ],
        qr: qrUrl(txHash),
      };
    }
    if (base === '/api/mercado/comprar' && m === 'POST') {
      const of = state.ofertas.find((o) => o.id === Number(body.ofertaId));
      if (!of) fail('Oferta no encontrada');
      const kwh = Number(body.kwh);
      const costo = Number((kwh * of.precio_token_kwh).toFixed(4));
      of.kwh_restantes = Number((of.kwh_restantes - kwh).toFixed(4));
      of.estado = of.kwh_restantes <= 0 ? 'agotada' : 'parcial';
      const txHash = hashFake('compra-' + Date.now());
      const tx = {
        tipo: 'COMPRA_ENERGIA',
        origenWallet: of.vendedor_wallet,
        destinoWallet: u.wallet_address,
        kwh,
        tokens: costo,
        hash: txHash,
        firma: 'demo',
        timestamp: new Date().toISOString(),
        payload: { ofertaId: of.id },
      };
      const last = state.cadena[state.cadena.length - 1];
      last.transacciones.push(tx);
      return {
        ejecutado: true,
        transaccion: tx,
        reglasEvaluadas: reglasCompra(true),
        qr: qrUrl(txHash),
        costo,
      };
    }
    if (base.match(/^\/api\/mercado\/ofertas\/\d+\/cancelar$/) && m === 'POST') {
      const id = Number(base.split('/')[4]);
      const of = state.ofertas.find((o) => o.id === id);
      if (of) of.estado = 'cancelada';
      return { transaccion: { hash: hashFake('cancel-' + id), tipo: 'CANCELAR_OFERTA' } };
    }

    // Blockchain
    if (base === '/api/blockchain/estado') {
      return {
        altura: state.cadena.length,
        pendientes: 0,
        dificultad: 3,
        ultimoHash: state.cadena[state.cadena.length - 1]?.hash,
        valida: state.valida,
        nodoId: 'nodo1-demo',
      };
    }
    if (base === '/api/blockchain/cadena') {
      return { cadena: state.cadena, altura: state.cadena.length };
    }
    if (base === '/api/blockchain/validar') {
      return {
        valida: state.valida,
        altura: state.cadena.length,
        bloquesInvalidos: state.bloquesInvalidos,
        ultimoHash: state.cadena[state.cadena.length - 1]?.hash,
      };
    }
    if (base.match(/^\/api\/blockchain\/bloque\/\d+$/)) {
      const i = Number(base.split('/').pop());
      const b = state.cadena.find((x) => x.indice === i);
      if (!b) fail('Bloque no encontrado', 404);
      return b;
    }
    if (base.startsWith('/api/blockchain/transaccion/')) {
      const hash = decodeURIComponent(base.replace('/api/blockchain/transaccion/', ''));
      let found = null;
      let bloque = null;
      for (const b of state.cadena) {
        const t = b.transacciones.find((x) => x.hash === hash);
        if (t) {
          found = t;
          bloque = b;
          break;
        }
      }
      if (!found) fail('Transacción no encontrada', 404);
      return {
        transaccion: {
          hash: found.hash,
          tipo: found.tipo,
          origen_wallet: found.origenWallet,
          destino_wallet: found.destinoWallet,
          kwh: found.kwh,
          tokens: found.tokens,
          timestamp: found.timestamp,
          firma: found.firma,
          estado: 'confirmada',
          payload: found.payload,
        },
        bloque: { indice: bloque.indice, hash: bloque.hash, timestamp: bloque.timestamp },
        confirmaciones: Math.max(0, state.cadena.length - 1 - bloque.indice),
        qr: qrUrl(found.hash),
        integridad: {
          valida: state.valida,
          cadenaValida: state.valida,
          sello: state.valida
            ? 'TRANSACCIÓN VÁLIDA — INTEGRIDAD CONFIRMADA'
            : 'INTEGRIDAD COMPROMETIDA',
        },
      };
    }
    if (base === '/api/blockchain/buscar') {
      const qv = params.get('q') || '';
      const bloques = state.cadena.filter(
        (b) => b.hash.includes(qv) || String(b.indice) === qv
      );
      const transacciones = [];
      state.cadena.forEach((b) =>
        b.transacciones.forEach((t) => {
          if (t.hash.includes(qv) || t.origenWallet === qv || t.destinoWallet === qv) {
            transacciones.push({ ...t, bloque_indice: b.indice });
          }
        })
      );
      return { bloques, transacciones, wallets: [] };
    }

    // Admin
    if (base === '/api/admin/indicadores') {
      return {
        energiaIntercambiada: 12.4,
        numIntercambios: 8,
        tokensEnCirculacion: 920,
        tokensEmitidos: 156,
        precioPromedioKwh: 1.35,
        topProductores: [
          { nombre: 'Casa Horizonte', tokens_emitidos: 48 },
          { nombre: 'Casa El Sol', tokens_emitidos: 36 },
          { nombre: 'Casa Los Pinos', tokens_emitidos: 28 },
        ],
      };
    }
    if (base === '/api/admin/nodos') {
      const h = state.cadena[state.cadena.length - 1]?.hash;
      return [
        { id: 'nodo1', nombre: 'Nodo Principal Quito', url: location.origin, altura: 6, ultimoHash: h, valida: state.valida, local: true, sincronizado: true },
        { id: 'nodo2', nombre: 'Nodo 2', url: 'https://demo-nodo2.local', altura: 6, ultimoHash: h, valida: state.valida, sincronizado: true },
        { id: 'nodo3', nombre: 'Nodo 3', url: 'https://demo-nodo3.local', altura: 6, ultimoHash: h, valida: state.valida, sincronizado: true },
      ];
    }
    if (base === '/api/admin/parametros' && m === 'GET') return state.parametros;
    if (base === '/api/admin/parametros' && m === 'PUT') {
      Object.assign(state.parametros, body);
      return { mensaje: 'Parámetros actualizados', parametros: state.parametros };
    }
    if (base === '/api/admin/usuarios') {
      return Object.values(USERS).map(({ password, ...rest }) => ({ ...rest, activo: 1, creado_en: '2026-01-01' }));
    }
    if (base.match(/^\/api\/admin\/usuarios\/\d+$/) && m === 'PATCH') {
      return { mensaje: 'Usuario actualizado' };
    }
    if (base === '/api/admin/lab/bloques-txs') {
      return state.cadena.map((b) => ({
        indice: b.indice,
        hash: b.hash,
        transacciones: b.transacciones.map((t) => ({
          hash: t.hash,
          tipo: t.tipo,
          kwh: t.kwh,
          tokens: t.tokens,
        })),
      }));
    }
    if (base === '/api/admin/lab/respaldar' && m === 'POST') {
      state._backup = JSON.parse(JSON.stringify(state.cadena));
      return { mensaje: 'Cadena respaldada' };
    }
    if (base === '/api/admin/lab/alterar-tx' && m === 'POST') {
      if (!state._backup) state._backup = JSON.parse(JSON.stringify(state.cadena));
      const b = state.cadena.find((x) => x.indice === Number(body.bloqueIndice));
      if (!b) fail('Bloque no encontrado', 404);
      const tx = b.transacciones.find((t) => t.hash === body.txHash);
      if (tx) tx[body.campo] = Number(body.nuevoValor);
      const hashRecalc = 'dead' + hashFake('broken-' + body.bloqueIndice).slice(4);
      state.valida = false;
      state.bloquesInvalidos = state.cadena
        .filter((x) => x.indice >= b.indice)
        .map((x, idx) => ({
          indice: x.indice,
          cascada: idx > 0,
          motivos: [
            {
              motivo: idx === 0 ? 'HASH_ALTERADO' : 'CASCADA',
              detalle: idx === 0 ? 'Contenido de transacción manipulado' : 'Cascada desde bloque alterado',
            },
          ],
        }));
      return {
        mensaje: 'Transacción alterada (demo)',
        validacion: { valida: false, bloquesInvalidos: state.bloquesInvalidos, altura: state.cadena.length },
        comparacion: {
          hashAlmacenado: b.hash,
          hashRecalculado: hashRecalc,
          merkleAlmacenado: b.merkleRoot,
          merkleRecalculado: hashFake('merkle-broken'),
          valorAnterior: 0,
          valorNuevo: Number(body.nuevoValor),
        },
      };
    }
    if (base === '/api/admin/lab/alterar-hash-previo' && m === 'POST') {
      if (!state._backup) state._backup = JSON.parse(JSON.stringify(state.cadena));
      const idx = Number(body.bloqueIndice);
      const b = state.cadena.find((x) => x.indice === idx);
      if (b) b.hashPrevio = 'deadbeef'.repeat(8);
      state.valida = false;
      state.bloquesInvalidos = state.cadena
        .filter((x) => x.indice >= idx)
        .map((x, i) => ({
          indice: x.indice,
          cascada: i > 0,
          motivos: [{ motivo: i === 0 ? 'ENCADENAMIENTO_ROTO' : 'CASCADA', detalle: 'Hash previo alterado' }],
        }));
      const prev = state.cadena.find((x) => x.indice === idx - 1);
      return {
        mensaje: 'Hash previo alterado',
        validacion: { valida: false, bloquesInvalidos: state.bloquesInvalidos },
        comparacion: {
          hashPrevioAlmacenado: b?.hashPrevio,
          hashPrevioEsperado: prev?.hash,
          hashAlmacenado: b?.hash,
          hashRecalculado: b?.hash,
        },
      };
    }
    if (base === '/api/admin/lab/restaurar' && m === 'POST') {
      if (state._backup) state.cadena = JSON.parse(JSON.stringify(state._backup));
      else state.cadena = buildCadena();
      state.valida = true;
      state.bloquesInvalidos = [];
      return {
        mensaje: 'Cadena restaurada',
        validacion: { valida: true, bloquesInvalidos: [], altura: state.cadena.length },
      };
    }
    if (base === '/api/nodos/sincronizar' && m === 'POST') {
      return { resultados: [], altura: state.cadena.length };
    }
    if (base === '/api/health') {
      return { ok: true, nodo: 'demo-vercel', puerto: 443, altura: state.cadena.length };
    }

    fail('Endpoint no mockeado: ' + m + ' ' + base, 404);
  }

  window.SolarChainMock = {
    enabled() {
      const q = new URLSearchParams(location.search);
      if (q.get('demo') === '1') localStorage.setItem('sc_demo', '1');
      if (q.get('demo') === '0') localStorage.removeItem('sc_demo');
      const host = location.hostname;
      const onVercel = host.endsWith('.vercel.app') || host === 'vercel.app';
      return onVercel || localStorage.getItem('sc_demo') === '1' || q.get('demo') === '1';
    },
    handle,
    showBanner() {
      if (document.getElementById('demo-banner')) return;
      const b = document.createElement('div');
      b.id = 'demo-banner';
      b.innerHTML =
        '<strong>Modo demostración (Vercel)</strong> — Frontend con datos simulados. El backend blockchain corre en local con <code>npm run start-all</code>.';
      document.body.prepend(b);
    },
  };
})();
