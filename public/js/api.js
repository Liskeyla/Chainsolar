/**
 * Cliente API SolarChain — fetch + JWT + modo demo (Vercel).
 */
const API = {
  base: '',

  token() {
    return localStorage.getItem('sc_token');
  },

  usuario() {
    try {
      return JSON.parse(localStorage.getItem('sc_usuario') || 'null');
    } catch {
      return null;
    }
  },

  guardarSesion(token, usuario) {
    localStorage.setItem('sc_token', token);
    localStorage.setItem('sc_usuario', JSON.stringify(usuario));
  },

  logout() {
    localStorage.removeItem('sc_token');
    localStorage.removeItem('sc_usuario');
    location.href = '/index.html';
  },

  isDemo() {
    return typeof SolarChainMock !== 'undefined' && SolarChainMock.enabled();
  },

  async request(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    let body = null;
    if (options.body) {
      try {
        body = typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
      } catch {
        body = {};
      }
    }

    if (this.isDemo()) {
      SolarChainMock.showBanner();
      await new Promise((r) => setTimeout(r, 80));
      return SolarChainMock.handle(path, method, body || {});
    }

    const headers = { ...(options.headers || {}) };
    if (!(options.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }
    const t = this.token();
    if (t) headers.Authorization = `Bearer ${t}`;

    const res = await fetch(this.base + path, { ...options, headers });
    let data = null;
    const text = await res.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const err = new Error(data?.error || res.statusText);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  },

  get(path) {
    return this.request(path);
  },
  post(path, body) {
    return this.request(path, { method: 'POST', body: JSON.stringify(body || {}) });
  },
  put(path, body) {
    return this.request(path, { method: 'PUT', body: JSON.stringify(body || {}) });
  },
  patch(path, body) {
    return this.request(path, { method: 'PATCH', body: JSON.stringify(body || {}) });
  },
};

function requireAuth(roles) {
  const u = API.usuario();
  if (!u || !API.token()) {
    location.href = '/index.html';
    return null;
  }
  if (roles && !roles.includes(u.rol)) {
    alert('No autorizado para esta página');
    location.href = '/dashboard.html';
    return null;
  }
  return u;
}

function truncHash(h, n = 10) {
  if (!h) return '—';
  return h.length <= n * 2 ? h : h.slice(0, n) + '…' + h.slice(-6);
}

function fmt(n, d = 2) {
  return Number(n || 0).toFixed(d);
}

function renderNav(active) {
  const u = API.usuario();
  const links = [
    { href: '/dashboard.html', id: 'dashboard', label: 'Dashboard' },
    { href: '/medidor.html', id: 'medidor', label: 'Medidor IoT' },
    { href: '/mercado.html', id: 'mercado', label: 'Mercado' },
    { href: '/explorador.html', id: 'explorador', label: 'Explorador' },
    { href: '/verificar.html', id: 'verificar', label: 'Verificar' },
  ];
  if (u?.rol === 'admin') {
    links.push({ href: '/admin.html', id: 'admin', label: 'Admin' });
  }

  const nav = document.getElementById('app-nav');
  if (!nav) return;

  nav.innerHTML = `
    <div class="brand"><span class="sun">☀</span> SolarChain</div>
    <nav>
      ${links
        .map(
          (l) =>
            `<a href="${l.href}" class="${active === l.id ? 'active' : ''}">${l.label}</a>`
        )
        .join('')}
    </nav>
    <div class="meta">
      <span id="chain-indicator" class="chain-status"><span class="dot" id="chain-dot"></span> <span id="chain-text">…</span></span>
      ${u ? `<span class="badge-rol">${u.rol}</span><span>${u.nombre}</span><button class="btn btn-outline" style="padding:0.25rem 0.6rem;color:#fff;border-color:#475569" onclick="API.logout()">Salir</button>` : ''}
    </div>
  `;
  if (API.isDemo()) SolarChainMock.showBanner();
  actualizarEstadoCadena();
  setInterval(actualizarEstadoCadena, 5000);
}

async function actualizarEstadoCadena() {
  try {
    const s = await API.get('/api/blockchain/estado');
    const dot = document.getElementById('chain-dot');
    const text = document.getElementById('chain-text');
    if (!dot || !text) return;
    if (s.valida) {
      dot.classList.remove('bad');
      text.textContent = `Cadena válida — ${s.altura} bloques`;
    } else {
      dot.classList.add('bad');
      text.textContent = 'Cadena comprometida';
    }
  } catch (_) {}
}

function renderReglas(reglas, contenedor) {
  const el = typeof contenedor === 'string' ? document.getElementById(contenedor) : contenedor;
  if (!el) return;
  el.innerHTML = (reglas || [])
    .map(
      (r) => `
    <div class="regla ${r.cumple ? 'ok' : 'fail'}">
      <span class="icon">${r.cumple ? '✔' : '✘'}</span>
      <div><strong>${r.codigo}</strong> — ${r.mensaje}</div>
    </div>`
    )
    .join('');
}

function descargarQr(dataUrl, nombre = 'qr-solarchain.png') {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = nombre;
  a.target = '_blank';
  a.click();
}

window.API = API;
window.requireAuth = requireAuth;
window.truncHash = truncHash;
window.fmt = fmt;
window.renderNav = renderNav;
window.renderReglas = renderReglas;
window.descargarQr = descargarQr;
