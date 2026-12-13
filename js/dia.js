'use strict';

import { CONSTANTES_APP } from './constantes.js';

/**
 * Formatea un instante UTC como fecha YYYY-MM-DD en la zona horaria indicada.
 *
 * @param {Date} fechaUtc Instante desplazado en milisegundos.
 * @param {string} tz Identificador de zona horaria IANA.
 * @return {string} Fecha formateada como YYYY-MM-DD.
 */
function formatearFechaEnZona_(fechaUtc, tz) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  return formatter.format(fechaUtc);
}

/**
 * Convierte un instante temporal en su fecha logica YYYY-MM-DD aplicando la hora de corte
 * (por defecto las 04:00) en la zona horaria configurada (por defecto Europe/Madrid).
 *
 * @param {Date|number|string} [instante=new Date()] Instante de referencia.
 * @param {string} [tz='Europe/Madrid'] Zona horaria IANA.
 * @param {number} [horaCorte=4] Hora de inicio del dia logico (0 a 23).
 * @return {string} Fecha logica en formato YYYY-MM-DD.
 */
export function diaLogico(
  instante = new Date(),
  tz = CONSTANTES_APP.ZONA_HORARIA_DEFECTO,
  horaCorte = CONSTANTES_APP.HORA_CORTE_DIA
) {
  let fecha;
  if (instante instanceof Date) {
    fecha = instante;
  } else if (typeof instante === 'number' || typeof instante === 'string') {
    fecha = new Date(instante);
  } else {
    fecha = new Date();
  }

  if (!Number.isFinite(fecha.getTime())) {
    throw new TypeError('INSTANTE_INVALIDO');
  }

  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(fecha);
  const valor = (tipo) => Number(partes.find((p) => p.type === tipo).value);

  // Se opera sobre la hora de reloj local: si la hora local es anterior a la hora de corte,
  // el dia logico es el dia natural anterior, con independencia de los cambios de hora.
  const diaNatural = new Date(Date.UTC(valor('year'), valor('month') - 1, valor('day')));
  if (valor('hour') < horaCorte) {
    diaNatural.setUTCDate(diaNatural.getUTCDate() - 1);
  }
  return formatearFechaEnZona_(diaNatural, 'UTC');
}

/**
 * Analiza una cadena YYYY-MM-DD devolviendo sus componentes numericos UTC.
 *
 * @param {string} fechaDia Cadena en formato YYYY-MM-DD.
 * @return {{anio: number, mes: number, dia: number}} Componentes de fecha.
 */
function parsearFechaDia_(fechaDia) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fechaDia));
  if (!match) {
    throw new TypeError('FECHA_DIA_INVALIDA');
  }
  const anio = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const utc = new Date(Date.UTC(anio, mes - 1, dia));
  if (
    utc.getUTCFullYear() !== anio ||
    utc.getUTCMonth() !== mes - 1 ||
    utc.getUTCDate() !== dia
  ) {
    throw new TypeError('FECHA_DIA_INVALIDA');
  }
  return { anio, mes, dia };
}

/**
 * Calcula el identificador de semana ISO 8601 (YYYY-Www) a partir de una fecha logica YYYY-MM-DD.
 *
 * @param {string} fechaDia Fecha logica en formato YYYY-MM-DD.
 * @return {string} Identificador de semana ISO como YYYY-Www.
 */
export function obtenerSemanaIso(fechaDia) {
  const { anio, mes, dia } = parsearFechaDia_(fechaDia);
  const utcDate = new Date(Date.UTC(anio, mes - 1, dia));
  const diaSemanaIso = utcDate.getUTCDay() === 0 ? 7 : utcDate.getUTCDay();
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - diaSemanaIso);
  const anioIso = utcDate.getUTCFullYear();
  const inicioAnioIso = new Date(Date.UTC(anioIso, 0, 1));
  const diasTranscurridos = Math.floor((utcDate - inicioAnioIso) / 86400000);
  const numSemana = Math.floor(diasTranscurridos / 7) + 1;
  return `${anioIso}-W${String(numSemana).padStart(2, '0')}`;
}

/**
 * Devuelve las fechas logicas (lunes a domingo) correspondientes a una semana ISO YYYY-Www.
 *
 * @param {string} semanaIso Identificador de semana ISO como YYYY-Www.
 * @return {!Array<string>} Arreglo de 7 fechas YYYY-MM-DD de lunes a domingo.
 */
export function obtenerDiasSemanaIso(semanaIso) {
  const match = /^(\d{4})-W(\d{2})$/.exec(String(semanaIso));
  if (!match) {
    throw new TypeError('SEMANA_ISO_INVALIDA');
  }
  const anioIso = Number(match[1]);
  const semana = Number(match[2]);
  if (semana < 1 || semana > 53) {
    throw new TypeError('SEMANA_ISO_INVALIDA');
  }

  const ene4 = new Date(Date.UTC(anioIso, 0, 4));
  const diaEne4 = ene4.getUTCDay() === 0 ? 7 : ene4.getUTCDay();
  const lunesSemana1 = new Date(Date.UTC(anioIso, 0, 4 - (diaEne4 - 1)));
  const lunesObjetivo = new Date(lunesSemana1.getTime() + (semana - 1) * 7 * 86400000);

  if (obtenerSemanaIso(formatearFechaEnZona_(lunesObjetivo, 'UTC')) !== `${anioIso}-W${String(semana).padStart(2, '0')}`) {
    throw new TypeError('SEMANA_ISO_INEXISTENTE');
  }

  const dias = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(lunesObjetivo.getTime() + i * 86400000);
    dias.push(formatearFechaEnZona_(d, 'UTC'));
  }
  return dias;
}

/**
 * Devuelve el identificador de semana ISO inmediatamente anterior a una semana ISO dada.
 *
 * @param {string} semanaIso Identificador de semana ISO como YYYY-Www.
 * @return {string} Identificador de la semana ISO anterior.
 */
export function semanaIsoAnterior(semanaIso) {
  const dias = obtenerDiasSemanaIso(semanaIso);
  const lunesActual = new Date(`${dias[0]}T00:00:00Z`);
  const lunesAnterior = new Date(lunesActual.getTime() - 7 * 86400000);
  return obtenerSemanaIso(formatearFechaEnZona_(lunesAnterior, 'UTC'));
}

/**
 * Calcula los anos cumplidos entre una fecha de nacimiento YYYY-MM-DD y una fecha de referencia YYYY-MM-DD.
 *
 * @param {string} fechaNacimiento Fecha de nacimiento en formato YYYY-MM-DD.
 * @param {string} fechaReferencia Fecha de referencia en formato YYYY-MM-DD.
 * @return {number} Edad en anos cumplidos.
 */
export function calcularEdadEnFecha(fechaNacimiento, fechaReferencia) {
  const nac = parsearFechaDia_(fechaNacimiento);
  const ref = parsearFechaDia_(fechaReferencia);
  let edad = ref.anio - nac.anio;
  if (ref.mes < nac.mes || (ref.mes === nac.mes && ref.dia < nac.dia)) {
    edad -= 1;
  }
  return edad;
}