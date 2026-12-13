'use strict';

import { CONSTANTES_APP } from './constantes.js';
import { TEXTOS } from './textos.js';

const ALFABETO_BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Obtiene la instancia SubtleCrypto disponible en navegador o entorno compatible.
 *
 * @return {!SubtleCrypto} Instancia de SubtleCrypto.
 */
function obtenerSubtle_() {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) {
    throw new Error('WEBCRYPTO_NO_DISPONIBLE');
  }
  return subtle;
}

/**
 * Genera bytes aleatorios criptograficamente seguros.
 *
 * @param {number} longitud Cantidad de bytes a generar.
 * @return {!Uint8Array} Arreglo de bytes aleatorios.
 */
export function generarBytesAleatorios(longitud) {
  const arr = new Uint8Array(longitud);
  globalThis.crypto.getRandomValues(arr);
  return arr;
}

/**
 * Convierte un Uint8Array o ArrayBuffer en cadena Base64 estandar.
 *
 * @param {!ArrayBuffer|!Uint8Array} bytes Bytes a codificar.
 * @return {string} Cadena en Base64.
 */
export function bytesABase64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(view).toString('base64');
  }
  let binario = '';
  for (let i = 0; i < view.length; i++) {
    binario += String.fromCharCode(view[i]);
  }
  return btoa(binario);
}

/**
 * Convierte una cadena Base64 estandar en Uint8Array.
 *
 * @param {string} b64 Cadena en Base64.
 * @return {!Uint8Array} Bytes decodificados.
 */
export function base64ABytes(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(String(b64), 'base64'));
  }
  const binario = atob(String(b64));
  const out = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) {
    out[i] = binario.charCodeAt(i);
  }
  return out;
}

/**
 * Codifica un Uint8Array en cadena Base32 sin relleno.
 *
 * @param {!Uint8Array} bytes Bytes de entrada.
 * @return {string} Cadena Base32 en mayusculas.
 */
function codificarBase32_(bytes) {
  let bits = 0;
  let valor = 0;
  let salida = '';
  for (let i = 0; i < bytes.length; i++) {
    valor = (valor << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      salida += ALFABETO_BASE32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    salida += ALFABETO_BASE32[(valor << (5 - bits)) & 31];
  }
  return salida;
}

/**
 * Decodifica una cadena Base32 (ignorando espacios o guiones) a Uint8Array.
 *
 * @param {string} textoBase32 Cadena Base32.
 * @return {!Uint8Array} Bytes decodificados.
 */
function decodificarBase32_(textoBase32) {
  const limpia = String(textoBase32 || '')
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let valor = 0;
  const bytes = [];
  for (let i = 0; i < limpia.length; i++) {
    const idx = ALFABETO_BASE32.indexOf(limpia[i]);
    if (idx === -1) {
      throw new Error('BASE32_INVALIDO');
    }
    valor = (valor << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(bytes);
}

/**
 * Genera una clave de recuperacion aleatoria de 128 bits, la formatea como 26 caracteres
 * Base32 agrupados y devuelve tanto el codigo legible como los bytes en bruto.
 *
 * @return {{codigoFormateado: string, codigoLimpio: string, bytesClave: !Uint8Array}} Clave de recuperacion.
 */
export function generarClaveRecuperacion() {
  const bytesClave = generarBytesAleatorios(CONSTANTES_APP.LONGITUD_RECUPERACION_BYTES);
  const codigoLimpio = codificarBase32_(bytesClave).slice(0, 26);
  const grupos = [];
  for (let i = 0; i < codigoLimpio.length; i += 4) {
    grupos.push(codigoLimpio.slice(i, i + 4));
  }
  return {
    codigoFormateado: grupos.join('-'),
    codigoLimpio,
    bytesClave
  };
}

/**
 * Deriva una clave AES-GCM no extraible (KEK) o bytes de prueba (proof) mediante PBKDF2-HMAC-SHA-256.
 *
 * @param {string} secretoTexto Contrasena o clave de recuperacion en texto.
 * @param {!Uint8Array|string} salt Sal aleatoria (Uint8Array o Base64/hex).
 * @param {number} [iteraciones=600000] Numero de iteraciones PBKDF2.
 * @return {!Promise<{kek: !CryptoKey, proofHex: string}>} Clave KEK no extraible y proof en hex.
 */
export async function derivarClavesDesdeContrasena(
  secretoTexto,
  salt,
  iteraciones = CONSTANTES_APP.PBKDF2_ITERACIONES_DEFECTO
) {
  const subtle = obtenerSubtle_();
  const encoder = new TextEncoder();
  const saltBytes = salt instanceof Uint8Array ? salt : base64ABytes(salt);

  const materialBase = await subtle.importKey(
    'raw',
    encoder.encode(String(secretoTexto)),
    'PBKDF2',
    false,
    ['deriveKey', 'deriveBits']
  );

  const salKek = new Uint8Array(saltBytes.length + 4);
  salKek.set(saltBytes, 0);
  salKek.set(encoder.encode(':KEK'), saltBytes.length);

  const salProof = new Uint8Array(saltBytes.length + 6);
  salProof.set(saltBytes, 0);
  salProof.set(encoder.encode(':PROOF'), saltBytes.length);

  const kek = await subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: CONSTANTES_APP.PBKDF2_HASH,
      salt: salKek,
      iterations: Number(iteraciones)
    },
    materialBase,
    {
      name: 'AES-GCM',
      length: CONSTANTES_APP.LONGITUD_CLAVE_BITS
    },
    false,
    ['encrypt', 'decrypt']
  );

  const proofBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: CONSTANTES_APP.PBKDF2_HASH,
      salt: salProof,
      iterations: Number(iteraciones)
    },
    materialBase,
    CONSTANTES_APP.LONGITUD_CLAVE_BITS
  );

  const proofBytes = new Uint8Array(proofBits);
  let proofHex = '';
  for (let i = 0; i < proofBytes.length; i++) {
    proofHex += proofBytes[i].toString(16).padStart(2, '0');
  }

  return { kek, proofHex };
}

