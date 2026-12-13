'use strict';

const CACHE_CASCARON = 'calorias-cascaron-v3';
const ARCHIVOS_CASCARON = [
  './',
  './index.html',
  './manifest.webmanifest',
  './config.js',
  './css/tokens.css',
  './css/base.css',
  './css/componentes.css',
  './js/constantes.js',
  './js/textos.js',
  './js/cripto.js',
  './js/calculos.js',
  './js/dia.js',
  './js/validacion.js',
  './js/db.js',
  './js/api.js',
  './js/store.js',
  './js/sync.js',
  './js/main.js',
  './js/vistas/acceso.js',
  './js/vistas/onboarding.js'
];

/**
 * Instala el Service Worker y almacena en cache unicamente los archivos estaticos del cascaron.
 *
 * @param {!ExtendableEvent} event Evento de instalacion del Service Worker.
 * @return {!Promise<void>} Promesa resuelta al completar la precarga.
 */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_CASCARON).then((cache) => cache.addAll(ARCHIVOS_CASCARON))
  );
});

/**
 * Elimina caches de versiones anteriores del cascaron al activarse.
 *
 * @param {!ExtendableEvent} event Evento de activacion del Service Worker.
 * @return {!Promise<void>} Promesa resuelta al limpiar caches obsoletas.
 */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((claves) =>
      Promise.all(
        claves
          .filter((clave) => clave !== CACHE_CASCARON)
          .map((clave) => caches.delete(clave))
      )
    )
  );
});

/**
 * Responde peticiones del cascaron con estrategia cache primero y nunca guarda respuestas del backend.
 *
 * @param {!FetchEvent} event Evento de intercepcion de red.
 * @return {void}
 */
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(event.request);
    })
  );
});

/**
 * Escucha mensajes de control para activar inmediatamente una nueva version del Service Worker.
 *
 * @param {!ExtendableMessageEvent} event Mensaje recibido por el Service Worker.
 * @return {void}
 */
self.addEventListener('message', (event) => {
  if (event.data && event.data.tipo === 'ACTIVAR_ACTUALIZACION') {
    self.skipWaiting();
  }
});