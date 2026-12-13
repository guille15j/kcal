'use strict';

import { CONSTANTES_APP } from './constantes.js';
import { TEXTOS } from './textos.js';
import { calcularEdadEnFecha, diaLogico } from './dia.js';

/**
 * Redondea un numero al numero de decimales indicado.
 *
 * @param {number} valor Valor numerico.
 * @param {number} [decimales=0] Cantidad de decimales.
 * @return {number} Numero redondeado.
 */
function redondear_(valor, decimales = 0) {
  const factor = Math.pow(10, decimales);
  return Math.round(valor * factor) / factor;
}

/**
 * Calcula el metabolismo basal (TMB) mediante la formula de Mifflin-St Jeor.
 *
 * @param {'hombre'|'mujer'} sexo Sexo biologico para la ecuacion.
 * @param {number} pesoKg Peso corporal en kilogramos.
 * @param {number} alturaCm Estatura en centimetros.
 * @param {number} edad Anos cumplidos.
 * @return {number} Metabolismo basal estimado en kcal/dia.
 */
export function calcularTmb(sexo, pesoKg, alturaCm, edad) {
  if (sexo !== 'hombre' && sexo !== 'mujer') {
    throw new TypeError('SEXO_INVALIDO');
  }
  const base = 10 * Number(pesoKg) + 6.25 * Number(alturaCm) - 5 * Number(edad);
  return sexo === 'hombre' ? base + 5 : base - 161;
}

/**
 * Calcula el gasto energetico diario total (GET) multiplicando TMB por el factor de actividad.
 *
 * @param {number} tmb Metabolismo basal en kcal/dia.
 * @param {'sedentario'|'ligero'|'moderado'|'alto'} actividad Nivel de actividad fisica.
 * @return {number} Gasto diario de mantenimiento estimado en kcal/dia.
 */
export function calcularGet(tmb, actividad) {
  const factor = CONSTANTES_APP.FACTORES_ACTIVIDAD[actividad];
  if (typeof factor !== 'number') {
    throw new TypeError('ACTIVIDAD_INVALIDA');
  }
  return Number(tmb) * factor;
}

/**
 * Calcula el indice de masa corporal (IMC) y su categoria OMS.
 *
 * @param {number} pesoKg Peso corporal en kilogramos.
 * @param {number} alturaCm Estatura en centimetros.
 * @return {{imc: number, categoria: string}} IMC redondeado a 1 decimal y categoria.
 */
export function calcularImc(pesoKg, alturaCm) {
  const alturaM = Number(alturaCm) / 100;
  const imcBruto = Number(pesoKg) / (alturaM * alturaM);
  const imc = redondear_(imcBruto, 1);

  let categoria = TEXTOS.categoriaImcNormal;
  if (imc < CONSTANTES_APP.IMC_BAJO_PESO) {
    categoria = TEXTOS.categoriaImcBajoPeso;
  } else if (imc <= CONSTANTES_APP.IMC_SOBREPESO_MAX) {
    categoria = TEXTOS.categoriaImcNormal;
  } else if (imc < CONSTANTES_APP.IMC_OBESIDAD_MIN) {
    categoria = TEXTOS.categoriaImcSobrepeso;
  } else {
    categoria = TEXTOS.categoriaImcObesidad;
  }

  return { imc, categoria };
}

/**
 * Estima el porcentaje de grasa corporal mediante la formula de Deurenberg.
 *
 * @param {number} imc Indice de masa corporal.
 * @param {number} edad Anos cumplidos.
 * @param {'hombre'|'mujer'} sexo Sexo biologico.
 * @return {{grasaPorcentaje: number, nota: string}} Estimacion orientativa de grasa corporal.
 */
export function calcularGrasaDeurenberg(imc, edad, sexo) {
  const sexoNum = sexo === 'hombre' ? 1 : sexo === 'mujer' ? 0 : null;
  if (sexoNum === null) {
    throw new TypeError('SEXO_INVALIDO');
  }
  const bruto = 1.2 * Number(imc) + 0.23 * Number(edad) - 10.8 * sexoNum - 5.4;
  return {
    grasaPorcentaje: redondear_(Math.max(0, bruto), 1),
    nota: TEXTOS.etiquetaGrasaOrientativa
  };
}

/**
 * Evalua los datos de perfil y objetivo aplicando las barreras de seguridad en orden estricto
 * y devolviendo TMB, GET, objetivo calorico, macronutrientes, IMC y avisos.
 *
 * @param {!Object} entrada Datos de perfil, objetivo, ritmo y fecha de referencia.
 * @return {!Object} Resultado del calculo o bloqueos/avisos aplicables.
 */