/**
 * Deriva una clave AES-GCM no extraible a partir de una clave de recuperacion Base32.
 *
 * @param {string} claveRecuperacion Codigo de recuperacion en Base32.
 * @param {!Uint8Array|string} salt Sal de derivacion.
 * @param {number} [iteraciones=600000] Iteraciones PBKDF2.
 * @return {!Promise<!CryptoKey>} Clave de recuperacion AES-GCM no extraible.
 */
export async function derivarClaveDesdeRecuperacion(
  claveRecuperacion,
  salt,
  iteraciones = CONSTANTES_APP.PBKDF2_ITERACIONES_DEFECTO
) {
  const subtle = obtenerSubtle_();
  const encoder = new TextEncoder();
  const saltBytes = salt instanceof Uint8Array ? salt : base64ABytes(salt);
  const claveBytes = decodificarBase32_(claveRecuperacion);

  const material = await subtle.importKey(
    'raw',
    claveBytes,
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const salRec = new Uint8Array(saltBytes.length + 4);
  salRec.set(saltBytes, 0);
  salRec.set(encoder.encode(':REC'), saltBytes.length);

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: CONSTANTES_APP.PBKDF2_HASH,
      salt: salRec,
      iterations: Number(iteraciones)
    },
    material,
    {
      name: 'AES-GCM',
      length: CONSTANTES_APP.LONGITUD_CLAVE_BITS
    },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Genera una nueva clave de datos (DEK) aleatoria AES-GCM de 256 bits para cifrar blobs.
 *
 * @param {boolean} [extraible=false] Indica si se permite exportar en pruebas o memoria.
 * @return {!Promise<!CryptoKey>} Nueva clave DEK.
 */
export async function generarDek(extraible = false) {
  const subtle = obtenerSubtle_();
  return subtle.generateKey(
    {
      name: 'AES-GCM',
      length: CONSTANTES_APP.LONGITUD_CLAVE_BITS
    },
    Boolean(extraible),
    ['encrypt', 'decrypt']
  );
}

/**
 * Cifra un payload JSON serializable con AES-GCM de 256 bits usando datos autenticados
 * adicionales (AAD) con el formato pestana|id|version y devuelve base64(iv + ciphertext).
 *
 * @param {*} datos Objeto o valor JSON a cifrar.
 * @param {!CryptoKey} claveAes Clave AES-GCM (DEK).
 * @param {string} aadTexto Contexto autenticado pestana|id|version.
 * @return {!Promise<string>} Cadena Base64 con IV de 12 bytes y texto cifrado con etiqueta GCM.
 */
export async function cifrarConAad(datos, claveAes, aadTexto) {
  const subtle = obtenerSubtle_();
  const encoder = new TextEncoder();
  const iv = generarBytesAleatorios(CONSTANTES_APP.LONGITUD_IV_BYTES);
  const textoPlano = encoder.encode(JSON.stringify(datos));
  const aad = encoder.encode(String(aadTexto));

  const cifrado = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: aad
    },
    claveAes,
    textoPlano
  );

  const cifradoBytes = new Uint8Array(cifrado);
  const combinado = new Uint8Array(iv.length + cifradoBytes.length);
  combinado.set(iv, 0);
  combinado.set(cifradoBytes, iv.length);
  return bytesABase64(combinado);
}

