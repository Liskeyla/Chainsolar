(async function () {
  const u = requireAuth(['admin']);
  if (!u) return;
  renderNav('admin');

  async function cargarIndicadores() {
    const ind = await API.get('/api/admin/indicadores');
    document.getElementById('indicadores').innerHTML = `
      <div class="card"><h3>Energía intercambiada</h3><div class="valor solar">${fmt(ind.energiaIntercambiada)} kWh</div></div>
      <div class="card"><h3>Nº intercambios</h3><div class="valor chain">${ind.numIntercambios}</div></div>
      <div class="card"><h3>Tokens en circulación</h3><div class="valor token">${fmt(ind.tokensEnCirculacion)}</div></div>
      <div class="card"><h3>Tokens emitidos</h3><div class="valor token">${fmt(ind.tokensEmitidos)}</div></div>
      <div class="card"><h3>Precio promedio kWh</h3><div class="valor">${fmt(ind.precioPromedioKwh, 3)} EGT</div></div>
      <div class="card"><h3>Top productores</h3>
        <ol style="margin:0;padding-left:1.2rem;font-size:0.85rem">
          ${(ind.topProductores || []).map((p) => `<li>${p.nombre}: ${fmt(p.tokens_emitidos)} EGT</li>`).join('') || '<li>—</li>'}
        </ol>
      </div>`;
  }

  async function cargarNodos() {
    const nodos = await API.get('/api/admin/nodos');
    document.getElementById('nodos').innerHTML = nodos
      .map((n) => {
        const sync = n.local ? 'LOCAL' : n.offline ? 'OFFLINE' : n.sincronizado ? 'SINCRONIZADO' : 'DESFASADO';
        const color = n.offline ? '#dc2626' : n.sincronizado || n.local ? '#16a34a' : '#f59e0b';
        return `<div class="card">
          <h3>${n.nombre || n.id}</h3>
          <p style="font-size:0.8rem">${n.url || ''}</p>
          <p>Altura: <strong>${n.altura ?? '—'}</strong></p>
          <p class="mono trunc">${truncHash(n.ultimoHash)}</p>
          <span class="badge-rol" style="background:${color}">${sync}</span>
          ${n.valida === false ? '<p style="color:#dc2626">Cadena inválida</p>' : ''}
        </div>`;
      })
      .join('');
  }

  async function cargarParams() {
    const p = await API.get('/api/admin/parametros');
    const f = document.getElementById('form-params');
    for (const [k, v] of Object.entries(p)) {
      if (f.elements[k]) f.elements[k].value = v;
    }
  }

  async function cargarUsuarios() {
    const users = await API.get('/api/admin/usuarios');
    document.getElementById('usuarios').innerHTML = users
      .map(
        (u) => `<tr>
        <td>${u.id}</td><td>${u.nombre}</td><td>${u.email}</td>
        <td>
          <select data-rol="${u.id}">
            ${['productor', 'consumidor', 'prosumidor', 'admin']
              .map((r) => `<option ${r === u.rol ? 'selected' : ''}>${r}</option>`)
              .join('')}
          </select>
        </td>
        <td>${u.activo ? 'Sí' : 'No'}</td>
        <td>
          <button class="btn btn-outline" data-save="${u.id}">Guardar</button>
          <button class="btn btn-danger" data-toggle="${u.id}" data-activo="${u.activo}">${u.activo ? 'Desactivar' : 'Activar'}</button>
        </td>
      </tr>`
      )
      .join('');

    document.querySelectorAll('[data-save]').forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.save;
        const rol = document.querySelector(`[data-rol="${id}"]`).value;
        await API.patch('/api/admin/usuarios/' + id, { rol });
        alert('Rol actualizado');
      };
    });
    document.querySelectorAll('[data-toggle]').forEach((b) => {
      b.onclick = async () => {
        await API.patch('/api/admin/usuarios/' + b.dataset.toggle, {
          activo: b.dataset.activo === '1' ? 0 : 1,
        });
        cargarUsuarios();
      };
    });
  }

  let labBloques = [];
  async function cargarLab() {
    labBloques = await API.get('/api/admin/lab/bloques-txs');
    const sel = document.getElementById('lab-bloque');
    sel.innerHTML = labBloques
      .filter((b) => b.indice > 0)
      .map((b) => `<option value="${b.indice}">#${b.indice} (${b.transacciones.length} txs)</option>`)
      .join('');
    actualizarTxsLab();
    sel.onchange = actualizarTxsLab;
  }

  function actualizarTxsLab() {
    const idx = Number(document.getElementById('lab-bloque').value);
    const b = labBloques.find((x) => x.indice === idx);
    document.getElementById('lab-tx').innerHTML = (b?.transacciones || [])
      .map((t) => `<option value="${t.hash}">${t.tipo} · ${truncHash(t.hash, 6)} · ${t.kwh} kWh</option>`)
      .join('');
  }

  function mostrarLabResultado(data) {
    const el = document.getElementById('lab-resultado');
    const v = data.validacion;
    const c = data.comparacion || {};
    el.innerHTML = `
      <div class="alert ${v.valida ? 'alert-ok' : 'alert-error'}">
        ${v.valida ? 'Cadena válida' : 'Cadena COMPROMETIDA — efecto cascada activo'}
      </div>
      ${
        c.hashAlmacenado
          ? `<div class="compare-box">
          <div class="side"><strong>Hash almacenado</strong><br/>${c.hashAlmacenado}</div>
          <div class="side diff"><strong>Hash recalculado</strong><br/>${c.hashRecalculado}</div>
        </div>`
          : ''
      }
      ${
        c.merkleAlmacenado
          ? `<div class="compare-box mt-1">
          <div class="side"><strong>Merkle almacenado</strong><br/>${c.merkleAlmacenado}</div>
          <div class="side diff"><strong>Merkle recalculado</strong><br/>${c.merkleRecalculado}</div>
        </div>`
          : ''
      }
      <ul class="mt-1">${(v.bloquesInvalidos || [])
        .map(
          (b) =>
            `<li>Bloque #${b.indice}${b.cascada ? ' (cascada)' : ''}: ${(b.motivos || [])
              .map((m) => m.motivo)
              .join(', ')}</li>`
        )
        .join('')}</ul>
      <p><a href="/explorador.html">Ver en explorador (bloques en rojo)</a></p>`;
  }

  document.getElementById('btn-alterar-tx').onclick = async () => {
    const data = await API.post('/api/admin/lab/alterar-tx', {
      bloqueIndice: Number(document.getElementById('lab-bloque').value),
      txHash: document.getElementById('lab-tx').value,
      campo: document.getElementById('lab-campo').value,
      nuevoValor: Number(document.getElementById('lab-valor').value),
    });
    mostrarLabResultado(data);
    await cargarLab();
  };

  document.getElementById('btn-alterar-prev').onclick = async () => {
    const data = await API.post('/api/admin/lab/alterar-hash-previo', {
      bloqueIndice: Number(document.getElementById('lab-bloque').value),
    });
    mostrarLabResultado(data);
  };

  document.getElementById('btn-respaldar').onclick = async () => {
    await API.post('/api/admin/lab/respaldar', {});
    alert('Respaldo creado');
  };

  document.getElementById('btn-restaurar').onclick = async () => {
    const data = await API.post('/api/admin/lab/restaurar', {});
    mostrarLabResultado(data);
    await cargarLab();
  };

  document.getElementById('btn-params').onclick = async () => {
    const f = document.getElementById('form-params');
    const body = {};
    for (const el of f.elements) {
      if (el.name) body[el.name] = Number(el.value);
    }
    await API.put('/api/admin/parametros', body);
    alert('Parámetros guardados');
  };

  document.getElementById('btn-sync').onclick = async () => {
    await API.post('/api/nodos/sincronizar', {});
    await cargarNodos();
  };

  await Promise.all([cargarIndicadores(), cargarNodos(), cargarParams(), cargarUsuarios(), cargarLab()]);
  setInterval(cargarNodos, 5000);
})();
