(async function () {
  requireAuth();
  renderNav('explorador');

  let invalidos = new Set();

  async function cargar() {
    const val = await API.get('/api/blockchain/validar');
    invalidos = new Set((val.bloquesInvalidos || []).map((b) => b.indice));

    const data = await API.get('/api/blockchain/cadena');
    const cont = document.getElementById('cadena-visual');
    cont.innerHTML = '';
    data.cadena.forEach((b, i) => {
      if (i > 0) {
        const arrow = document.createElement('div');
        arrow.className = 'block-arrow';
        arrow.textContent = invalidos.has(b.indice) ? '⛓💥' : '→';
        cont.appendChild(arrow);
      }
      const card = document.createElement('div');
      card.className = 'block-card' + (invalidos.has(b.indice) ? ' invalid' : '');
      card.innerHTML = `
        <div class="idx">Bloque #${b.indice} ${invalidos.has(b.indice) ? '⚠' : '✓'}</div>
        <div class="mono trunc" title="${b.hash}">${truncHash(b.hash, 8)}</div>
        <div style="font-size:0.75rem;color:#64748b;margin-top:0.4rem">
          Prev: ${truncHash(b.hashPrevio, 6)}<br/>
          TXs: ${b.transacciones.length} · nonce ${b.nonce}<br/>
          ${new Date(b.timestamp).toLocaleString()}<br/>
          Nodo: ${b.minadoPorNodo || '—'}
        </div>`;
      card.onclick = () => mostrarDetalle(b);
      cont.appendChild(card);
    });
  }

  function mostrarDetalle(b) {
    const box = document.getElementById('detalle-bloque');
    box.classList.remove('hidden');
    const txs = (b.transacciones || [])
      .map(
        (t) => `<tr>
        <td>${t.tipo}</td>
        <td class="mono trunc">${truncHash(t.hash)}</td>
        <td>${fmt(t.kwh, 4)}</td>
        <td>${fmt(t.tokens, 4)}</td>
        <td><a href="/verificar.html?tx=${t.hash}" target="_blank">Verificar</a></td>
      </tr>`
      )
      .join('');
    document.getElementById('detalle-contenido').innerHTML = `
      <p><strong>Hash:</strong> <span class="mono">${b.hash}</span></p>
      <p><strong>Merkle:</strong> <span class="mono">${b.merkleRoot}</span></p>
      <p><strong>Dificultad:</strong> ${b.dificultad} · <strong>Nonce:</strong> ${b.nonce}</p>
      <table class="mt-1">
        <thead><tr><th>Tipo</th><th>Hash</th><th>kWh</th><th>EGT</th><th></th></tr></thead>
        <tbody>${txs}</tbody>
      </table>`;
  }

  document.getElementById('btn-validar').onclick = async () => {
    const r = await API.get('/api/blockchain/validar');
    const el = document.getElementById('resultado-validar');
    el.classList.remove('hidden');
    if (r.valida) {
      el.innerHTML = `<div class="alert alert-ok">Cadena íntegra · ${r.altura} bloques · último hash ${truncHash(r.ultimoHash)}</div>`;
    } else {
      el.innerHTML = `<div class="alert alert-error">Cadena comprometida</div>
        <ul>${(r.bloquesInvalidos || [])
          .map(
            (b) =>
              `<li><strong>Bloque #${b.indice}</strong>${b.cascada ? ' (cascada)' : ''}:
              ${(b.motivos || []).map((m) => `${m.motivo} — ${m.detalle}`).join('; ')}</li>`
          )
          .join('')}</ul>`;
    }
    await cargar();
  };

  document.getElementById('btn-buscar').onclick = async () => {
    const q = document.getElementById('buscar').value.trim();
    if (!q) return;
    const r = await API.get('/api/blockchain/buscar?q=' + encodeURIComponent(q));
    const el = document.getElementById('resultado-buscar');
    el.classList.remove('hidden');
    el.innerHTML = `
      <p>Bloques: ${r.bloques.length} · TXs: ${r.transacciones.length} · Wallets: ${r.wallets.length}</p>
      <pre style="font-size:0.75rem;overflow:auto">${JSON.stringify(r, null, 2)}</pre>`;
  };

  await cargar();
  setInterval(cargar, 5000);
})();