export function calcularObjetivoNutricional(entrada) {
  const fechaRef = entrada.fechaReferencia || diaLogico(new Date());
  const edad = calcularEdadEnFecha(entrada.fecha_nacimiento, fechaRef);
  const avisos = [];

  if (!Number.isFinite(edad) || edad < CONSTANTES_APP.EDAD_MINIMA) {
    return {
      permitido: false,
      bloqueadoPorEdad: true,
      mensajeBloqueo: TEXTOS.errorMenorEdad,
      avisos: [TEXTOS.errorMenorEdad]
    };
  }

  if (edad > CONSTANTES_APP.EDAD_MAXIMA) {
    return {
      permitido: false,
      bloqueadoPorEdad: false,
      mensajeBloqueo: TEXTOS.errorRangoEdad,
      avisos: [TEXTOS.errorRangoEdad]
    };
  }

  const alturaCm = Number(entrada.altura_cm);
  const pesoKg = Number(entrada.peso_kg);
  if (!Number.isFinite(alturaCm) || alturaCm < CONSTANTES_APP.ALTURA_MIN_CM || alturaCm > CONSTANTES_APP.ALTURA_MAX_CM) {
    return {
      permitido: false,
      bloqueadoPorEdad: false,
      mensajeBloqueo: TEXTOS.errorRangoAltura,
      avisos: [TEXTOS.errorRangoAltura]
    };
  }

  if (!Number.isFinite(pesoKg) || pesoKg < CONSTANTES_APP.PESO_MIN_KG || pesoKg > CONSTANTES_APP.PESO_MAX_KG) {
    return {
      permitido: false,
      bloqueadoPorEdad: false,
      mensajeBloqueo: TEXTOS.errorRangoPeso,
      avisos: [TEXTOS.errorRangoPeso]
    };
  }

  const { imc, categoria } = calcularImc(pesoKg, alturaCm);
  const objetivo = entrada.objetivo;
  const ritmo = entrada.ritmo || 'suave';

  if (imc < CONSTANTES_APP.IMC_BAJO_PESO && objetivo === 'perder') {
    return {
      permitido: false,
      bloqueadoPorEdad: false,
      mensajeBloqueo: TEXTOS.avisoBajoPesoSinPerder,
      imc,
      categoria,
      avisos: [TEXTOS.avisoBajoPesoSinPerder]
    };
  }

  const tmb = calcularTmb(entrada.sexo, pesoKg, alturaCm, edad);
  const get = calcularGet(tmb, entrada.actividad);

  let objetivoKcalBruto = get;
  if (objetivo === 'perder') {
    const factorPerdida = ritmo === 'moderado' ? 0.8 : 0.9;
    objetivoKcalBruto = get * factorPerdida;
  } else if (objetivo === 'ganar') {
    const extraGanar = ritmo === 'moderado' ? 400 : 250;
    objetivoKcalBruto = get + extraGanar;
  } else if (objetivo !== 'mantener') {
    throw new TypeError('OBJETIVO_INVALIDO');
  }

  let objetivoKcal = objetivoKcalBruto;
  const sueloSexo = entrada.sexo === 'hombre'
    ? CONSTANTES_APP.SUELO_KCAL_HOMBRE
    : CONSTANTES_APP.SUELO_KCAL_MUJER;
  const sueloPorcentajeTmb = tmb * CONSTANTES_APP.SUELO_TMB_FACTOR;
  const sueloEfectivo = Math.max(sueloSexo, sueloPorcentajeTmb);

  if (objetivo === 'perder') {
    const maxDeficitPct = get * CONSTANTES_APP.DEFICIT_MAX_PORCENTAJE;
    const maxDeficitAbs = CONSTANTES_APP.DEFICIT_MAX_KCAL_DIA;
    const deficitPermitido = Math.min(maxDeficitPct, maxDeficitAbs);
    const pisoPorDeficit = get - deficitPermitido;

    if (objetivoKcal < pisoPorDeficit) {
      objetivoKcal = pisoPorDeficit;
      avisos.push(TEXTOS.avisoDeficitMaximo);
    }

    const perdidaSemanalKg = Math.max(0, (get - objetivoKcal) * 7) / CONSTANTES_APP.KCAL_POR_KG_GRASA;
    const maxPerdidaSemanalKg = pesoKg * CONSTANTES_APP.RITMO_PERDIDA_MAX_SEMANAL_PCT;
    if (perdidaSemanalKg > maxPerdidaSemanalKg + 1e-9) {
      return {
        permitido: false,
        bloqueadoPorEdad: false,
        mensajeBloqueo: TEXTOS.avisoRitmoPerdida,
        imc,
        categoria,
        tmb: redondear_(tmb),
        get: redondear_(get),
        avisos: [TEXTOS.avisoRitmoPerdida]
      };
    }
  }

  if (objetivoKcal < sueloEfectivo) {
    objetivoKcal = sueloEfectivo;
    avisos.push(TEXTOS.avisoSueloCalorico);
  }

  if (imc >= CONSTANTES_APP.IMC_OBESIDAD_MIN && objetivo === 'ganar' && !entrada.confirmarSuperavitObesidad) {
    avisos.push(TEXTOS.avisoSuperavitObesidad);
  }

  const objetivoKcalRedondeado = Math.round(objetivoKcal);
  const proteinaPorKgBase = objetivo === 'mantener'
    ? CONSTANTES_APP.PROTEINA_G_POR_KG_MANTENER
    : CONSTANTES_APP.PROTEINA_G_POR_KG_OBJETIVO;
  let proteinaPorKg = Math.min(
    CONSTANTES_APP.PROTEINA_G_POR_KG_MAXIMO,
    Math.max(CONSTANTES_APP.PROTEINA_G_POR_KG_MINIMO, proteinaPorKgBase)
  );

  let proteinaG = Math.round(pesoKg * proteinaPorKg);
  let grasasG = Math.round(
    (objetivoKcalRedondeado * CONSTANTES_APP.GRASAS_PORCENTAJE_OBJETIVO) / CONSTANTES_APP.KCAL_GRASAS_G
  );
  let kcalRestantes = objetivoKcalRedondeado -
    (proteinaG * CONSTANTES_APP.KCAL_PROTEINA_G + grasasG * CONSTANTES_APP.KCAL_GRASAS_G);

  if (kcalRestantes < 0) {
    proteinaPorKg = CONSTANTES_APP.PROTEINA_G_POR_KG_MINIMO;
    proteinaG = Math.round(pesoKg * proteinaPorKg);
    kcalRestantes = objetivoKcalRedondeado -
      (proteinaG * CONSTANTES_APP.KCAL_PROTEINA_G + grasasG * CONSTANTES_APP.KCAL_GRASAS_G);
  }

  const carbohidratosG = Math.max(0, Math.round(kcalRestantes / CONSTANTES_APP.KCAL_CARBOHIDRATOS_G));
  const grasaEstimada = calcularGrasaDeurenberg(imc, edad, entrada.sexo);

  return {
    permitido: true,
    bloqueadoPorEdad: false,
    edad,
    imc,
    categoria,
    grasaEstimada,
    tmb: redondear_(tmb),
    get: redondear_(get),
    objetivoKcal: objetivoKcalRedondeado,
    macros: {
      proteina_g: proteinaG,
      carbohidratos_g: carbohidratosG,
      grasas_g: grasasG
    },
    requiereConfirmacionSuperavit: imc >= CONSTANTES_APP.IMC_OBESIDAD_MIN && objetivo === 'ganar',
    avisos
  };
}

