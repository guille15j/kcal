'use strict';

import { CONSTANTES_APP } from '../constantes.js';
import {
  cifrarConAad,
  derivarClavesDesdeContrasena,
  envolverDek,
  generarBytesAleatorios,
  generarClaveRecuperacion,
  generarDek
} from '../cripto.js';
import { calcularObjetivoNutricional } from '../calculos.js';
import { diaLogico } from '../dia.js';
import { llamarBackend } from '../api.js';
import { guardarRegistro } from '../db.js';
import { encolarOperacion } from '../sync.js';
import { validarContrasena } from '../validacion.js';

/**
 * Crea un elemento HTML de forma segura evitando HTML no confiado.
 *
 * @param {string} tag Etiqueta HTML.
 * @param {!Object} [attrs={}] Atributos del elemento.
 * @param {string} [texto=''] Texto plano del elemento.
 * @return {!HTMLElement} Elemento creado.
 */
function crearEl_(tag, attrs = {}, texto = '') {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') {
      el.className = v;
    } else {
      el.setAttribute(k, String(v));
    }
  }
  if (texto) {
    el.textContent = texto;
  }
  return el;
}

/**
 * Renderiza el flujo guiado de primer uso en 6 pasos con barra de progreso.
 *
 * @param {!HTMLElement} contenedor Contenedor de la vista.
 * @param {!Object} _estado Estado actual de la aplicacion.
 * @param {!Object} acciones Acciones expuestas por main.js.
 * @return {function(): void} Funcion de limpieza al salir de la vista.
 */
