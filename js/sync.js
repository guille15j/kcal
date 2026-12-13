'use strict';

import { llamarBackend, generarUuidV4 } from './api.js';
import {
  borrarRegistro,
  guardarRegistro,
  leerRegistro,
  listarRegistros
} from './db.js';
import { actualizarEstado, obtenerEstado } from './store.js';

const LOTE_PUSH_MAX = 25;
const BACKOFF_INICIAL_MS = 2000;
const BACKOFF_MAX_MS = 300000;

let esperaActualMs = BACKOFF_INICIAL_MS;
let timerReintento = null;
let bucleActivo = false;

/**
 * Obtiene o crea el identificador persistente del dispositivo en el almacen meta.
 *
 * @return {!Promise<string>} UUID v4 del dispositivo.
 */
export async function obtenerDeviceId() {
  const actual = await leerRegistro('meta', 'device_id');
  if (actual && typeof actual.valor === 'string' && actual.valor.length > 0) {
    actualizarEstado({ deviceId: actual.valor });
    return actual.valor;
  }
  const nuevoId = generarUuidV4();
  await guardarRegistro('meta', { clave: 'device_id', valor: nuevoId });
  actualizarEstado({ deviceId: nuevoId });
  return nuevoId;
}

/**
 * Actualiza en el estado el contador de operaciones pendientes en la cola local.
 *
 * @return {!Promise<number>} Numero de operaciones en cola.
 */
export async function refrescarContadorPendientes() {
  const ops = await listarRegistros('cola');
  const count = ops.length;
  actualizarEstado({ pendientesCount: count });
  return count;
}

/**
 * Guarda una operacion cifrada con actualizacion optimista en cache y la encola para sincronizar.
 *
 * @param {!Object} params Parametros de la operacion (pestana, accion, id, version, fecha_dia, blob, filaCompleta).
 * @return {!Promise<!Object>} Operacion encolada.
 */
export async function encolarOperacion(params) {
  const opId = params.op_id || generarUuidV4();
  const claveCache = `${params.pestana}:${params.id}`;

  if (params.filaCompleta) {
    await guardarRegistro('cache', {
      clave: claveCache,
      pestana: params.pestana,
      fila: params.filaCompleta
    });
  }

  const operacion = {
    op_id: opId,
    pestana: params.pestana,
    accion: params.accion,
    id: params.id,
    version: params.version,
    fecha_dia: params.fecha_dia || '',
    blob: params.blob,
    intentos: 0,
    estado: 'pendiente',
    ultimoError: '',
    creadoEn: new Date().toISOString()
  };

  await guardarRegistro('cola', operacion);
  await refrescarContadorPendientes();
  void sincronizarAhora();
  return operacion;
}

/**
 * Resuelve un conflicto de concurrencia segun la regla de actualizado_en mas reciente y borrado prevalente.
 *
 * @param {!Object} opLocal Operacion local en conflicto.
 * @param {!Object} filaServidor Fila actual devuelta por el servidor.
 * @return {!Promise<boolean>} Verdadero si se reencola con version incrementada.
 */
async function resolverConflicto_(opLocal, filaServidor) {
  const claveCache = `${opLocal.pestana}:${opLocal.id}`;
  const actualLocal = await leerRegistro('cache', claveCache);
  const filaLocal = actualLocal ? actualLocal.fila : null;

  const tsServidor = Date.parse(filaServidor.actualizado_en || 0);
  const tsLocal = Date.parse((filaLocal && filaLocal.actualizado_en) || opLocal.creadoEn || 0);
  const borradoServidor = Number(filaServidor.eliminado) === 1;
  const borradoLocal = opLocal.accion === 'delete' || (filaLocal && Number(filaLocal.eliminado) === 1);

  let ganaServidor = false;
  if (borradoServidor && !borradoLocal && tsServidor >= tsLocal) {
    ganaServidor = true;
  } else if (borradoLocal && !borradoServidor && tsLocal >= tsServidor) {
    ganaServidor = false;
  } else {
    ganaServidor = tsServidor > tsLocal;
  }

  if (ganaServidor) {
    await guardarRegistro('cache', {
      clave: claveCache,
      pestana: opLocal.pestana,
      fila: filaServidor
    });
    await borrarRegistro('cola', opLocal.op_id);
    return false;
  }

  const nuevaVersion = Number(filaServidor.version || 0) + 1;
  const ahoraIso = new Date().toISOString();
  const filaActualizada = {
    ...(filaLocal || {}),
    id: opLocal.id,
    fecha_dia: opLocal.fecha_dia || (filaLocal && filaLocal.fecha_dia) || '',
    creado_en: (filaLocal && filaLocal.creado_en) || filaServidor.creado_en || ahoraIso,
    actualizado_en: ahoraIso,
    version: nuevaVersion,
    eliminado: opLocal.accion === 'delete' ? 1 : 0,
    blob: opLocal.blob
  };

  await guardarRegistro('cache', {
    clave: claveCache,
    pestana: opLocal.pestana,
    fila: filaActualizada
  });

  await guardarRegistro('cola', {
    ...opLocal,
    op_id: generarUuidV4(),
    version: nuevaVersion,
    estado: 'pendiente',
    ultimoError: ''
  });
  await borrarRegistro('cola', opLocal.op_id);
  return true;
}

/**
 * Envia operaciones pendientes en lotes de hasta 25 mediante sync.push.
 *
 * @param {!Object} sesion Credenciales activas de sesion.
 * @return {!Promise<{ok: boolean, reintentable: boolean}>} Resultado del envio.
 */