/**
 * Calcula el balance diario, las calorias restantes y el balance/cambio estimado semanal.
 *
 * @param {number} ingeridoKcal Kilocalorias ingeridas.
 * @param {number} getKcal Gasto diario de mantenimiento (GET).
 * @param {number} objetivoKcal Objetivo calorico diario.
 * @param {number} [balanceSemanalKcal=0] Suma del balance diario de los 7 dias logicos.
 * @return {!Object} Indicadores diarios y semanales.
 */
export function calcularBalances(ingeridoKcal, getKcal, objetivoKcal, balanceSemanalKcal = 0) {
  const balanceDiario = redondear_(Number(ingeridoKcal) - Number(getKcal), 1);
  const restantesHoy = redondear_(Number(objetivoKcal) - Number(ingeridoKcal), 1);
  const cambioPesoEstimadoKg = redondear_(
    Number(balanceSemanalKcal) / CONSTANTES_APP.KCAL_POR_KG_GRASA,
    2
  );

  return {
    balanceDiario,
    restantesHoy,
    balanceSemanal: redondear_(Number(balanceSemanalKcal), 1),
    cambioPesoEstimadoKg,
    etiquetaCambioPeso: TEXTOS.etiquetaBalanceOrientativo
  };
}

/**
 * Calcula la media movil de 7 dias sobre una serie de pesajes ordenada por fecha.
 *
 * @param {!Array<{fecha_dia: string, kg: number}>} pesajes Lista de pesajes.
 * @return {!Array<{fecha_dia: string, kg: number, tendencia_7d: number}>} Serie con tendencia.
 */
