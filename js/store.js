'use strict';

const estadoInicial = {
  ruta: '#/inicio',
  autenticado: false,
  requiereSetup: false,
  bloqueadoHastaTs: 0,
  dek: null,
  sesion: null,
  deviceId: '',
  cursorSync: '',
  enLinea: typeof navigator !== 'undefined' ? navigator.onLine : true,
  sincronizando: false,
  pendientesCount: 0,
  ultimoErrorSync: '',
  actualizacionDisponible: false
};

let estadoActual = { ...estadoInicial };
const oyentes = new Set();

/**
 * Devuelve una copia superficial del estado actual de la aplicacion.
 *
 * @return {!Object} Estado actual.
 */
export function obtenerEstado() {
  return { ...estadoActual };
}

/**
 * Actualiza campos del estado y notifica a los suscriptores registrados.
 *
 * @param {!Object} cambios Campos parciales a fusionar en el estado.
 * @return {void}
 */
export function actualizarEstado(cambios) {
  estadoActual = { ...estadoActual, ...cambios };
  for (const fn of oyentes) {
    fn(obtenerEstado());
  }
}

/**
 * Registra una funcion oyente que se ejecutara ante cambios en el estado.
 *
 * @param {function(!Object): void} listener Funcion receptora del nuevo estado.
 * @return {function(): void} Funcion para cancelar la suscripcion.
 */
export function suscribirEstado(listener) {
  oyentes.add(listener);
  return () => oyentes.delete(listener);
}