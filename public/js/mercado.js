(async function () {
  const u = requireAuth();
  if (!u) return;
  renderNav('mercado');

  let ofertaSel = null;
  let energiaDisp = 0;

  document.getElementById('tab-comprar').onclick = () => {
    document.getElementById('tab-comprar').classList.add('active');
    document.getElementById('tab-vender').classList.remove('active');
    document.getElementById('panel-comprar').classList.remove('hidden');
    document.getElementById('panel-vender').classList.add('hidden');
  };
  document.getElementById('tab-vender').onclick = () => {
    document.getElementById('tab-vender').classList.add('active');
    document.getElementById('tab-comprar').classList.remove('active');
    document.getElementById('panel-vender').classList.remove('hidden');
    document.getElementById('panel-comprar').classList.add('hidden');
    cargarVender();
  };

  async function cargarOfertas() {
    const ofertas = await API.get('/api/mercado/ofertas');
    document.getElementById('tabla-ofertas').innerHTML =
      ofertas
        .map((o) => {
          const total = (o.kwh_restantes * o.precio_token_kwh).toFixed(2);
          return `<tr>
            <td>${o.vendedor_nombre}</td>
            <td>${o.direccion_hogar || ''}</td>
            <td>${fmt(o.kwh_restantes, 4)}</td>
            <td>${fmt(o.precio_token_kwh, 2)}</td>
            <td>${total} EGT</td>
            <td><button class="btn" data-id="${o.id}" data-max="${o.kwh_restantes}" data-precio="${o.precio_token_kwh}" data-nombre="${o.vendedor_nombre}">Comprar</button></td>
          </tr>`;
        })
        .join('') || '<tr><td colspan="6">No hay ofertas activas</td></tr>';

    document.querySelectorAll('#tabla-ofertas .btn').forEach((btn) => {
      btn.onclick = () => {
        ofertaSel = {
          id: Number(btn.dataset.id),
          max: Number(btn.dataset.max),
          precio: Number(btn.dataset.precio),
          nombre: btn.dataset.nombre,
        };
        document.getElementById('modal-info').textContent =
          `${ofertaSel.nombre} · hasta ${ofertaSel.max} kWh · ${ofertaSel.precio} EGT/kWh`;
        document.getElementById('modal-kwh').value = Math.min(1, ofertaSel.max);
        document.getElementById('modal-kwh').max = ofertaSel.max;
        document.getElementById('modal').classList.remove('hidden');
      };
    });
  }

  document.getElementById('modal-cancel').onclick = () => {
    document.getElementById('modal').classList.add('hidden');
  };
  document.getElementById('modal-ok').onclick = async () => {
    const kwh = Number(document.getElementById('modal-kwh').value);
    try {
      const r = await API.post('/api/mercado/comprar', { ofertaId: ofertaSel.id, kwh });
      document.getElementById('modal').classList.add('hidden');
      const box = document.getElementById('resultado-compra');
      box.classList.remove('hidden');
      renderReglas(r.reglasEvaluadas, 'reglas-compra');
      document.getElementById('comprobante').innerHTML = `
        <div class="alert alert-ok">Compra ejecutada · costo ${fmt(r.costo)} EGT</div>
        <p class="mono">TX: ${r.transaccion.hash}</p>
        ${r.qr ? `<img class="qr-img" src="${r.qr}" alt="QR" />
          <br/><button class="btn btn-outline mt-1" onclick="descargarQr('${r.qr}','compra-${r.transaccion.hash.slice(0,8)}.png')">Descargar QR</button>` : ''}
        <p><a href="/verificar.html?tx=${r.transaccion.hash}" target="_blank">Abrir verificador</a></p>`;
      cargarOfertas();
    } catch (err) {
      document.getElementById('modal').classList.add('hidden');
      const box = document.getElementById('resultado-compra');
      box.classList.remove('hidden');
      renderReglas(err.data?.reglasEvaluadas || [], 'reglas-compra');
      document.getElementById('comprobante').innerHTML =
        `<div class="alert alert-error">${err.message}</div>`;
    }
  };

  async function cargarVender() {
    const info = await API.get('/api/mercado/energia-disponible');
    energiaDisp = info.disponible;
    document.getElementById('energia-disp').textContent = fmt(energiaDisp, 4);

    const mis = await API.get('/api/mercado/mis-ofertas');
    document.getElementById('mis-ofertas').innerHTML =
      mis
        .map(
          (o) => `<tr>
          <td>${o.id}</td>
          <td>${fmt(o.kwh_ofertados, 4)}</td>
          <td>${fmt(o.kwh_restantes, 4)}</td>
          <td>${fmt(o.precio_token_kwh, 2)}</td>
          <td>${o.estado}</td>
          <td>${
            ['activa', 'parcial'].includes(o.estado)
              ? `<button class="btn btn-danger" data-cancel="${o.id}">Cancelar</button>`
              : ''
          }</td>
        </tr>`
        )
        .join('') || '<tr><td colspan="6">Sin ofertas</td></tr>';

    document.querySelectorAll('[data-cancel]').forEach((b) => {
      b.onclick = async () => {
        await API.post(`/api/mercado/ofertas/${b.dataset.cancel}/cancelar`, {});
        cargarVender();
      };
    });
  }

  const inputKwh = document.getElementById('input-kwh');
  const msgR1 = document.getElementById('msg-r1');
  const btnPub = document.getElementById('btn-publicar');
  inputKwh.addEventListener('input', () => {
    const v = Number(inputKwh.value);
    if (v > energiaDisp) {
      msgR1.classList.remove('hidden');
      msgR1.textContent = `R1_ENERGIA_DISPONIBLE: Un usuario no puede vender más energía de la que produjo. Disponible: ${fmt(energiaDisp, 4)} kWh`;
      btnPub.disabled = true;
    } else {
      msgR1.classList.add('hidden');
      btnPub.disabled = false;
    }
  });

  document.getElementById('form-oferta').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const r = await API.post('/api/mercado/ofertas', {
        kwh: Number(fd.get('kwh')),
        precio_token_kwh: Number(fd.get('precio')),
      });
      alert('Oferta publicada: #' + r.ofertaId);
      e.target.reset();
      cargarVender();
    } catch (err) {
      alert(err.message);
      if (err.data?.reglasEvaluadas) console.log(err.data.reglasEvaluadas);
    }
  };

  await cargarOfertas();
  setInterval(cargarOfertas, 8000);
})();
