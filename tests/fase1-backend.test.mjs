import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';

function crearEntornoAppsScript() {
  const props = new Map();
  const cache = new Map();

  const hojas = {
    Config: {
      headers: ['clave', 'valor'],
      rows: [
        ['tz', 'Europe/Madrid'],
        ['ia_max_minuto', '5'],
        ['ia_max_dia', '30']
      ]
    },
    Perfil: {
      headers: ['id', 'creado_en', 'actualizado_en', 'version', 'eliminado', 'blob'],
      rows: []
    },
    Peso: {
      headers: ['id', 'fecha_dia', 'creado_en', 'actualizado_en', 'version', 'eliminado', 'blob'],
      rows: []
    },
    Comidas: {
      headers: ['id', 'fecha_dia', 'creado_en', 'actualizado_en', 'version', 'eliminado', 'blob'],
      rows: []
    },
    Biblioteca: {
      headers: ['id', 'creado_en', 'actualizado_en', 'version', 'eliminado', 'blob'],
      rows: []
    },
    Resumenes: {
      headers: ['id', 'fecha_inicio', 'creado_en', 'actualizado_en', 'version', 'eliminado', 'blob'],
      rows: []
    },
    Movimientos: {
      headers: ['op_id', 'ts_servidor', 'pestana', 'entidad_id', 'accion', 'device_id', 'version'],
      rows: []
    },
    RegistroIA: {
      headers: ['ts', 'tipo', 'ok', 'ms', 'codigo_error'],
      rows: []
    }
  };

  function crearHojaMock(nombre) {
    const store = hojas[nombre];
    return {
      getLastRow() {
        return 1 + store.rows.length;
      },
      getRange(row, col, numRows, numCols) {
        return {
          getValues() {
            const out = [];
            for (let r = 0; r < numRows; r++) {
              const filaIdx = row - 2 + r;
              const fila = filaIdx >= 0 && filaIdx < store.rows.length ? store.rows[filaIdx] : [];
              const slice = [];
              for (let c = 0; c < numCols; c++) {
                slice.push(fila[col - 1 + c] ?? '');
              }
              out.push(slice);
            }
            return out;
          },
          setValues(values) {
            for (let r = 0; r < values.length; r++) {
              const targetRow = row - 2 + r;
              if (targetRow < 0) continue;
              while (store.rows.length <= targetRow) {
                store.rows.push(new Array(store.headers.length).fill(''));
              }
              for (let c = 0; c < values[r].length; c++) {
                store.rows[targetRow][col - 1 + c] = values[r][c];
              }
            }
          }
        };
      }
    };
  }

  const ssMock = {
    getSheetByName(nombre) {
      if (!hojas[nombre]) return null;
      return crearHojaMock(nombre);
    }
  };

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Array,
    Object,
    Boolean,
    RegExp,
    Error,
    isNaN,
    isFinite,
    parseInt,
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(text) {
        return {
          _text: text,
          _mime: 'text/plain',
          setMimeType(mime) {
            this._mime = mime;
            return this;
          },
          getContent() {
            return this._text;
          },
          getMimeType() {
            return this._mime;
          }
        };
      }
    },
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(k) {
            return props.has(k) ? props.get(k) : null;
          },
          setProperty(k, v) {
            props.set(k, String(v));
          },
          deleteProperty(k) {
            props.delete(k);
          }
        };
      }
    },
    CacheService: {
      getScriptCache() {
        return {
          get(k) {
            const item = cache.get(k);
            if (!item) return null;
            if (Date.now() > item.exp) {
              cache.delete(k);
              return null;
            }
            return item.val;
          },
          put(k, v, ttlSec) {
            cache.set(k, { val: String(v), exp: Date.now() + ttlSec * 1000 });
          }
        };
      }
    },
    LockService: {
      getScriptLock() {
        return {
          waitLock() {},
          releaseLock() {}
        };
      }
    },
    SpreadsheetApp: {
      getActiveSpreadsheet() {
        return ssMock;
      }
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      newBlob(input) {
        const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
        return {
          getBytes() {
            return Array.from(buf);
          }
        };
      },
      computeDigest(_alg, bytes) {
        const buf = Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b)));
        const digest = crypto.createHash('sha256').update(buf).digest();
        return Array.from(digest);
      },
      computeHmacSha256Signature(msgBytes, keyBytes) {
        const msgBuf = Buffer.from(msgBytes.map((b) => (b < 0 ? b + 256 : b)));
        const keyBuf = Buffer.from(keyBytes.map((b) => (b < 0 ? b + 256 : b)));
        const mac = crypto.createHmac('sha256', keyBuf).update(msgBuf).digest();
        return Array.from(mac);
      },
      base64Encode(bytes) {
        const buf = Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b)));
        return buf.toString('base64');
      },
      getUuid() {
        return crypto.randomUUID();
      }
    }
  };

  vm.createContext(sandbox);

  const archivos = [
    'backend/constantes.gs',
    'backend/firma.gs',
    'backend/validar.gs',
    'backend/auth.gs',
    'backend/hojas.gs',
    'backend/main.gs'
  ];

  for (const rel of archivos) {
    const full = path.resolve(process.cwd(), rel);
    const code = fs.readFileSync(full, 'utf8');
    vm.runInContext(code, sandbox, { filename: rel });
  }

  return { sandbox, props, cache, hojas };
}

