'use strict';

import { CONSTANTES_APP } from './constantes.js';
import { TEXTOS } from './textos.js';

const REGEX_UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REGEX_FECHA_DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Comprueba si un valor es un UUID v4 valido.
 *
 * @param {*} valor Valor a comprobar.
 * @return {boolean} Verdadero si cumple el formato UUID v4.
 */
export function esUuidV4(valor) {
  return typeof valor === 'string' && REGEX_UUID_V4.test(valor);
}

/**
 * Valida la politica minima de contrasena (longitud >= 12 y fuera de lista comun).
 *
 * @param {string} contrasena Contrasena candidata.
 * @return {{valida: boolean, motivo: string}} Resultado de validacion.
 */
export function validarContrasena(contrasena) {
  if (typeof contrasena !== 'string' || contrasena.length < CONSTANTES_APP.LONGITUD_MIN_CONTRASENA) {
    return { valida: false, motivo: TEXTOS.errorContrasenaCorta };
  }
  const normalizada = contrasena.trim().toLowerCase();
  if (CONSTANTES_APP.CONTRASENAS_COMUNES.indexOf(normalizada) !== -1) {
    return { valida: false, motivo: TEXTOS.errorContrasenaComun };
  }
  return { valida: true, motivo: '' };
}

/**
 * Valida y normaliza un objeto de comida antes de cifrarlo.
 *
 * @param {!Object} comida Objeto de comida a validar.
 * @return {{valido: boolean, errores: !Array<string>}} Resultado de validacion.
 */
export function validarBlobComida(comida) {
  const errores = [];
  if (!comida || typeof comida !== 'object') {
    return { valido: false, errores: ['COMIDA_INVALIDA'] };
  }
  if (typeof comida.nombre !== 'string' || comida.nombre.trim().length === 0 || comida.nombre.length > 200) {
    errores.push('NOMBRE_COMIDA_INVALIDO');
  }
  if (CONSTANTES_APP.FRANJAS_COMIDA.indexOf(comida.franja) === -1) {
    errores.push('FRANJA_INVALIDA');
  }
  if (CONSTANTES_APP.ORIGENES_COMIDA.indexOf(comida.origen) === -1) {
    errores.push('ORIGEN_INVALIDO');
  }
  const kcal = Number(comida.kcal);
  if (!Number.isFinite(kcal) || kcal < 0 || kcal > 5000) {
    errores.push('KCAL_INVALIDA');
  }
  for (const campo of ['proteina_g', 'carbohidratos_g', 'grasas_g']) {
    const val = Number(comida[campo]);
    if (!Number.isFinite(val) || val < 0 || val > 1000) {
      errores.push(`${campo.toUpperCase()}_INVALIDO`);
    }
  }
  if (comida.confianza !== undefined && comida.confianza !== null &&
      CONSTANTES_APP.CONFIANZAS_ESTIMACION.indexOf(comida.confianza) === -1) {
    errores.push('CONFIANZA_INVALIDA');
  }
  if (comida.ingredientes !== undefined && !Array.isArray(comida.ingredientes)) {
    errores.push('INGREDIENTES_INVALIDOS');
  }
  return { valido: errores.length === 0, errores };
}

/**
 * Valida la estructura de un blob de perfil de usuario.
 *
 * @param {!Object} perfil Objeto de perfil.
 * @return {{valido: boolean, errores: !Array<string>}} Resultado de validacion.
 */
export function validarBlobPerfil(perfil) {
  const errores = [];
  if (!perfil || typeof perfil !== 'object') {
    return { valido: false, errores: ['PERFIL_INVALIDO'] };
  }
  if (perfil.sexo !== 'hombre' && perfil.sexo !== 'mujer') {
    errores.push('SEXO_INVALIDO');
  }
  if (typeof perfil.fecha_nacimiento !== 'string' || !REGEX_FECHA_DIA.test(perfil.fecha_nacimiento)) {
    errores.push('FECHA_NACIMIENTO_INVALIDA');
  }
  const altura = Number(perfil.altura_cm);
  if (!Number.isFinite(altura) || altura < CONSTANTES_APP.ALTURA_MIN_CM || altura > CONSTANTES_APP.ALTURA_MAX_CM) {
    errores.push('ALTURA_INVALIDA');
  }
  if (!CONSTANTES_APP.FACTORES_ACTIVIDAD[perfil.actividad]) {
    errores.push('ACTIVIDAD_INVALIDA');
  }
  if (['perder', 'mantener', 'ganar'].indexOf(perfil.objetivo) === -1) {
    errores.push('OBJETIVO_INVALIDO');
  }
  if (['suave', 'moderado'].indexOf(perfil.ritmo) === -1) {
    errores.push('RITMO_INVALIDO');
  }
  const pesoInicial = Number(perfil.peso_inicial_kg);
  if (!Number.isFinite(pesoInicial) || pesoInicial < CONSTANTES_APP.PESO_MIN_KG || pesoInicial > CONSTANTES_APP.PESO_MAX_KG) {
    errores.push('PESO_INICIAL_INVALIDO');
  }
  return { valido: errores.length === 0, errores };
}

/**
 * Valida una fila de entidad antes de enviar a sincronizacion.
 *
 * @param {!Object} fila Metadatos y blob cifrado de la fila.
 * @return {{valido: boolean, errores: !Array<string>}} Resultado de validacion.
 */
export function validarFilaSincronizacion(fila) {
  const errores = [];
  if (!fila || typeof fila !== 'object') {
    return { valido: false, errores: ['FILA_INVALIDA'] };
  }
  if (fila.pestana === 'Perfil') {
    if (fila.id !== 'perfil') {
      errores.push('ID_PERFIL_INVALIDO');
    }
  } else if (typeof fila.id !== 'string' || fila.id.trim().length === 0 || fila.id.length > 120) {
    errores.push('ID_ENTIDAD_INVALIDO');
  }
  if (!Number.isInteger(fila.version) || fila.version < 1) {
    errores.push('VERSION_INVALIDA');
  }
  if (typeof fila.blob !== 'string' || fila.blob.length === 0 || fila.blob.length > CONSTANTES_APP.MAX_BLOB_CHARS) {
    errores.push('BLOB_INVALIDO');
  }
  return { valido: errores.length === 0, errores };
}