/**
 * Descifra un blob Base64 (iv de 12 bytes + ciphertext) con AES-GCM y verifica el AAD
 * pestana|id|version. Falla si el blob fue alterado o movido a otra fila.
 *
 * @param {string} blobBase64 Cadena Base64 generada por cifrarConAad.
 * @param {!CryptoKey} claveAes Clave AES-GCM (DEK).
 * @param {string} aadTexto Contexto autenticado esperado pestana|id|version.
 * @return {!Promise<*>} Objeto JSON descifrado.
 */
export async function descifrarConAad(blobBase64, claveAes, aadTexto) {
  const subtle = obtenerSubtle_();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const combinado = base64ABytes(blobBase64);

  if (combinado.length <= CONSTANTES_APP.LONGITUD_IV_BYTES) {
    throw new Error(TEXTOS.errorDescifrado);
  }

  const iv = combinado.slice(0, CONSTANTES_APP.LONGITUD_IV_BYTES);
  const ciphertext = combinado.slice(CONSTANTES_APP.LONGITUD_IV_BYTES);
  const aad = encoder.encode(String(aadTexto));

  try {
    const planoBuffer = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: aad
      },
      claveAes,
      ciphertext
    );
    return JSON.parse(decoder.decode(planoBuffer));
  } catch (err) {
    throw new Error(TEXTOS.errorDescifrado);
  }
}

/**
 * Envuelve una clave DEK exportable cifrandola con una clave envolvente (KEK o clave de recuperacion).
 *
 * @param {!CryptoKey} dekExportable Clave DEK generada con extractable: true.
 * @param {!CryptoKey} claveEnvolvente Clave AES-GCM de envoltura.
 * @param {string} contextoEnvoltura Etiqueta AAD de envoltura (por ejemplo env:pw o env:rec).
 * @return {!Promise<string>} Envoltura codificada en Base64.
 */
export async function envolverDek(dekExportable, claveEnvolvente, contextoEnvoltura) {
  const subtle = obtenerSubtle_();
  const rawDek = await subtle.exportKey('raw', dekExportable);
  const bytesDek = new Uint8Array(rawDek);
  const b64Raw = bytesABase64(bytesDek);
  bytesDek.fill(0);
  return cifrarConAad({ dek_b64: b64Raw }, claveEnvolvente, contextoEnvoltura);
}

/**
 * Abre una DEK envuelta y la devuelve como CryptoKey AES-GCM no extraible.
 *
 * @param {string} dekEnvueltaB64 Envoltura Base64 producida por envolverDek.
 * @param {!CryptoKey} claveEnvolvente Clave AES-GCM de envoltura.
 * @param {string} contextoEnvoltura Etiqueta AAD de envoltura usada al envolver.
 * @param {boolean} [extraible=false] Indica si la DEK abierta debe ser extraible.
 * @return {!Promise<!CryptoKey>} Clave DEK lista para usar.
 */
export async function abrirDekEnvuelta(
  dekEnvueltaB64,
  claveEnvolvente,
  contextoEnvoltura,
  extraible = false
) {
  const subtle = obtenerSubtle_();
  const datos = await descifrarConAad(dekEnvueltaB64, claveEnvolvente, contextoEnvoltura);
  if (!datos || typeof datos.dek_b64 !== 'string') {
    throw new Error(TEXTOS.errorDescifrado);
  }
  const bytesDek = base64ABytes(datos.dek_b64);
  try {
    return await subtle.importKey(
      'raw',
      bytesDek,
      {
        name: 'AES-GCM',
        length: CONSTANTES_APP.LONGITUD_CLAVE_BITS
      },
      Boolean(extraible),
      ['encrypt', 'decrypt']
    );
  } finally {
    bytesDek.fill(0);
  }
}