function firmarPeticionNode(reqBase, secretoHash) {
  const payloadStr = JSON.stringify(reqBase.payload ?? {});
  const canonical = `${reqBase.v}|${reqBase.action}|${reqBase.ts}|${reqBase.nonce}|${reqBase.token ?? ''}|${payloadStr}`;
  const sig = crypto.createHmac('sha256', secretoHash).update(canonical, 'utf8').digest('base64');
  return { ...reqBase, sig };
}

function postJson(sandbox, bodyObj) {
  const raw = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj);
  const out = sandbox.doPost({ postData: { contents: raw } });
  return JSON.parse(out.getContent());
}

test('5 logins fallidos activan el bloqueo AUTH_LOCKED sin trazas internas', () => {
  const { sandbox, props } = crearEntornoAppsScript();
  props.set('SETUP_CODE', 'codigo-secreto-test');
  const proofValido = 'a'.repeat(64);

  const setupRes = postJson(sandbox, {
    v: 1,
    action: 'auth.setup',
    ts: Date.now(),
    nonce: crypto.randomUUID(),
    payload: {
      setup_code: 'codigo-secreto-test',
      proof: proofValido,
      dek_envuelta_pw: 'env_pw_' + 'x'.repeat(24),
      dek_envuelta_rec: 'env_rec_' + 'y'.repeat(24)
    }
  });
  assert.equal(setupRes.ok, true);

  let ultimoRes = null;
  for (let i = 0; i < 5; i++) {
    ultimoRes = postJson(sandbox, {
      v: 1,
      action: 'auth.login',
      ts: Date.now(),
      nonce: crypto.randomUUID(),
      payload: { proof: 'b'.repeat(64) }
    });
    assert.equal(ultimoRes.ok, false);
  }

  assert.equal(ultimoRes.code, 'AUTH_LOCKED');
  assert.ok(typeof ultimoRes.retry_after_s === 'number' && ultimoRes.retry_after_s > 0);
  const serialized = JSON.stringify(ultimoRes);
  assert.equal(serialized.includes('Error:'), false);
  assert.equal(serialized.includes('at '), false);
});