export function calcularTendenciaPeso7Dias(pesajes) {
  if (!Array.isArray(pesajes)) {
    return [];
  }
  const ordenados = [...pesajes].sort((a, b) => String(a.fecha_dia).localeCompare(String(b.fecha_dia)));
  return ordenados.map((item, idx) => {
    const inicio = Math.max(0, idx - 6);
    const ventana = ordenados.slice(inicio, idx + 1);
    const suma = ventana.reduce((acc, p) => acc + Number(p.kg), 0);
    return {
      ...item,
      tendencia_7d: redondear_(suma / ventana.length, 2)
    };
  });
}

/**
 * Comprueba si un nuevo pesaje representa un cambio brusco (> 3 kg en < 48 horas) respecto al anterior.
 *
 * @param {number} nuevoKg Peso nuevo en kg.
 * @param {string} nuevoTsIso Marca de tiempo ISO del nuevo pesaje.
 * @param {?{kg: number, ts_iso: string}} pesajeAnterior Pesaje previo si existe.
 * @return {{requiereConfirmacion: boolean, diferenciaKg: number, mensaje: string}} Evaluacion del cambio.
 */
export function evaluarCambioBruscoPeso(nuevoKg, nuevoTsIso, pesajeAnterior) {
  if (!pesajeAnterior || !pesajeAnterior.ts_iso) {
    return { requiereConfirmacion: false, diferenciaKg: 0, mensaje: '' };
  }
  const tNuevo = Date.parse(nuevoTsIso);
  const tAnterior = Date.parse(pesajeAnterior.ts_iso);
  if (!Number.isFinite(tNuevo) || !Number.isFinite(tAnterior)) {
    return { requiereConfirmacion: false, diferenciaKg: 0, mensaje: '' };
  }
  const horasDiff = Math.abs(tNuevo - tAnterior) / 3600000;
  const diffKg = redondear_(Math.abs(Number(nuevoKg) - Number(pesajeAnterior.kg)), 2);
  const brusco = diffKg > CONSTANTES_APP.CAMBIO_PESO_BRUSCO_KG &&
    horasDiff < CONSTANTES_APP.VENTANA_CAMBIO_PESO_HORAS;

  return {
    requiereConfirmacion: brusco,
    diferenciaKg: diffKg,
    mensaje: brusco ? TEXTOS.avisoCambioPesoBrusco : ''
  };
}

/**
 * Detecta si durante 3 dias consecutivos con al menos 2 comidas registradas la ingesta
 * queda por debajo del suelo calorico.
 *
 * @param {!Array<{fecha_dia: string, kcal: number, numComidas: number}>} diasResumen Resumen diario ordenado.
 * @param {number} sueloKcal Suelo calorico aplicable.
 * @return {{alertaActiva: boolean, diasConsecutivos: number, mensaje: string}} Resultado de la barrera.
 */
export function detectarIngestaMuyBaja(diasResumen, sueloKcal) {
  if (!Array.isArray(diasResumen) || diasResumen.length === 0) {
    return { alertaActiva: false, diasConsecutivos: 0, mensaje: '' };
  }
  const ordenados = [...diasResumen].sort((a, b) => String(a.fecha_dia).localeCompare(String(b.fecha_dia)));
  let racha = 0;

  for (let i = 0; i < ordenados.length; i++) {
    const d = ordenados[i];
    const cumpleCondicion =
      Number(d.numComidas) >= CONSTANTES_APP.MIN_COMIDAS_DIA_INGESTA_BAJA &&
      Number(d.kcal) < Number(sueloKcal);
    if (cumpleCondicion) {
      racha += 1;
      if (racha >= CONSTANTES_APP.DIAS_INGESTA_BAJA_CONSECUTIVOS) {
        return {
          alertaActiva: true,
          diasConsecutivos: racha,
          mensaje: TEXTOS.avisoIngestaBaja
        };
      }
    } else {
      racha = 0;
    }
  }

  return { alertaActiva: false, diasConsecutivos: racha, mensaje: '' };
}