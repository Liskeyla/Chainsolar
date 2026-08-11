(async function () {
  const u = requireAuth();
  if (!u) return;
  renderNav('medidor');

  let chart;
  const labels = [];
  const genData = [];
  const consData = [];

  function initChart() {
    chart = new Chart(document.getElementById('chartMedidor'), {
      type: 'line',
      data: {
        labels,
        datasets: [
          { label: 'kWh gen', data: genData, borderColor: '#16a34a', tension: 0.3 },
          { label: 'kWh cons', data: consData, borderColor: '#f59e0b', tension: 0.3 },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false, animation: false },
    });
  }
  initChart();

  async function refrescar() {
    const est = await API.get('/api/medidores/estado');
    const s = est.simulador;
    document.getElementById('estado-medidor').textContent = s.activo ? 'ACTIVO' : 'PAUSADO';
    document.getElementById('estado-medidor').style.background = s.activo ? '#16a34a' : '#64748b';
    document.getElementById('hora-sim').textContent = `Hora sim: ${Number(s.horaSimulada).toFixed(1)}h`;
    document.getElementById('medidores-info').innerHTML = (est.medidores || [])
      .map((m) => `Serial ${m.serial} · ${m.tipo} · ${m.capacidad_kwp} kWp`)
      .join('<br>');

    const lecturas = await API.get('/api/medidores/lecturas');
    document.getElementById('tabla-lecturas').innerHTML = lecturas
      .slice(0, 20)
      .map((l) => {
        const exc = Number(l.kwh_generado - l.kwh_consumido).toFixed(4);
        return `<tr>
          <td>${l.hora_simulada ?? '—'}h</td>
          <td>${fmt(l.kwh_generado, 4)}</td>
          <td>${fmt(l.kwh_consumido, 4)}</td>
          <td>${exc}</td>
          <td class="mono trunc">${truncHash(l.hash_lectura)}</td>
          <td class="mono trunc">${truncHash(l.tx_hash)}</td>
        </tr>`;
      })
      .join('');

    // Actualizar chart con últimas 30
    const recientes = [...lecturas].reverse().slice(-30);
    labels.length = 0;
    genData.length = 0;
    consData.length = 0;
    recientes.forEach((l) => {
      labels.push(String(l.hora_simulada ?? ''));
      genData.push(l.kwh_generado);
      consData.push(l.kwh_consumido);
    });
    chart.update();
  }

  document.getElementById('btn-iniciar').onclick = async () => {
    await API.post('/api/medidores/iniciar', {});
    await refrescar();
  };
  document.getElementById('btn-pausar').onclick = async () => {
    await API.post('/api/medidores/pausar', {});
    await refrescar();
  };
  document.getElementById('btn-manual').onclick = async () => {
    await API.post('/api/medidores/lectura-manual', {});
    await refrescar();
  };

  await refrescar();
  setInterval(refrescar, 4000);
})();
