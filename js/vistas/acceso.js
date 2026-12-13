'use strict';

import {
  abrirDekEnvuelta,
  derivarClaveDesdeRecuperacion,
  derivarClavesDesdeContrasena
} from '../cripto.js';
import { llamarBackend } from '../api.js';
import { borrarRegistro, guardarRegistro } from '../db.js';
import { validarContrasena } from '../validacion.js';

/**
 * Crea un elemento HTML con atributos y texto seguro mediante textContent.
 *
 * @param {string} tag Nombre de etiqueta HTML.
 * @param {!Object} [attrs={}] Atributos y propiedades del elemento.
 * @param {string} [texto=''] Texto plano a asignar.
 * @return {!HTMLElement} Elemento creado.
 */
function crearEl_(tag, attrs = {}, texto = '') {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') {
      el.className = v;
    } else if (k === 'dataset' && v && typeof v === 'object') {
      for (const [dk, dv] of Object.entries(v)) {
        el.dataset[dk] = dv;
      }
    } else {
      el.setAttribute(k, String(v));
    }
  }
  if (texto) {
    el.textContent = texto;
  }
  return el;
}

/**
 * Formatea los segundos restantes de bloqueo como MM:SS.
 *
 * @param {number} segundos Segundos restantes.
 * @return {string} Tiempo formateado.
 */
