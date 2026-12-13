'use strict';

export const TEXTOS = Object.freeze({
  errorMenorEdad: 'Esta aplicacion no esta pensada para menores de 18 anos.',
  errorRangoEdad: 'La edad debe estar comprendida entre 18 y 100 anos.',
  errorRangoAltura: 'La altura debe estar entre 120 y 230 cm.',
  errorRangoPeso: 'El peso debe estar entre 30 y 300 kg.',
  avisoBajoPesoSinPerder: 'Con un IMC inferior a 18,5 no se permite el objetivo de perder peso. Consulta con un profesional sanitario.',
  avisoSueloCalorico: 'El objetivo se ha ajustado al suelo calorico seguro porque el calculo inicial quedaba por debajo.',
  avisoDeficitMaximo: 'El ritmo de perdida se ha limitado para no superar el limite diario de deficit seguro.',
  avisoRitmoPerdida: 'La perdida semanal estimada supera el 1 % del peso corporal y no esta permitida.',
  avisoCambioPesoBrusco: 'El nuevo peso difiere mas de 3 kg respecto al anterior en menos de 48 horas. Confirma si el dato es correcto.',
  avisoIngestaBaja: 'Durante 3 dias seguidos con al menos 2 comidas registradas la ingesta ha quedado por debajo del suelo calorico. Revisa tus registros y consulta con un profesional si lo necesitas.',
  avisoSuperavitObesidad: 'Con un IMC de 30 o superior, iniciar un objetivo de ganar peso requiere revision y confirmacion previa.',
  etiquetaGrasaOrientativa: 'Estimacion orientativa, puede errar varios puntos.',
  etiquetaBalanceOrientativo: 'Orientativo.',
  categoriaImcBajoPeso: 'Bajo peso',
  categoriaImcNormal: 'Normal',
  categoriaImcSobrepeso: 'Sobrepeso',
  categoriaImcObesidad: 'Obesidad',
  errorContrasenaCorta: 'La contrasena debe tener al menos 12 caracteres.',
  errorContrasenaComun: 'Elige una contrasena menos predecible.',
  errorDescifrado: 'No se ha podido descifrar el registro con la clave actual o el contexto indicado.'
});