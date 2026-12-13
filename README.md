# Control Calorico PWA + Google Apps Script + Gemini

Aplicacion web progresiva (PWA) de control calorico y de macronutrientes para un solo usuario, con cifrado en el cliente, persistencia en Google Sheets via Google Apps Script y estimacion nutricional con Gemini.

## Decisiones y supuestos anotados en Fase 0

- Pestana `Movimientos`: en el esquema de columnas se usa el identificador de pestana `pestana` sin tilde (`op_id`, `ts_servidor`, `pestana`, `entidad_id`, `accion`, `device_id`, `version`).
- Proteccion de hojas en `inicializarHoja()`: se aplica proteccion sobre las pestanas creadas respetando los permisos de la cuenta de Google.
- Limite de frecuencia general en `doPost`: acotado segun el modelo configurado entre 5 y 15 RPM.

## Despliegue inicial (Fase 0)

1. Activar verificacion en dos pasos o passkey en la cuenta de Google.
2. Crear la hoja de Google Sheets y abrir Extensiones > Apps Script.
3. Crear la clave en Google AI Studio y configurar en Propiedades de la secuencia de comandos: `GEMINI_API_KEY`, `SETUP_CODE` y `GEMINI_MODEL`.
4. Ejecutar `inicializarHoja()` una vez desde el editor de Apps Script y publicar el Web App (Ejecutar como: Yo; Acceso: Cualquier persona).