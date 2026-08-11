(async function () {
  // Página pública: nav sin forzar auth
  if (API.usuario()) {
    renderNav('verificar');
  } else {
    document.getElementById('app-nav').innerHTML = `
      <div class="brand"><span class="sun">☀</span> SolarChain</div>
      <nav><a href="/index.html">Iniciar sesión</a><a href="/verificar.html" class="active">Verificar</a></nav>
      <div class="meta"><span id="chain-indicator" class="chain-status"><span class="dot" id="chain-dot"></span> <span id="chain-text">…</span></span></div>`;
    actualizarEstadoCadena();
  }

  const params = new URLSearchParams(location.search);
  const txParam = params.get('tx');
  if (txParam) {
    document.getElementById('tx-hash').value = txParam;
    verificar(txParam);
  }

  document.getElementById('btn-verificar').onclick = () => {
    verificar(document.getElementById('tx-hash').value.trim());
  };

  async function verificar(hash) {
    if (!hash) return;
    try {
      const r = await API.get('/api/blockchain/transaccion/' + encodeURIComponent(hash));
      const box = document.getElementById('resultado');
      box.classList.remove('hidden');
      const ok = r.integridad?.valida;
      document.getElementById('sello').innerHTML = `
        <div class="sello ${ok ? 'verde' : 'rojo'}">${r.integridad?.sello || (ok ? 'VÁLIDA' : 'COMPROMETIDA')}</div>`;

      const t = r.transaccion;
      document.getElementById('detalle').innerHTML = `
        <div class="grid">
          <div><h3>Hash</h3><p class="mono" style="word-break:break-all">${t.hash}</p></div>
          <div><h3>Tipo</h3><p>${t.tipo}</p></div>
          <div><h3>Origen</h3><p class="mono trunc">${t.origen_wallet || '—'}</p></div>
          <div><h3>Destino</h3><p class="mono trunc">${t.destino_wallet || '—'}</p></div>
          <div><h3>kWh</h3><p>${fmt(t.kwh, 4)}</p></div>
          <div><h3>Tokens EGT</h3><p>${fmt(t.tokens, 4)}</p></div>
          <div><h3>Timestamp</h3><p>${t.timestamp}</p></div>
          <div><h3>Confirmaciones</h3><p>${r.confirmaciones}</p></div>
          <div><h3>Bloque</h3><p>#${r.bloque?.indice ?? 'pendiente'} · ${truncHash(r.bloque?.hash)}</p></div>
        </div>`;

      if (r.qr) {
        document.getElementById('qr-box').innerHTML = `
          <img class="qr-img" src="${r.qr}" alt="QR" />
          <br/><button class="btn btn-outline mt-1" id="dl-qr">Descargar QR</button>`;
        document.getElementById('dl-qr').onclick = () =>
          descargarQr(r.qr, `qr-${hash.slice(0, 8)}.png`);
      }
    } catch (e) {
      document.getElementById('resultado').classList.remove('hidden');
      document.getElementById('sello').innerHTML =
        `<div class="sello rojo">TRANSACCIÓN NO ENCONTRADA</div>`;
      document.getElementById('detalle').textContent = e.message;
    }
  }
})();