export function renderizarOnboarding(contenedor, _estado, acciones) {
  contenedor.replaceChildren();

  let paso = 1;
  const totalPasos = 6;
  let claveRecGenerada = null;
  let dekGenerada = null;
  let kdfSaltB64 = '';
  let authSaltB64 = '';
  let iteraciones = CONSTANTES_APP.PBKDF2_ITERACIONES_DEFECTO;

  const datos = {
    aceptoAviso: false,
    setupCode: '',
    password: '',
    passwordConfirm: '',
    guardeRecuperacion: false,
    sexo: 'hombre',
    fecha_nacimiento: '1995-01-01',
    altura_cm: 175,
    peso_inicial_kg: 75,
    actividad: 'moderado',
    objetivo: 'mantener',
    ritmo: 'suave',
    confirmarSuperavit: false
  };

  const barraWrap = crearEl_('div', { className: 'barra-progreso', role: 'progressbar', 'aria-valuemin': '1', 'aria-valuemax': '6', 'aria-valuenow': '1' });
  const barraRelleno = crearEl_('div', { className: 'barra-progreso-relleno' });
  barraWrap.appendChild(barraRelleno);

  const areaPaso = crearEl_('section', { className: 'tarjeta' });
  const msgError = crearEl_('p', { className: 'mensaje-error oculto', role: 'alert' });
  contenedor.append(barraWrap, areaPaso, msgError);

  /**
   * Muestra un mensaje de error en el paso actual.
   *
   * @param {string} texto Mensaje de error.
   * @return {void}
   */
  function setError_(texto) {
    if (!texto) {
      msgError.textContent = '';
      msgError.classList.add('oculto');
      return;
    }
    msgError.textContent = texto;
    msgError.classList.remove('oculto');
  }

  /**
   * Dibuja el paso activo del asistente de primer uso.
   *
   * @return {void}
   */
  function pintarPaso_() {
    setError_('');
    barraWrap.setAttribute('aria-valuenow', String(paso));
    barraRelleno.style.width = `${Math.round((paso / totalPasos) * 100)}%`;
    areaPaso.replaceChildren();

    if (paso === 1) {
      areaPaso.append(
        crearEl_('h1', { className: 'titulo-seccion' }, '1. Aviso de salud y privacidad'),
        crearEl_('div', { className: 'aviso-caja' }, 'Esta aplicación es una herramienta de registro y no ofrece consejo médico. No debe usarse en embarazo, lactancia, trastornos de la conducta alimentaria, diabetes ni otras enfermedades que requieran pauta dietética sin consultar antes a un profesional sanitario.'),
        crearEl_('div', { className: 'aviso-caja' }, 'Las fotos o descripciones de comida que estimes con IA se envían a Gemini a través del backend. En el nivel gratuito de Gemini, Google puede usar el contenido enviado para mejorar sus productos. Nunca se envían datos de tu perfil.'),
        crearEl_('div', { className: 'aviso-caja' }, 'Si pierdes tu contraseña y tu clave de recuperación, los datos cifrados serán irrecuperables.')
      );

      const checkWrap = crearEl_('div', { className: 'campo-grupo' });
      const check = crearEl_('input', { id: 'chk-aviso', type: 'checkbox' });
      check.checked = datos.aceptoAviso;
      const lbl = crearEl_('label', { for: 'chk-aviso' }, 'He leído y acepto el aviso de salud y de privacidad.');
      check.addEventListener('change', () => {
        datos.aceptoAviso = check.checked;
      });
      checkWrap.append(check, lbl);

      const btnSig = crearEl_('button', { type: 'button', className: 'boton-primario' }, 'Continuar');
      btnSig.addEventListener('click', () => {
        if (!datos.aceptoAviso) {
          setError_('Debes aceptar el aviso para continuar.');
          return;
        }
        paso = 2;
        pintarPaso_();
      });

      areaPaso.append(checkWrap, crearEl_('div', { className: 'fila-acciones' }, ''), btnSig);
      return;
    }

    if (paso === 2) {
      areaPaso.append(crearEl_('h1', { className: 'titulo-seccion' }, '2. Código de instalación y contraseña'));

      const gSetup = crearEl_('div', { className: 'campo-grupo' });
      const inSetup = crearEl_('input', { id: 'ob-setup', type: 'password', autocomplete: 'off' });
      inSetup.value = datos.setupCode;
      inSetup.addEventListener('input', () => { datos.setupCode = inSetup.value; });
      gSetup.append(crearEl_('label', { for: 'ob-setup' }, 'Código de instalación (SETUP_CODE)'), inSetup);

      const gPass = crearEl_('div', { className: 'campo-grupo' });
      const inPass = crearEl_('input', { id: 'ob-pass', type: 'password', autocomplete: 'off' });
      inPass.value = datos.password;
      const infoLong = crearEl_('p', { className: 'texto-ayuda' }, `Longitud actual: ${datos.password.length} / mínimo ${CONSTANTES_APP.LONGITUD_MIN_CONTRASENA}`);
      inPass.addEventListener('input', () => {
        datos.password = inPass.value;
        infoLong.textContent = `Longitud actual: ${datos.password.length} / mínimo ${CONSTANTES_APP.LONGITUD_MIN_CONTRASENA}`;
      });
      gPass.append(crearEl_('label', { for: 'ob-pass' }, 'Contraseña maestra (mínimo 12 caracteres)'), inPass, infoLong);

      const gConf = crearEl_('div', { className: 'campo-grupo' });
      const inConf = crearEl_('input', { id: 'ob-conf', type: 'password', autocomplete: 'off' });
      inConf.value = datos.passwordConfirm;
      inConf.addEventListener('input', () => { datos.passwordConfirm = inConf.value; });
      gConf.append(crearEl_('label', { for: 'ob-conf' }, 'Confirmar contraseña'), inConf);

      const btnAtr = crearEl_('button', { type: 'button', className: 'boton-secundario' }, 'Atrás');
      btnAtr.addEventListener('click', () => { paso = 1; pintarPaso_(); });

      const btnSig = crearEl_('button', { type: 'button', className: 'boton-primario' }, 'Configurar cifrado');
      btnSig.addEventListener('click', async () => {
        if (!datos.setupCode.trim()) {
          setError_('Introduce el código de instalación.');
          return;
        }
        const val = validarContrasena(datos.password);
        if (!val.valida) {
          setError_(val.motivo);
          return;
        }
        if (datos.password !== datos.passwordConfirm) {
          setError_('Las contraseñas no coinciden.');
          return;
        }

        btnSig.disabled = true;
        setError_('');
        try {
          const salesResp = await llamarBackend('auth.salts', {}, { esPublica: true });
          if (salesResp.ok && salesResp.data) {
            kdfSaltB64 = salesResp.data.kdf_salt;
            authSaltB64 = salesResp.data.auth_salt;
            iteraciones = Number(salesResp.data.iteraciones) || CONSTANTES_APP.PBKDF2_ITERACIONES_DEFECTO;
          } else {
            kdfSaltB64 = btoa(String.fromCharCode(...generarBytesAleatorios(16)));
            authSaltB64 = btoa(String.fromCharCode(...generarBytesAleatorios(16)));
          }

          claveRecGenerada = generarClaveRecuperacion();
          dekGenerada = await generarDek(true);

          const { kek } = await derivarClavesDesdeContrasena(datos.password, kdfSaltB64, iteraciones);
          const { proofHex } = await derivarClavesDesdeContrasena(datos.password, authSaltB64, iteraciones);
          const { derivarClaveDesdeRecuperacion } = await import('../cripto.js');
          const claveRecCrypto = await derivarClaveDesdeRecuperacion(claveRecGenerada.codigoFormateado, kdfSaltB64, iteraciones);

          const dekEnvueltaPw = await envolverDek(dekGenerada, kek, 'env:pw');
          const dekEnvueltaRec = await envolverDek(dekGenerada, claveRecCrypto, 'env:rec');

          datos.password = '';
          datos.passwordConfirm = '';

          const setupResp = await llamarBackend(
            'auth.setup',
            {
              setup_code: datos.setupCode.trim(),
              proof: proofHex,
              kdf_salt: kdfSaltB64,
              auth_salt: authSaltB64,
              iteraciones,
              dek_envuelta_pw: dekEnvueltaPw,
              dek_envuelta_rec: dekEnvueltaRec
            },
            { esPublica: true }
          );

          if (!setupResp.ok) {
            setError_(setupResp.message || 'No se pudo completar la configuración inicial.');
            return;
          }

          paso = 3;
          pintarPaso_();
        } catch (_err) {
          setError_('Error al derivar o enviar las claves iniciales.');
        } finally {
          btnSig.disabled = false;
        }
      });

      const fila = crearEl_('div', { className: 'fila-acciones' });
      fila.append(btnAtr, btnSig);
      areaPaso.append(gSetup, gPass, gConf, fila);
      return;
    }

    if (paso === 3) {
      const codigo = claveRecGenerada ? claveRecGenerada.codigoFormateado : '';
      areaPaso.append(
        crearEl_('h1', { className: 'titulo-seccion' }, '3. Clave de recuperación'),
        crearEl_('p', { className: 'texto-ayuda' }, 'Se muestra una sola vez. Guárdala fuera de este dispositivo para poder recuperar el acceso si olvidas tu contraseña.'),
        crearEl_('div', { className: 'aviso-caja' }, codigo)
      );

      const btnCopiar = crearEl_('button', { type: 'button', className: 'boton-secundario' }, 'Copiar');
      btnCopiar.addEventListener('click', async () => {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(codigo);
          btnCopiar.textContent = 'Copiada';
        }
      });

      const checkWrap = crearEl_('div', { className: 'campo-grupo' });
      const check = crearEl_('input', { id: 'chk-rec', type: 'checkbox' });
      check.checked = datos.guardeRecuperacion;
      check.addEventListener('change', () => { datos.guardeRecuperacion = check.checked; });
      checkWrap.append(check, crearEl_('label', { for: 'chk-rec' }, 'La he guardado'));

      const btnSig = crearEl_('button', { type: 'button', className: 'boton-primario' }, 'Continuar');
      btnSig.addEventListener('click', () => {
        if (!datos.guardeRecuperacion) {
          setError_('Confirma que has guardado la clave de recuperación para continuar.');
          return;
        }
        paso = 4;
        pintarPaso_();
      });

      areaPaso.append(btnCopiar, checkWrap, crearEl_('div', { className: 'fila-acciones' }, ''), btnSig);
      return;
    }

    if (paso === 4) {
      areaPaso.append(crearEl_('h1', { className: 'titulo-seccion' }, '4. Perfil'));

      const gSexo = crearEl_('div', { className: 'campo-grupo' });
      const selSexo = crearEl_('select', { id: 'ob-sexo' });
      for (const op of [['hombre', 'Hombre'], ['mujer', 'Mujer']]) {
        const opt = crearEl_('option', { value: op[0] }, op[1]);
        if (datos.sexo === op[0]) opt.selected = true;
        selSexo.appendChild(opt);
      }
      selSexo.addEventListener('change', () => { datos.sexo = selSexo.value; });
      gSexo.append(crearEl_('label', { for: 'ob-sexo' }, 'Sexo'), selSexo);

      const gNac = crearEl_('div', { className: 'campo-grupo' });
      const inNac = crearEl_('input', { id: 'ob-nac', type: 'date' });
      inNac.value = datos.fecha_nacimiento;
      inNac.addEventListener('change', () => { datos.fecha_nacimiento = inNac.value; });
      gNac.append(crearEl_('label', { for: 'ob-nac' }, 'Fecha de nacimiento'), inNac);

      const gAlt = crearEl_('div', { className: 'campo-grupo' });
      const inAlt = crearEl_('input', { id: 'ob-alt', type: 'number', inputmode: 'decimal' });
      inAlt.value = String(datos.altura_cm);
      inAlt.addEventListener('input', () => { datos.altura_cm = Number(inAlt.value); });
      gAlt.append(crearEl_('label', { for: 'ob-alt' }, 'Altura (cm)'), inAlt);

      const gPeso = crearEl_('div', { className: 'campo-grupo' });
      const inPeso = crearEl_('input', { id: 'ob-peso', type: 'number', inputmode: 'decimal' });
      inPeso.value = String(datos.peso_inicial_kg);
      inPeso.addEventListener('input', () => { datos.peso_inicial_kg = Number(inPeso.value); });
      gPeso.append(crearEl_('label', { for: 'ob-peso' }, 'Peso actual (kg)'), inPeso);

      const gAct = crearEl_('div', { className: 'campo-grupo' });
      const selAct = crearEl_('select', { id: 'ob-act' });
      for (const op of [['sedentario', 'Sedentario'], ['ligero', 'Ligero'], ['moderado', 'Moderado'], ['alto', 'Alto']]) {
        const opt = crearEl_('option', { value: op[0] }, op[1]);
        if (datos.actividad === op[0]) opt.selected = true;
        selAct.appendChild(opt);
      }
      selAct.addEventListener('change', () => { datos.actividad = selAct.value; });
      gAct.append(crearEl_('label', { for: 'ob-act' }, 'Nivel de actividad'), selAct);

      const btnAtr = crearEl_('button', { type: 'button', className: 'boton-secundario' }, 'Atrás');
      btnAtr.addEventListener('click', () => { paso = 3; pintarPaso_(); });

      const btnSig = crearEl_('button', { type: 'button', className: 'boton-primario' }, 'Continuar');
      btnSig.addEventListener('click', () => {
        const evalPrevia = calcularObjetivoNutricional({
          sexo: datos.sexo,
          fecha_nacimiento: datos.fecha_nacimiento,
          altura_cm: datos.altura_cm,
          peso_kg: datos.peso_inicial_kg,
          actividad: datos.actividad,
          objetivo: 'mantener',
          ritmo: 'suave',
          fechaReferencia: diaLogico()
        });
        if (!evalPrevia.permitido && evalPrevia.bloqueadoPorEdad) {
          setError_(evalPrevia.mensajeBloqueo);
          return;
        }
        if (!evalPrevia.permitido) {
          setError_(evalPrevia.mensajeBloqueo);
          return;
        }
        paso = 5;
        pintarPaso_();
      });

      const fila = crearEl_('div', { className: 'fila-acciones' });
      fila.append(btnAtr, btnSig);
      areaPaso.append(gSexo, gNac, gAlt, gPeso, gAct, fila);
      return;
    }

    if (paso === 5) {
      areaPaso.append(crearEl_('h1', { className: 'titulo-seccion' }, '5. Objetivo y ritmo'));

      const gObj = crearEl_('div', { className: 'campo-grupo' });
      const selObj = crearEl_('select', { id: 'ob-obj' });
      for (const op of [['perder', 'Perder'], ['mantener', 'Mantener'], ['ganar', 'Ganar']]) {
        const opt = crearEl_('option', { value: op[0] }, op[1]);
        if (datos.objetivo === op[0]) opt.selected = true;
        selObj.appendChild(opt);
      }
      gObj.append(crearEl_('label', { for: 'ob-obj' }, 'Objetivo'), selObj);

      const gRit = crearEl_('div', { className: 'campo-grupo' });
      const selRit = crearEl_('select', { id: 'ob-rit' });
      for (const op of [['suave', 'Suave'], ['moderado', 'Moderado']]) {
        const opt = crearEl_('option', { value: op[0] }, op[1]);
        if (datos.ritmo === op[0]) opt.selected = true;
        selRit.appendChild(opt);
      }
      gRit.append(crearEl_('label', { for: 'ob-rit' }, 'Ritmo'), selRit);

      const resumenBox = crearEl_('div', { className: 'aviso-caja', 'aria-live': 'polite' });
      const avisosBox = crearEl_('div', { 'aria-live': 'polite' });

      /**
       * Recalcula y muestra el resumen determinista de objetivo y barreras.
       *
       * @return {!Object} Resultado del calculo nutricional.
       */
      const refrescarResumen = () => {
        const res = calcularObjetivoNutricional({
          sexo: datos.sexo,
          fecha_nacimiento: datos.fecha_nacimiento,
          altura_cm: datos.altura_cm,
          peso_kg: datos.peso_inicial_kg,
          actividad: datos.actividad,
          objetivo: datos.objetivo,
          ritmo: datos.ritmo,
          confirmarSuperavitObesidad: datos.confirmarSuperavit,
          fechaReferencia: diaLogico()
        });

        avisosBox.replaceChildren();
        if (!res.permitido) {
          resumenBox.textContent = res.mensajeBloqueo || 'No es posible calcular este objetivo con los datos indicados.';
          return res;
        }

        resumenBox.textContent =
          `IMC: ${res.imc} (${res.categoria}) · ${res.grasaEstimada.grasaPorcentaje}% (${res.grasaEstimada.nota}) · ` +
          `TMB: ${res.tmb} kcal · GET: ${res.get} kcal · Objetivo: ${res.objetivoKcal} kcal ` +
          `(P: ${res.macros.proteina_g}g, C: ${res.macros.carbohidratos_g}g, G: ${res.macros.grasas_g}g)`;

        for (const av of res.avisos || []) {
          avisosBox.appendChild(crearEl_('div', { className: 'aviso-caja' }, av));
        }
        return res;
      };

      selObj.addEventListener('change', () => {
        datos.objetivo = selObj.value;
        refrescarResumen();
      });
      selRit.addEventListener('change', () => {
        datos.ritmo = selRit.value;
        refrescarResumen();
      });

      const resInicial = refrescarResumen();

      const btnAtr = crearEl_('button', { type: 'button', className: 'boton-secundario' }, 'Atrás');
      btnAtr.addEventListener('click', () => { paso = 4; pintarPaso_(); });

      const btnConfirmar = crearEl_('button', { type: 'button', className: 'boton-primario' }, 'Confirmar objetivo');
      btnConfirmar.addEventListener('click', async () => {
        const resActual = refrescarResumen();
        if (!resActual.permitido) {
          setError_(resActual.mensajeBloqueo || 'Revisa los parámetros de objetivo.');
          return;
        }
        if (resActual.requiereConfirmacionSuperavit && !datos.confirmarSuperavit) {
          datos.confirmarSuperavit = true;
          refrescarResumen();
          setError_('Pulsa Confirmar objetivo de nuevo para aceptar el aviso de superávit con IMC igual o superior a 30.');
          return;
        }

        btnConfirmar.disabled = true;
        try {
          const ahoraIso = new Date().toISOString();
          const fechaHoy = diaLogico();
          const perfilPayload = {
            sexo: datos.sexo,
            fecha_nacimiento: datos.fecha_nacimiento,
            altura_cm: datos.altura_cm,
            actividad: datos.actividad,
            objetivo: datos.objetivo,
            ritmo: datos.ritmo,
            peso_inicial_kg: datos.peso_inicial_kg
          };
          const blobPerfil = await cifrarConAad(perfilPayload, dekGenerada, 'Perfil|perfil|1');
          const filaPerfil = {
            id: 'perfil',
            creado_en: ahoraIso,
            actualizado_en: ahoraIso,
            version: 1,
            eliminado: 0,
            blob: blobPerfil
          };

          await guardarRegistro('meta', { clave: 'dek', valor: dekGenerada });
          await encolarOperacion({
            pestana: 'Perfil',
            accion: 'upsert',
            id: 'perfil',
            version: 1,
            fecha_dia: fechaHoy,
            blob: blobPerfil,
            filaCompleta: filaPerfil
          });

          paso = 6;
          pintarPaso_();
        } catch (_err) {
          setError_('No se pudo guardar el perfil cifrado.');
        } finally {
          btnConfirmar.disabled = false;
        }
      });

      const fila = crearEl_('div', { className: 'fila-acciones' });
      fila.append(btnAtr, btnConfirmar);
      areaPaso.append(gObj, gRit, resumenBox, avisosBox, fila);
      return;
    }

    areaPaso.append(
      crearEl_('h1', { className: 'titulo-seccion' }, '6. Todo listo'),
      crearEl_('p', { className: 'texto-ayuda' }, 'Tu perfil y claves están configurados. Para evitar que Safari limpie los datos locales tras 7 días sin uso, añade esta aplicación a la pantalla de inicio.')
    );
    const btnEmpezar = crearEl_('button', { type: 'button', className: 'boton-primario' }, 'Empezar');
    btnEmpezar.addEventListener('click', () => {
      void acciones.alCompletarOnboarding(dekGenerada);
    });
    areaPaso.append(crearEl_('div', { className: 'fila-acciones' }, ''), btnEmpezar);
  }

  pintarPaso_();
  return () => {};
}