async function empujarCola_(sesion) {
  const pendientes = await listarRegistros('cola');
  const elegibles = pendientes.filter((op) => op.estado !== 'error');
  if (elegibles.length === 0) {
    return { ok: true, reintentable: false };
  }

  for (let i = 0; i < elegibles.length; i += LOTE_PUSH_MAX) {
    const lote = elegibles.slice(i, i + LOTE_PUSH_MAX);
    const operacionesPayload = lote.map((op) => ({
      op_id: op.op_id,
      pestaña: op.pestana,
      accion: op.accion,
      id: op.id,
      version: op.version,
      fecha_dia: op.fecha_dia,
      blob: op.blob
    }));

    const resp = await llamarBackend('sync.push', { operaciones: operacionesPayload }, sesion);
    if (!resp.ok) {
      if (resp.code === 'AUTH_REQUIRED' || resp.code === 'AUTH_INVALID') {
        actualizarEstado({ autenticado: false, dek: null, sesion: null, ruta: '#/acceso' });
        return { ok: false, reintentable: false };
      }
      if (resp.code === 'BAD_REQUEST') {
        for (const op of lote) {
          await guardarRegistro('cola', {
            ...op,
            estado: 'error',
            ultimoError: resp.message || 'BAD_REQUEST'
          });
        }
        actualizarEstado({ ultimoErrorSync: resp.message || 'Error en operación pendiente.' });
        return { ok: false, reintentable: false };
      }
      return { ok: false, reintentable: true };
    }

    const resultados = (resp.data && resp.data.resultados) || [];
    for (let idx = 0; idx < lote.length; idx++) {
      const op = lote[idx];
      const resOp = resultados[idx] || { estado: 'ok' };
      if (resOp.estado === 'ok' || resOp.estado === 'duplicada') {
        await borrarRegistro('cola', op.op_id);
      } else if (resOp.estado === 'conflicto' && resOp.fila_servidor) {
        await resolverConflicto_(op, resOp.fila_servidor);
      } else if (resOp.estado === 'error') {
        await guardarRegistro('cola', {
          ...op,
          estado: 'error',
          ultimoError: resOp.mensaje || 'Error al sincronizar'
        });
      }
    }
  }

  return { ok: true, reintentable: false };
}

/**
 * Descarga cambios desde el cursor actual mediante sync.pull paginado.
 *
 * @param {!Object} sesion Credenciales activas de sesion.
 * @return {!Promise<{ok: boolean, reintentable: boolean}>} Resultado de la descarga.
 */
async function tirarCambios_(sesion) {
  let cursorMeta = await leerRegistro('meta', 'cursor_sync');
  let cursor = (cursorMeta && cursorMeta.valor) || '';
  let hayMas = true;

  while (hayMas) {
    const resp = await llamarBackend('sync.pull', { desde: cursor }, sesion);
    if (!resp.ok) {
      if (resp.code === 'AUTH_REQUIRED' || resp.code === 'AUTH_INVALID') {
        actualizarEstado({ autenticado: false, dek: null, sesion: null, ruta: '#/acceso' });
        return { ok: false, reintentable: false };
      }
      return { ok: false, reintentable: true };
    }

    const data = resp.data || {};
    const cambiosPorPestana = data.filas || {};
    for (const [pestana, filas] of Object.entries(cambiosPorPestana)) {
      if (!Array.isArray(filas)) {
        continue;
      }
      for (const fila of filas) {
        if (!fila || !fila.id) {
          continue;
        }
        await guardarRegistro('cache', {
          clave: `${pestana}:${fila.id}`,
          pestana,
          fila
        });
      }
    }

    if (typeof data.cursor === 'string' && data.cursor.length > 0) {
      cursor = data.cursor;
      await guardarRegistro('meta', { clave: 'cursor_sync', valor: cursor });
      actualizarEstado({ cursorSync: cursor });
    }
    hayMas = Boolean(data.hay_mas);
  }

  return { ok: true, reintentable: false };
}

/**
 * Programa un reintento con espera exponencial (2s hasta 300s).
 *
 * @return {void}
 */
function programarReintento_() {
  if (timerReintento !== null) {
    clearTimeout(timerReintento);
  }
  const demora = esperaActualMs;
  esperaActualMs = Math.min(BACKOFF_MAX_MS, esperaActualMs * 2);
  timerReintento = setTimeout(() => {
    timerReintento = null;
    void sincronizarAhora();
  }, demora);
}

/**
 * Ejecuta un ciclo completo de sincronizacion: primero push y despues pull.
 *
 * @return {!Promise<void>} Promesa resuelta al terminar el ciclo.
 */
export async function sincronizarAhora() {
  const estado = obtenerEstado();
  await refrescarContadorPendientes();

  if (bucleActivo || !estado.autenticado || !estado.sesion) {
    return;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    actualizarEstado({ enLinea: false });
    return;
  }

  bucleActivo = true;
  actualizarEstado({ sincronizando: true, enLinea: true });

  try {
    const pushRes = await empujarCola_(estado.sesion);
    if (!pushRes.ok) {
      if (pushRes.reintentable) {
        programarReintento_();
      }
      return;
    }

    const pullRes = await tirarCambios_(estado.sesion);
    if (!pullRes.ok) {
      if (pullRes.reintentable) {
        programarReintento_();
      }
      return;
    }

    esperaActualMs = BACKOFF_INICIAL_MS;
    actualizarEstado({ ultimoErrorSync: '' });
  } finally {
    bucleActivo = false;
    actualizarEstado({ sincronizando: false });
    await refrescarContadorPendientes();
  }
}