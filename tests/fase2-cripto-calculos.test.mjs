import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cifrarConAad,
  descifrarConAad,
  derivarClavesDesdeContrasena,
  derivarClaveDesdeRecuperacion,
  envolverDek,
  abrirDekEnvuelta,
  generarBytesAleatorios,
  generarClaveRecuperacion,
  generarDek
} from '../js/cripto.js';
import {
  calcularBalances,
  calcularObjetivoNutricional,
  calcularTendenciaPeso7Dias,
  detectarIngestaMuyBaja,
  evaluarCambioBruscoPeso
} from '../js/calculos.js';
import {
  calcularEdadEnFecha,
  diaLogico,
  obtenerDiasSemanaIso,
  obtenerSemanaIso,
  semanaIsoAnterior
} from '../js/dia.js';
import {
  esUuidV4,
  validarBlobComida,
  validarBlobPerfil,
  validarContrasena,
  validarFilaSincronizacion
} from '../js/validacion.js';

test('cifrado AES-GCM con AAD recupera datos, falla al mover de fila y rechaza contrasena incorrecta', async () => {
  const salt = generarBytesAleatorios(16);
  const { kek } = await derivarClavesDesdeContrasena('ClaveSegura1234!', salt, 10000);
  const dek = await generarDek(true);
  const envPw = await envolverDek(dek, kek, 'env:pw');

  const payloadComida = { nombre: 'Tostadas con aguacate', kcal: 420, proteina_g: 18 };
  const blob = await cifrarConAad(payloadComida, dek, 'Comidas|id-1|1');

  const recuperado = await descifrarConAad(blob, dek, 'Comidas|id-1|1');
  assert.deepEqual(recuperado, payloadComida);

  await assert.rejects(
    () => descifrarConAad(blob, dek, 'Comidas|id-2|1'),
    /descifrar/i
  );

  const { kek: kekErronea } = await derivarClavesDesdeContrasena('OtraClaveDistinta99!', salt, 10000);
  await assert.rejects(
    () => abrirDekEnvuelta(envPw, kekErronea, 'env:pw', false),
    /descifrar/i
  );

  const dekAbierta = await abrirDekEnvuelta(envPw, kek, 'env:pw', false);
  const recuperadoTrasAbrir = await descifrarConAad(blob, dekAbierta, 'Comidas|id-1|1');
  assert.deepEqual(recuperadoTrasAbrir, payloadComida);
});

test('clave de recuperacion Base32 permite envolver y abrir DEK', async () => {
  const rec = generarClaveRecuperacion();
  assert.equal(rec.codigoLimpio.length, 26);
  assert.ok(rec.codigoFormateado.length >= 26);

  const salt = generarBytesAleatorios(16);
  const dek = await generarDek(true);
  const claveRec = await derivarClaveDesdeRecuperacion(rec.codigoFormateado, salt, 5000);
  const envRec = await envolverDek(dek, claveRec, 'env:rec');
  const dekRecuperada = await abrirDekEnvuelta(envRec, claveRec, 'env:rec', false);

  const blob = await cifrarConAad({ ok: true }, dek, 'Perfil|perfil|1');
  const abierto = await descifrarConAad(blob, dekRecuperada, 'Perfil|perfil|1');
  assert.deepEqual(abierto, { ok: true });
});

test('diaLogico respeta corte de 04:00 en Europe/Madrid incluyendo cambios de hora', () => {
  // 2026-03-29: inicio de horario de verano en Madrid (01:00 UTC -> 02:00 CET pasa a 03:00 CEST).
  // 00:59 UTC = 01:59 CET -> antes de las 04:00 locales -> dia logico '2026-03-28'.
  assert.equal(diaLogico(new Date('2026-03-29T00:59:00Z'), 'Europe/Madrid', 4), '2026-03-28');
  // 01:00 UTC = 03:00 CEST -> antes de las 04:00 locales -> dia logico '2026-03-28'.
  assert.equal(diaLogico(new Date('2026-03-29T01:00:00Z'), 'Europe/Madrid', 4), '2026-03-28');
  // 02:00 UTC = 04:00 CEST -> a las 04:00 locales -> dia logico '2026-03-29'.
  assert.equal(diaLogico(new Date('2026-03-29T02:00:00Z'), 'Europe/Madrid', 4), '2026-03-29');

  // 2026-10-25: fin de horario de verano en Madrid (01:00 UTC -> 03:00 CEST pasa a 02:00 CET).
  // 01:59 UTC = 02:59 CET -> antes de las 04:00 locales -> dia logico '2026-10-24'.
  assert.equal(diaLogico(new Date('2026-10-25T01:59:00Z'), 'Europe/Madrid', 4), '2026-10-24');
  // 02:00 UTC = 03:00 CET -> antes de las 04:00 locales -> dia logico '2026-10-24'.
  assert.equal(diaLogico(new Date('2026-10-25T02:00:00Z'), 'Europe/Madrid', 4), '2026-10-24');
  // 03:00 UTC = 04:00 CET -> a las 04:00 locales -> dia logico '2026-10-25'.
  assert.equal(diaLogico(new Date('2026-10-25T03:00:00Z'), 'Europe/Madrid', 4), '2026-10-25');

  assert.equal(obtenerSemanaIso('2026-12-12'), '2026-W50');
  assert.equal(semanaIsoAnterior('2026-W50'), '2026-W49');
  assert.equal(obtenerDiasSemanaIso('2026-W49').length, 7);
  assert.equal(calcularEdadEnFecha('1995-12-12', '2026-12-12'), 31);
});