function formatearCuentaAtras_(segundos) {
  const total = Math.max(0, Math.ceil(segundos));
  const mins = Math.floor(total / 60);
  const segs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(segs).padStart(2, '0')}`;
}

/**
 * Renderiza la pantalla de acceso bloqueada y el flujo de recuperacion de contrasena.
 *
 * @param {!HTMLElement} contenedor Contenedor donde se monta la vista.
 * @param {!Object} estado Estado actual de la aplicacion.
 * @param {!Object} acciones Callbacks del controlador principal.
 * @return {function(): void} Funcion de limpieza al desmontar la vista.
 */
export function renderizarAcceso(contenedor, estado, acciones) {
  contenedor.replaceChildren();
  let intervaloBloqueo = null;
  let modoRecuperacion = false;

  const tarjeta = crearEl_('section', { className: 'tarjeta', 'aria-labelledby': 'titulo-acceso' });
  const titulo = crearEl_('h1', { id: 'titulo-acceso', className: 'titulo-seccion' }, 'Acceso');
  tarjeta.appendChild(titulo);

  const avisoBloqueo = crearEl_('div', { className: 'aviso-caja oculto', 'aria-live': 'polite' });
  const mensajeError = crearEl_('p', { className: 'mensaje-error oculto', role: 'alert' });
  tarjeta.appendChild(avisoBloqueo);
  tarjeta.appendChild(mensajeError);

  const formLogin = crearEl_('form', { className: 'form-acceso' });
  const grupoPass = crearEl_('div', { className: 'campo-grupo' });
  const labelPass = crearEl_('label', { for: 'input-clave-acceso' }, 'Contraseña');
  const filaPass = crearEl_('div', { className: 'fila-acciones' });
  const inputPass = crearEl_('input', {
    id: 'input-clave-acceso',
    type: 'password',
    autocomplete: 'off',
    required: 'true'
  });
  const btnMostrar = crearEl_('button', {
    type: 'button',
    className: 'boton-secundario',
    'aria-pressed': 'false'
  }, 'Mostrar');

  filaPass.append(inputPass, btnMostrar);
  grupoPass.append(labelPass, filaPass);

  const btnEntrar = crearEl_('button', {
    type: 'submit',
    className: 'boton-primario'
  }, 'Entrar');

  const btnOlvido = crearEl_('button', {
    type: 'button',
    className: 'boton-secundario'
  }, 'He olvidado la contraseña');

  formLogin.append(grupoPass, btnEntrar, crearEl_('div', { className: 'fila-acciones' }, ''), btnOlvido);
  tarjeta.appendChild(formLogin);

  const formRec = crearEl_('form', { className: 'form-recuperacion oculto' });
  const gCodigo = crearEl_('div', { className: 'campo-grupo' });
  gCodigo.append(
    crearEl_('label', { for: 'input-rec-setup' }, 'Código de instalación'),
    crearEl_('input', { id: 'input-rec-setup', type: 'password', autocomplete: 'off', required: 'true' })
  );
  const gClaveRec = crearEl_('div', { className: 'campo-grupo' });
  gClaveRec.append(
    crearEl_('label', { for: 'input-rec-clave' }, 'Clave de recuperación'),
    crearEl_('input', { id: 'input-rec-clave', type: 'text', autocomplete: 'off', required: 'true' })
  );
  const gNuevaPass = crearEl_('div', { className: 'campo-grupo' });
  gNuevaPass.append(
    crearEl_('label', { for: 'input-rec-nueva' }, 'Nueva contraseña (mínimo 12 caracteres)'),
    crearEl_('input', { id: 'input-rec-nueva', type: 'password', autocomplete: 'off', required: 'true' })
  );

  const accionesRec = crearEl_('div', { className: 'fila-acciones' });
  const btnVolverLogin = crearEl_('button', { type: 'button', className: 'boton-secundario' }, 'Volver');
  const btnConfirmarRec = crearEl_('button', { type: 'submit', className: 'boton-primario' }, 'Restablecer acceso');
  accionesRec.append(btnVolverLogin, btnConfirmarRec);
  formRec.append(gCodigo, gClaveRec, gNuevaPass, accionesRec);
  tarjeta.appendChild(formRec);
  contenedor.appendChild(tarjeta);

  /**
   * Muestra u oculta un mensaje de error en la vista de acceso.
   *
   * @param {string} texto Mensaje a mostrar o vacio para ocultar.
   * @return {void}
   */
  function mostrarError_(texto) {
    if (!texto) {
      mensajeError.textContent = '';
      mensajeError.classList.add('oculto');
      return;
    }
    mensajeError.textContent = texto;
    mensajeError.classList.remove('oculto');
  }

  /**
   * Actualiza la cuenta atras si existe bloqueo activo por intentos fallidos.
   *
   * @param {number} hastaTs Marca de tiempo en ms hasta la que dura el bloqueo.
   * @return {void}
   */
  function actualizarBloqueo_(hastaTs) {
    if (intervaloBloqueo !== null) {
      clearInterval(intervaloBloqueo);
      intervaloBloqueo = null;
    }
    const tick = () => {
      const restMs = hastaTs - Date.now();
      if (restMs <= 0) {
        avisoBloqueo.classList.add('oculto');
        btnEntrar.disabled = false;
        if (intervaloBloqueo !== null) {
          clearInterval(intervaloBloqueo);
          intervaloBloqueo = null;
        }
        return;
      }
      btnEntrar.disabled = true;
      avisoBloqueo.textContent = `Demasiados intentos. Inténtalo de nuevo en ${formatearCuentaAtras_(restMs / 1000)}`;
      avisoBloqueo.classList.remove('oculto');
    };
    tick();
    intervaloBloqueo = setInterval(tick, 1000);
  }

  if (estado.bloqueadoHastaTs && estado.bloqueadoHastaTs > Date.now()) {
    actualizarBloqueo_(estado.bloqueadoHastaTs);
  }

  btnMostrar.addEventListener('click', () => {
    const visible = inputPass.type === 'text';
    inputPass.type = visible ? 'password' : 'text';
    btnMostrar.setAttribute('aria-pressed', String(!visible));
    btnMostrar.textContent = visible ? 'Mostrar' : 'Ocultar';
  });

  btnOlvido.addEventListener('click', () => {
    modoRecuperacion = true;
    mostrarError_('');
    titulo.textContent = 'Recuperar acceso';
    formLogin.classList.add('oculto');
    formRec.classList.remove('oculto');
  });

  btnVolverLogin.addEventListener('click', () => {
    modoRecuperacion = false;
    mostrarError_('');
    titulo.textContent = 'Acceso';
    formRec.classList.add('oculto');
    formLogin.classList.remove('oculto');
  });

  formLogin.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    mostrarError_('');
    const pass = inputPass.value;
    if (!pass) {
      mostrarError_('Introduce tu contraseña.');
      return;
    }

    btnEntrar.disabled = true;
    try {
      const salesResp = await llamarBackend('auth.salts', {}, { esPublica: true });
      if (!salesResp.ok || !salesResp.data) {
        if (salesResp.code === 'AUTH_LOCKED' && salesResp.retry_after_s) {
          actualizarBloqueo_(Date.now() + Number(salesResp.retry_after_s) * 1000);
        }
        mostrarError_(salesResp.message || 'No se han podido obtener los parámetros de acceso.');
        return;
      }

      const { kdf_salt, auth_salt, iteraciones } = salesResp.data;
      const iters = Number(iteraciones) || 600000;
      const { kek } = await derivarClavesDesdeContrasena(pass, kdf_salt, iters);
      const { proofHex } = await derivarClavesDesdeContrasena(pass, auth_salt, iters);
      inputPass.value = '';

      const loginResp = await llamarBackend('auth.login', { proof: proofHex }, { esPublica: true });
      if (!loginResp.ok || !loginResp.data) {
        if (loginResp.code === 'AUTH_LOCKED') {
          const segs = Number(loginResp.retry_after_s) || 900;
          actualizarBloqueo_(Date.now() + segs * 1000);
        } else {
          mostrarError_('Vuelve a introducir tu contraseña');
        }
        return;
      }

      const { token, secreto, expira_en, dek_envuelta_pw } = loginResp.data;
      const dek = await abrirDekEnvuelta(dek_envuelta_pw, kek, 'env:pw', false);
      await guardarRegistro('meta', {
        clave: 'sesion',
        valor: { token, secreto, expira_en }
      });
      await guardarRegistro('meta', {
        clave: 'dek',
        valor: dek
      });
      await borrarRegistro('meta', 'bloqueo_hasta');

      await acciones.alAutenticar({
        dek,
        sesion: { token, secreto, expira_en }
      });
    } catch (_err) {
      mostrarError_('Vuelve a introducir tu contraseña');
    } finally {
      if (!avisoBloqueo.classList.contains('oculto')) {
        btnEntrar.disabled = true;
      } else {
        btnEntrar.disabled = false;
      }
    }
  });

  formRec.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    mostrarError_('');
    const setupCode = document.getElementById('input-rec-setup').value.trim();
    const claveRecTexto = document.getElementById('input-rec-clave').value.trim();
    const nuevaPass = document.getElementById('input-rec-nueva').value;

    const validPass = validarContrasena(nuevaPass);
    if (!validPass.valida) {
      mostrarError_(validPass.motivo);
      return;
    }

    btnConfirmarRec.disabled = true;
    try {
      const salesResp = await llamarBackend('auth.salts', {}, { esPublica: true });
      if (!salesResp.ok || !salesResp.data) {
        mostrarError_(salesResp.message || 'No se han podido consultar los parámetros.');
        return;
      }
      const { kdf_salt, auth_salt, iteraciones } = salesResp.data;
      const iters = Number(iteraciones) || 600000;

      const recResp = await llamarBackend(
        'auth.recuperar',
        { setup_code: setupCode },
        { esPublica: true }
      );
      if (!recResp.ok || !recResp.data || !recResp.data.dek_envuelta_rec) {
        mostrarError_(recResp.message || 'No ha sido posible iniciar la recuperación.');
        return;
      }

      const claveRec = await derivarClaveDesdeRecuperacion(claveRecTexto, kdf_salt, iters);
      const dekExportable = await abrirDekEnvuelta(recResp.data.dek_envuelta_rec, claveRec, 'env:rec', true);
      const { kek: nuevaKek } = await derivarClavesDesdeContrasena(nuevaPass, kdf_salt, iters);
      const { proofHex: nuevaProof } = await derivarClavesDesdeContrasena(nuevaPass, auth_salt, iters);
      const { envolverDek } = await import('../cripto.js');
      const dekEnvueltaNueva = await envolverDek(dekExportable, nuevaKek, 'env:pw');

      const loginTemporal = recResp.data.sesion_temporal || null;
      if (!loginTemporal || !loginTemporal.token || !loginTemporal.secreto) {
        mostrarError_('La recuperación requiere sesión activa para cambiar la clave.');
        return;
      }

      const cambioResp = await llamarBackend(
        'auth.cambiar_clave',
        {
          proof_nueva: nuevaProof,
          dek_envuelta_nueva: dekEnvueltaNueva
        },
        loginTemporal
      );
      if (!cambioResp.ok) {
        mostrarError_(cambioResp.message || 'No se pudo actualizar la contraseña.');
        return;
      }

      modoRecuperacion = false;
      titulo.textContent = 'Acceso';
      formRec.classList.add('oculto');
      formLogin.classList.remove('oculto');
      mostrarError_('Contraseña actualizada. Inicia sesión con tu nueva contraseña.');
    } catch (_err) {
      mostrarError_('No se ha podido completar la recuperación.');
    } finally {
      btnConfirmarRec.disabled = false;
    }
  });

  return () => {
    if (intervaloBloqueo !== null) {
      clearInterval(intervaloBloqueo);
    }
  };
}