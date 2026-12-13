'use strict';

import { CONFIG_PUBLICA } from '../config.js';

const TIMEOUT_ESTANDAR_MS = 15000;
const TIMEOUT_IA_MS = 30000;

/**
 * Genera un identificador UUID v4 en el cliente.
 *
 * @return {string} Cadena UUID v4.
 */
export function generarUuidV4() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Calcula la firma HMAC-SHA256 en Base64 para una peticion firmada al backend.
 *
 * @param {string} secretoHex Secreto de sesion en hexadecimal.
 * @param {string} mensaje Cadena canonica v|action|ts|nonce|token|JSON(payload).
 * @return {!Promise<string>} Firma HMAC-SHA256 codificada en Base64.
 */
async function firmarPeticion_(secretoHex, mensaje) {
  const encoder = new TextEncoder();
  const claveBytes = new Uint8Array(secretoHex.length / 2);
  for (let i = 0; i < claveBytes.length; i++) {
    claveBytes[i] = parseInt(secretoHex.slice(i * 2, i * 2 + 2), 16);
  }
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    claveBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(mensaje));
  const sigBytes = new Uint8Array(sigBuffer);
  let bin = '';
  for (let i = 0; i < sigBytes.length; i++) {
    bin += String.fromCharCode(sigBytes[i]);
  }
  return btoa(bin);
}

/**
 * Envia una peticion al Web App de Google Apps Script con tiempo de espera controlado.
 *
 * @param {string} action Nombre de la accion del backend.
 * @param {!Object} [payload={}] Cuerpo de datos de la accion.
 * @param {{token?: string, secreto?: string, esPublica?: boolean}} [sesion={}] Datos de sesion.
 * @return {!Promise<!Object>} Respuesta JSON normalizada del servidor.
 */
export async function llamarBackend(action, payload = {}, sesion = {}) {
  if (!CONFIG_PUBLICA.BACKEND_URL) {
    return { ok: false, code: 'SERVER_ERROR', message: 'URL del backend no configurada.' };
  }

  const v = 1;
  const ts = Date.now();
  const nonce = generarUuidV4();
  const token = sesion.esPublica ? '' : (sesion.token || '');
  const payloadNormalizado = payload || {};
  const cuerpoObj = {
    v,
    action,
    ts,
    nonce,
    token,
    payload: payloadNormalizado
  };

  if (!sesion.esPublica) {
    if (!token || !sesion.secreto) {
      return { ok: false, code: 'AUTH_REQUIRED', message: 'Vuelve a introducir tu contraseña' };
    }
    const baseFirma = `${v}|${action}|${ts}|${nonce}|${token}|${JSON.stringify(payloadNormalizado)}`;
    cuerpoObj.sig = await firmarPeticion_(sesion.secreto, baseFirma);
  }

  const timeoutMs = action === 'ia.estimar' ? TIMEOUT_IA_MS : TIMEOUT_ESTANDAR_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(CONFIG_PUBLICA.BACKEND_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(cuerpoObj),
      signal: controller.signal
    });
    const texto = await resp.text();
    const data = JSON.parse(texto);
    if (!data || typeof data.ok !== 'boolean') {
      return { ok: false, code: 'SERVER_ERROR', message: 'Respuesta inválida del servidor.' };
    }
    return data;
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: false, code: 'SERVER_ERROR', message: 'La petición ha tardado demasiado.' };
    }
    return { ok: false, code: 'SERVER_ERROR', message: 'Error de comunicación con el servidor.' };
  } finally {
    clearTimeout(timer);
  }
}