test('nonce repetido y ts de hace 10 minutos se rechazan en peticiones firmadas', () => {
  const { sandbox, props } = crearEntornoAppsScript();
  props.set('SETUP_CODE', 'codigo-secreto-test');
  const proof = 'c'.repeat(64);

  postJson(sandbox, {
    v: 1,
    action: 'auth.setup',
    ts: Date.now(),
    nonce: crypto.randomUUID(),
    payload: {
      setup_code: 'codigo-secreto-test',
      proof,
      dek_envuelta_pw: 'env_pw_' + '1'.repeat(24),
      dek_envuelta_rec: 'env_rec_' + '2'.repeat(24)
    }
  });

  const loginRes = postJson(sandbox, {
    v: 1,
    action: 'auth.login',
    ts: Date.now(),
    nonce: crypto.randomUUID(),
    payload: { proof }
  });
  assert.equal(loginRes.ok, true);

  const token = loginRes.data.token;
  const secreto = loginRes.data.secreto;
  const secretoHash = crypto.createHash('sha256').update(secreto, 'utf8').digest('hex');

  const nonceRepetido = crypto.randomUUID();
  const peticion1 = firmarPeticionNode({
    v: 1,
    action: 'sync.pull',
    ts: Date.now(),
    nonce: nonceRepetido,
    token,
    payload: {}
  }, secretoHash);

  const res1 = postJson(sandbox, peticion1);
  assert.equal(res1.ok, true);

  const resRepetida = postJson(sandbox, peticion1);
  assert.equal(resRepetida.ok, false);
  assert.equal(resRepetida.code, 'AUTH_INVALID');

  const peticionVieja = firmarPeticionNode({
    v: 1,
    action: 'sync.pull',
    ts: Date.now() - 10 * 60 * 1000,
    nonce: crypto.randomUUID(),
    token,
    payload: {}
  }, secretoHash);

  const resVieja = postJson(sandbox, peticionVieja);
  assert.equal(resVieja.ok, false);
  assert.equal(resVieja.code, 'AUTH_INVALID');
});

test('sync.push repetido con mismo op_id no duplica filas y version incorrecta devuelve conflicto', () => {
  const { sandbox, props, hojas } = crearEntornoAppsScript();
  props.set('SETUP_CODE', 'codigo-secreto-test');
  const proof = 'd'.repeat(64);

  postJson(sandbox, {
    v: 1,
    action: 'auth.setup',
    ts: Date.now(),
    nonce: crypto.randomUUID(),
    payload: {
      setup_code: 'codigo-secreto-test',
      proof,
      dek_envuelta_pw: 'env_pw_' + '3'.repeat(24),
      dek_envuelta_rec: 'env_rec_' + '4'.repeat(24)
    }
  });

  const loginRes = postJson(sandbox, {
    v: 1,
    action: 'auth.login',
    ts: Date.now(),
    nonce: crypto.randomUUID(),
    payload: { proof }
  });

  const token = loginRes.data.token;
  const secretoHash = crypto.createHash('sha256').update(loginRes.data.secreto, 'utf8').digest('hex');
  const entidadId = crypto.randomUUID();
  const opId = crypto.randomUUID();

  const opCrear = {
    op_id: opId,
    pestana: 'Comidas',
    accion: 'crear',
    id: entidadId,
    version: 1,
    fecha_dia: '2026-12-12',
    blob: 'AAAA' + 'B'.repeat(24)
  };

  const push1 = postJson(sandbox, firmarPeticionNode({
    v: 1,
    action: 'sync.push',
    ts: Date.now(),
    nonce: crypto.randomUUID(),
    token,
    payload: { operaciones: [opCrear] }
  }, secretoHash));
  assert.equal(push1.ok, true);
  assert.equal(push1.data.resultados[0].estado, 'ok');
  assert.equal(hojas.Comidas.rows.length, 1);

  const pushDuplicada = postJson(sandbox, firmarPeticionNode({
    v: 1,
    action: 'sync.push',
    ts: Date.now(),
    nonce: crypto.randomUUID(),
    token,
    payload: { operaciones: [opCrear] }
  }, secretoHash));
  assert.equal(pushDuplicada.ok, true);
  assert.equal(pushDuplicada.data.resultados[0].estado, 'duplicada');
  assert.equal(hojas.Comidas.rows.length, 1);

  const pushConflicto = postJson(sandbox, firmarPeticionNode({
    v: 1,
    action: 'sync.push',
    ts: Date.now(),
    nonce: crypto.randomUUID(),
    token,
    payload: {
      operaciones: [{
        op_id: crypto.randomUUID(),
        pestana: 'Comidas',
        accion: 'actualizar',
        id: entidadId,
        version: 1,
        fecha_dia: '2026-12-12',
        blob: 'CCCC' + 'D'.repeat(24)
      }]
    }
  }, secretoHash));
  assert.equal(pushConflicto.ok, true);
  assert.equal(pushConflicto.data.resultados[0].estado, 'conflicto');
  assert.equal(pushConflicto.data.resultados[0].version_actual, 1);
});