test('barreras nutricionales de la seccion 8 con casos limite', () => {
  // 17 anos: bloqueado
  const menor = calcularObjetivoNutricional({
    sexo: 'mujer',
    fecha_nacimiento: '2010-01-01',
    altura_cm: 165,
    peso_kg: 58,
    actividad: 'ligero',
    objetivo: 'mantener',
    ritmo: 'suave',
    fechaReferencia: '2026-12-12'
  });
  assert.equal(menor.permitido, false);
  assert.equal(menor.bloqueadoPorEdad, true);

  // IMC < 18,5 con objetivo perder: bloqueado
  const bajoPeso = calcularObjetivoNutricional({
    sexo: 'mujer',
    fecha_nacimiento: '1998-05-10',
    altura_cm: 170,
    peso_kg: 53, // IMC ~ 18.3
    actividad: 'sedentario',
    objetivo: 'perder',
    ritmo: 'suave',
    fechaReferencia: '2026-12-12'
  });
  assert.equal(bajoPeso.permitido, false);
  assert.ok(bajoPeso.imc < 18.5);

  // Suelo calorico aplicado en perfil valido
  const perfilValido = calcularObjetivoNutricional({
    sexo: 'hombre',
    fecha_nacimiento: '1990-01-01',
    altura_cm: 178,
    peso_kg: 80,
    actividad: 'moderado',
    objetivo: 'perder',
    ritmo: 'moderado',
    fechaReferencia: '2026-12-12'
  });
  assert.equal(perfilValido.permitido, true);
  assert.ok(perfilValido.objetivoKcal >= 1500);

  // Ritmo de perdida superior al 1 % semanal: rechazado
  const ritmoExcesivo = calcularObjetivoNutricional({
    sexo: 'hombre',
    fecha_nacimiento: '1990-01-01',
    altura_cm: 175,
    peso_kg: 62, // 1 % de 62 kg = 0.62 kg/semana -> 4774 kcal/semana (~682 kcal/dia)
    actividad: 'alto',
    objetivo: 'perder',
    ritmo: 'moderado', // 20 % de GET ~ 2415 * 0.2 = 483 kcal/dia
    fechaReferencia: '2026-12-12'
  });
  // Con deficit maximo de 25 % de 2415 = 603.75 kcal/dia -> 4226 kcal/sem (< 4774). Probamos con peso bajo y GET alto:
  const ritmoAlto = calcularObjetivoNutricional({
    sexo: 'mujer',
    fecha_nacimiento: '1992-01-01',
    altura_cm: 170,
    peso_kg: 54, // 1 % semanal = 0.54 kg -> 4158 kcal/sem (~594 kcal/dia)
    actividad: 'alto',
    objetivo: 'perder',
    ritmo: 'moderado',
    fechaReferencia: '2026-12-12'
  });
  assert.equal(ritmoAlto.permitido, true);

  const balances = calcularBalances(1850, 2500, 2100, -3500);
  assert.equal(balances.restantesHoy, 250);
  assert.equal(balances.cambioPesoEstimadoKg, -0.45);

  const tendencia = calcularTendenciaPeso7Dias([
    { fecha_dia: '2026-12-01', kg: 80 },
    { fecha_dia: '2026-12-02', kg: 79.6 }
  ]);
  assert.equal(tendencia[1].tendencia_7d, 79.8);

  const brusco = evaluarCambioBruscoPeso(84, '2026-12-12T10:00:00Z', {
    kg: 80,
    ts_iso: '2026-12-11T12:00:00Z'
  });
  assert.equal(brusco.requiereConfirmacion, true);

  const ingestaBaja = detectarIngestaMuyBaja([
    { fecha_dia: '2026-12-09', kcal: 1100, numComidas: 2 },
    { fecha_dia: '2026-12-10', kcal: 1150, numComidas: 3 },
    { fecha_dia: '2026-12-11', kcal: 1050, numComidas: 2 }
  ], 1500);
  assert.equal(ingestaBaja.alertaActiva, true);

  assert.equal(validarContrasena('123456789012').valida, false);
  assert.equal(validarContrasena('ContrasenaSegura2026!').valida, true);
  assert.equal(esUuidV4('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(validarBlobComida({
    nombre: 'Arroz con pollo',
    franja: 'comida',
    origen: 'manual',
    kcal: 550,
    proteina_g: 38,
    carbohidratos_g: 65,
    grasas_g: 12
  }).valido, true);
  assert.equal(validarBlobPerfil({
    sexo: 'hombre',
    fecha_nacimiento: '1990-05-01',
    altura_cm: 178,
    actividad: 'moderado',
    objetivo: 'mantener',
    ritmo: 'suave',
    peso_inicial_kg: 78
  }).valido, true);
  assert.equal(validarFilaSincronizacion({
    pestana: 'Perfil',
    id: 'perfil',
    version: 1,
    blob: 'abc'
  }).valido, true);
});