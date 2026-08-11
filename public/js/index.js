(function () {
  if (API.token() && API.usuario()) {
    location.href = '/dashboard.html';
    return;
  }

  const tabLogin = document.getElementById('tab-login');
  const tabReg = document.getElementById('tab-registro');
  const formLogin = document.getElementById('form-login');
  const formReg = document.getElementById('form-registro');
  const alertEl = document.getElementById('alert');
  const rolSel = document.getElementById('reg-rol');
  const grpKwp = document.getElementById('grp-kwp');

  function showAlert(msg, ok) {
    alertEl.className = ok ? 'alert alert-ok' : 'alert alert-error';
    alertEl.textContent = msg;
    alertEl.classList.remove('hidden');
  }

  function toggleKwp() {
    const r = rolSel.value;
    grpKwp.style.display = r === 'consumidor' ? 'none' : 'block';
  }
  rolSel.addEventListener('change', toggleKwp);
  toggleKwp();

  tabLogin.onclick = () => {
    tabLogin.classList.add('active');
    tabReg.classList.remove('active');
    formLogin.classList.remove('hidden');
    formReg.classList.add('hidden');
  };
  tabReg.onclick = () => {
    tabReg.classList.add('active');
    tabLogin.classList.remove('active');
    formReg.classList.remove('hidden');
    formLogin.classList.add('hidden');
  };

  formLogin.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(formLogin);
    try {
      const data = await API.post('/api/auth/login', {
        email: fd.get('email'),
        password: fd.get('password'),
      });
      API.guardarSesion(data.token, data.usuario);
      location.href = data.usuario.rol === 'admin' ? '/admin.html' : '/dashboard.html';
    } catch (err) {
      showAlert(err.message);
    }
  };

  formReg.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(formReg);
    const rol = fd.get('rol');
    const body = {
      nombre: fd.get('nombre'),
      direccion_hogar: fd.get('direccion_hogar'),
      email: fd.get('email'),
      password: fd.get('password'),
      rol,
      capacidad_kwp: rol === 'consumidor' ? 0 : Number(fd.get('capacidad_kwp')),
    };
    try {
      const data = await API.post('/api/auth/registro', body);
      API.guardarSesion(data.token, data.usuario);
      location.href = '/dashboard.html';
    } catch (err) {
      showAlert(err.message);
    }
  };
})();
