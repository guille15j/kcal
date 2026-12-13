'use strict';

const NOMBRE_BD = 'control_calorico_db';
const VERSION_BD = 1;
const ALMACENES = ['cache', 'cola', 'meta'];

/**
 * Abre o crea la base de datos IndexedDB con los almacenes cache, cola y meta.
 *
 * @return {!Promise<!IDBDatabase>} Instancia abierta de IndexedDB.
 */
export function abrirBaseDatos() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(NOMBRE_BD, VERSION_BD);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('cache')) {
        const cacheStore = db.createObjectStore('cache', { keyPath: 'clave' });
        cacheStore.createIndex('pestana', 'pestana', { unique: false });
      }
      if (!db.objectStoreNames.contains('cola')) {
        db.createObjectStore('cola', { keyPath: 'op_id' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'clave' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('ERROR_INDEXEDDB'));
  });
}

/**
 * Lee un registro de un almacen de IndexedDB por clave primaria.
 *
 * @param {string} almacen Nombre del almacen (cache, cola o meta).
 * @param {string} clave Clave primaria del registro.
 * @return {!Promise<*>} Registro encontrado o undefined.
 */
export async function leerRegistro(almacen, clave) {
  if (ALMACENES.indexOf(almacen) === -1) {
    throw new Error('ALMACEN_INVALIDO');
  }
  const db = await abrirBaseDatos();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(almacen, 'readonly');
    const store = tx.objectStore(almacen);
    const req = store.get(clave);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('ERROR_LECTURA_IDB'));
  });
}

/**
 * Guarda o reemplaza un registro en el almacen indicado de IndexedDB.
 *
 * @param {string} almacen Nombre del almacen (cache, cola o meta).
 * @param {!Object} valor Objeto a persistir.
 * @return {!Promise<void>} Promesa resuelta al completar la escritura.
 */
export async function guardarRegistro(almacen, valor) {
  if (ALMACENES.indexOf(almacen) === -1) {
    throw new Error('ALMACEN_INVALIDO');
  }
  const db = await abrirBaseDatos();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(almacen, 'readwrite');
    const store = tx.objectStore(almacen);
    store.put(valor);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('ERROR_ESCRITURA_IDB'));
  });
}

/**
 * Elimina un registro de un almacen por su clave primaria.
 *
 * @param {string} almacen Nombre del almacen.
 * @param {string} clave Clave primaria a borrar.
 * @return {!Promise<void>} Promesa resuelta al borrar el registro.
 */
export async function borrarRegistro(almacen, clave) {
  if (ALMACENES.indexOf(almacen) === -1) {
    throw new Error('ALMACEN_INVALIDO');
  }
  const db = await abrirBaseDatos();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(almacen, 'readwrite');
    const store = tx.objectStore(almacen);
    store.delete(clave);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('ERROR_BORRADO_IDB'));
  });
}

/**
 * Lista todos los registros almacenados en una tienda de IndexedDB.
 *
 * @param {string} almacen Nombre del almacen.
 * @return {!Promise<!Array<!Object>>} Lista de registros.
 */
export async function listarRegistros(almacen) {
  if (ALMACENES.indexOf(almacen) === -1) {
    throw new Error('ALMACEN_INVALIDO');
  }
  const db = await abrirBaseDatos();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(almacen, 'readonly');
    const store = tx.objectStore(almacen);
    const req = store.getAll();
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(req.error || new Error('ERROR_LISTADO_IDB'));
  });
}

/**
 * Borra todos los registros de los almacenes locales cache, cola y meta.
 *
 * @return {!Promise<void>} Promesa resuelta al vaciar los almacenes.
 */
export async function borrarTodosLosDatosLocales() {
  const db = await abrirBaseDatos();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ALMACENES, 'readwrite');
    for (const nombre of ALMACENES) {
      tx.objectStore(nombre).clear();
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('ERROR_LIMPIEZA_IDB'));
  });
}