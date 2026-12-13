'use strict';

import { CONFIG_PUBLICA } from '../config.js';
import { abrirBaseDatos, borrarTodosLosDatosLocales, leerRegistro } from './db.js';
import { actualizarEstado, obtenerEstado, suscribirEstado } from './store.js';
import { obtenerDeviceId, refrescarContadorPendientes, sincronizarAhora } from './sync.js';
import { renderizarAcceso } from './vistas/acceso.js';
import { renderizarOnboarding } from './vistas/onboarding.js';

const INTERVALO_SYNC_MS = 5 * 60 * 1000;
let limpiarVistaActual = null;
let workerPendiente = null;

/**
 * Crea un elemento HTML seguro con texto plano.
 *
 * @param {string} tag Etiqueta HTML.
 * @param {!Object} [attrs={}] Atributos del elemento.
 * @param {string} [texto=''] Texto visible.
 * @return {!HTMLElement} Elemento creado.
 */
function crearEl_(tag, attrs = {}, texto = '') {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') {
      el.className = v;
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
 * Renderiza la cabecera con el indicador de estado de sincronizacion.
 *
 * @param {!HTMLElement} cabecera Contenedor de cabecera.
 * @param {!Object} estado Estado actual.
 * @return {void}
 */
function renderizarCabecera_(cabecera, estado) {
  cabecera.replaceChildren();
  const titulo = crearEl_('span', { className: 'cabecera-titulo' }, 'Control Calórico');
  let textoSync = 'Sincronizado';
  if (!estado.enLinea) {
    textoSync = 'Sin conexión';
  } else if (estado.sincronizando) {
    textoSync = 'Sincronizando';
  } else if (estado.pendientesCount > 0) {
    textoSync = `Pendiente (${estado.pendientesCount})`;
  }
  const estadoEl = crearEl_('span', { className: 'estado-sync' }, textoSync);
  cabecera.append(titulo, estadoEl);
}

/**
 * Renderiza la barra de navegacion inferior de 5 elementos.
 *
 * @param {!HTMLElement} nav Contenedor de navegacion.
 * @param {!Object} estado Estado actual.
 * @return {void}
 */
function renderizarNav_(nav, estado) {
  nav.replaceChildren();
  if (!estado.autenticado) {
    nav.classList.add('oculto');
    return;
  }
  nav.classList.remove('oculto');

  const items = [
    { hash: '#/inicio', texto: 'Inicio', clase: 'boton-nav' },
    { hash: '#/diario', texto: 'Diario', clase: 'boton-nav' },
    { hash: '#/anadir', texto: 'Añadir', clase: 'boton-nav boton-nav-anadir' },
    { hash: '#/progreso', texto: 'Progreso', clase: 'boton-nav' },
    { hash: '#/mas', texto: 'Más', clase: 'boton-nav' }
  ];

  for (const item of items) {
    const btn = crearEl_('button', { type: 'button', className: item.clase }, item.texto);
    if (estado.ruta === item.hash) {
      btn.setAttribute('aria-current', 'page');
    }
    btn.addEventListener('click', () => {
      window.location.hash = item.hash;
    });
    nav.appendChild(btn);
  }
}

/**
 * Dibuja la vista correspondiente al estado y a la ruta hash actual.
 *
 * @param {!Object} estado Estado global de la aplicacion.
 * @return {void}
 */
function renderizarApp_(estado) {
  const cabecera = document.getElementById('cabecera-app');
  const main = document.getElementById('vista-principal');
  const nav = document.getElementById('barra-navegacion');
  if (!cabecera || !main || !nav) {
    return;
  }

  renderizarCabecera_(cabecera, estado);
  renderizarNav_(nav, estado);

  if (typeof limpiarVistaActual === 'function') {
    limpiarVistaActual();
    limpiarVistaActual = null;
  }

  const acciones = {
    alAutenticar: async ({ dek, sesion }) => {
      actualizarEstado({ autenticado: true, requiereSetup: false, dek, sesion, ruta: '#/inicio' });
      window.location.hash = '#/inicio';
      await sincronizarAhora();
    },
    alCompletarOnboarding: async (dek) => {
      const sesionGuardada = await leerRegistro('meta', 'sesion');
      actualizarEstado({
        autenticado: true,
        requiereSetup: false,
        dek,
        sesion: sesionGuardada ? sesionGuardada.valor : null,
        ruta: '#/inicio'
      });
      window.location.hash = '#/inicio';
      await sincronizarAhora();
    },
    cerrarSesion: async () => {
      await borrarTodosLosDatosLocales();
      actualizarEstado({
        autenticado: false,
        dek: null,
        sesion: null,
        pendientesCount: 0,
        ruta: '#/acceso'
      });
      window.location.hash = '#/acceso';
    }
  };

  if (estado.requiereSetup || estado.ruta === '#/onboarding') {
    limpiarVistaActual = renderizarOnboarding(main, estado, acciones);
  } else if (!estado.autenticado || estado.ruta === '#/acceso') {
    limpiarVistaActual = renderizarAcceso(main, estado, acciones);
  } else {
    main.replaceChildren();
    const seccion = crearEl_('section', { className: 'tarjeta' });
    seccion.append(
      crearEl_('h1', { className: 'titulo-seccion' }, `Vista ${estado.ruta.replace('#/', '') || 'inicio'}`),
      crearEl_('p', { className: 'texto-ayuda' }, `Versión ${CONFIG_PUBLICA.APP_VERSION} · Sesión cifrada activa.`)
    );
    main.appendChild(seccion);
  }
}

/**
 * Muestra el aviso de version nueva del cascaron cuando el Service Worker lo notifica.
 *
 * @param {!ServiceWorker} worker Instancia en espera.
 * @return {void}
 */
function mostrarAvisoActualizacion_(worker) {
  workerPendiente = worker;
  const banner = document.getElementById('aviso-actualizacion');
  if (!banner) {
    return;
  }
  banner.replaceChildren();
  const texto = crearEl_('span', {}, 'Hay una versión nueva');
  const btn = crearEl_('button', { type: 'button', className: 'boton-primario' }, 'Actualizar');
  btn.addEventListener('click', () => {
    if (workerPendiente) {
      workerPendiente.postMessage({ tipo: 'ACTIVAR_ACTUALIZACION' });
    }
  });
  banner.append(texto, btn);
  banner.classList.remove('oculto');
  actualizarEstado({ actualizacionDisponible: true });
}

/**
 * Registra el Service Worker y vigila actualizaciones del cascaron.
 *
 * @return {!Promise<void>} Promesa resuelta al registrar el Service Worker.
 */
async function registrarServiceWorker_() {
  if (!('serviceWorker' in navigator)) {
    return;
  }
  const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
  if (reg.waiting) {
    mostrarAvisoActualizacion_(reg.waiting);
  }
  reg.addEventListener('updatefound', () => {
    const nuevo = reg.installing;
    if (!nuevo) {
      return;
    }
    nuevo.addEventListener('statechange', () => {
      if (nuevo.state === 'installed' && navigator.serviceWorker.controller) {
        mostrarAvisoActualizacion_(nuevo);
      }
    });
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    window.location.reload();
  });
}

/**
 * Arranca la aplicacion, restaura la sesion local si existe y configura los disparadores de sincronizacion.
 *
 * @return {!Promise<void>} Promesa resuelta tras el arranque inicial.
 */
async function iniciarApp() {
  await abrirBaseDatos();
  await obtenerDeviceId();
  await refrescarContadorPendientes();

  const [dekReg, sesionReg, bloqueoReg] = await Promise.all([
    leerRegistro('meta', 'dek'),
    leerRegistro('meta', 'sesion'),
    leerRegistro('meta', 'bloqueo_hasta')
  ]);

  const hashInicial = window.location.hash || '#/inicio';
  const requiereSetup = hashInicial === '#/onboarding' && !(dekReg && dekReg.valor);
  const bloqueoTs = bloqueoReg && typeof bloqueoReg.valor === 'number' ? bloqueoReg.valor : 0;
  const tieneSesionValida = Boolean(
    dekReg && dekReg.valor && sesionReg && sesionReg.valor && sesionReg.valor.token
  );

  actualizarEstado({
    ruta: hashInicial,
    requiereSetup,
    autenticado: tieneSesionValida,
    dek: tieneSesionValida ? dekReg.valor : null,
    sesion: tieneSesionValida ? sesionReg.valor : null,
    bloqueadoHastaTs: bloqueoTs
  });

  suscribirEstado(renderizarApp_);
  renderizarApp_(obtenerEstado());

  window.addEventListener('hashchange', () => {
    actualizarEstado({ ruta: window.location.hash || '#/inicio' });
  });
  window.addEventListener('online', () => {
    actualizarEstado({ enLinea: true });
    void sincronizarAhora();
  });
  window.addEventListener('offline', () => {
    actualizarEstado({ enLinea: false });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void sincronizarAhora();
    }
  });

  setInterval(() => {
    void sincronizarAhora();
  }, INTERVALO_SYNC_MS);

  void registrarServiceWorker_();
  if (tieneSesionValida) {
    void sincronizarAhora();
  }
}

void iniciarApp();