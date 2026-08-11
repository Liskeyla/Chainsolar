(async function () {
  const u = requireAuth();
  if (!u) return;
  renderNav('dashboard');
  document.getElementById('saludo').textContent =
    `${u.nombre} · ${u.wallet_address || ''} · token EGT`;

  const kpis = await API.get('/api/usuarios/kpis');
  const cards = [
    { t: 'kWh generados hoy', v: fmt(kpis.kwhGeneradosHoy), c: 'solar' },
    { t: 'kWh consumidos hoy', v: fmt(kpis.kwhConsumidosHoy), c: '' },
    { t: 'Excedente disponible', v: fmt(kpis.excedenteDisponible), c: 'solar' },
    { t: 'Saldo EGT', v: fmt(kpis.saldoTokens), c: 'token' },
    { t: 'Energía comprada', v: fmt(kpis.energiaComprada), c: '' },
    { t: 'Energía vendida', v: fmt(kpis.energiaVendida), c: 'solar' },
    { t: 'Tokens ganados', v: fmt(kpis.tokensGanados), c: 'token' },
    { t: 'Tokens gastados', v: fmt(kpis.tokensGastados), c: '' },
  ];
  document.getElementById('kpis').innerHTML = cards
    .map(
      (c) => `<div class="card"><h3>${c.t}</h3><div class="valor ${c.c}">${c.v}</div></div>`
    )
    .join('');

  const hist = await API.get('/api/usuarios/historial-energia?limite=48');
  new Chart(document.getElementById('chartLinea'), {
    type: 'line',
    data: {
      labels: hist.map((h) => (h.hora_simulada != null ? h.hora_simulada + 'h' : h.timestamp.slice(11, 16))),
      datasets: [
        {
          label: 'Generación kWh',
          data: hist.map((h) => h.kwh_generado),
          borderColor: '#16a34a',
          tension: 0.3,
          fill: false,
        },
        {
          label: 'Consumo kWh',
          data: hist.map((h) => h.kwh_consumido),
          borderColor: '#f59e0b',
          tension: 0.3,
          fill: false,
        },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } },
  });

  const propia = Math.max(0, kpis.origenEnergia?.propia || 0);
  const comprada = Math.max(0, kpis.origenEnergia?.comprada || 0);
  new Chart(document.getElementById('chartDona'), {
    type: 'doughnut',
    data: {
      labels: ['Propia', 'Comprada a vecinos'],
      datasets: [
        {
          data: [propia || 0.01, comprada || 0.01],
          backgroundColor: ['#16a34a', '#0f172a'],
        },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } },
  });

  const txs = await API.get('/api/usuarios/mis-transacciones');
  document.getElementById('tabla-txs').innerHTML = txs
    .map((t) => {
      const qr = t.qr_data_url
        ? `<img class="qr-img" style="width:56px;height:56px" src="${t.qr_data_url}" alt="QR" />
           <br/><button class="btn btn-outline" style="margin-top:4px;padding:2px 6px;font-size:0.7rem"
             onclick="descargarQr('${t.qr_data_url}','qr-${t.hash.slice(0, 8)}.png')">Descargar</button>`
        : '—';
      return `<tr>
        <td>${t.tipo}</td>
        <td class="mono trunc" title="${t.hash}">${truncHash(t.hash)}</td>
        <td>${fmt(t.kwh, 4)}</td>
        <td>${fmt(t.tokens, 4)}</td>
        <td>${t.estado}</td>
        <td>${qr}</td>
      </tr>`;
    })
    .join('') || '<tr><td colspan="6">Sin transacciones aún</td></tr>';
})();
