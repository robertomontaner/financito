import test from 'node:test';
import assert from 'node:assert/strict';
import { TABLES } from '../js/model.js';
import { SheetsStore, ConflictError } from '../js/store.js';

// Hoja simulada en memoria: lo justo de la API de Sheets que usa la app
function hojaFalsa() {
  const hoja = {}; for (const t of Object.keys(TABLES)) hoja[t] = [TABLES[t].slice()];
  hoja.Diario.push(['a1', 'a1', '2026-12-01', 'Café', '603', '5721', 2.5, 'corriente', 'manual', '', '2026-12-01', '', '', ''], ['a2', 'a2', '2026-12-02', 'Pan', '600', '5721', 1.2, 'corriente', 'manual', '', '2026-12-02', '', '', '']);
  const st = new SheetsStore(); st.sheetId = 'x';
  const fila = (rg) => { const m = decodeURIComponent(rg).match(/^(\w+)!A(\d+)/); return [m[1], Number(m[2])]; };
  st.api = async (url, opt) => {
    if (/fields=sheets/.test(url)) return { sheets: Object.keys(TABLES).map((t) => ({ properties: { title: t } })) };
    if (/values:batchGet/.test(url)) return { valueRanges: [...url.matchAll(/ranges=([^&]+)/g)].map((m) => { const d = decodeURIComponent(m[1]); if (!d.includes('!')) return { values: hoja[d].map((x) => x.slice()) }; const [t, n] = fila(m[1]); return { values: [hoja[t][n - 1].slice()] }; }) };
    if (/values:batchUpdate/.test(url)) { for (const d of JSON.parse(opt.body).data) { const [t, n] = fila(d.range); hoja[t][n - 1] = d.values[0]; } return {}; }
    throw new Error(`no simulado: ${url}`);
  };
  return { st, hoja };
}

test('guardar: una edición normal se escribe, también dos seguidas', async () => {
  const { st, hoja } = hojaFalsa(); const db = await st.load();
  await st.update('Diario', [{ ...db.Diario[0], importe: 3 }]); assert.equal(hoja.Diario[1][6], 3);
  await st.update('Diario', [{ ...db.Diario[0], importe: 3.1 }]); assert.equal(hoja.Diario[1][6], 3.1);
});

test('guardar: si la fila cambió en otro dispositivo, no se pisa', async () => {
  const { st, hoja } = hojaFalsa(); const db = await st.load();
  hoja.Diario[2][6] = 9.99; // otro dispositivo
  await assert.rejects(() => st.update('Diario', [{ ...db.Diario[1], concepto: 'Pan integral' }]), ConflictError);
  assert.equal(hoja.Diario[2][3], 'Pan'); assert.equal(hoja.Diario[2][6], 9.99);
  const db2 = await st.load(); await st.update('Diario', [{ ...db2.Diario[1], concepto: 'Pan integral' }]);
  assert.equal(hoja.Diario[2][3], 'Pan integral');
});

// ---- sin conexión: copia local y cola
test('sin conexión: lo apuntado va a una cola, se ve al instante y se envía una sola vez', async () => {
  const mem = new Map(); globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const { cacheDb, cola, OfflineStore } = await import('../js/store.js');
  const { st, hoja } = hojaFalsa(); const add = st.add?.bind(st);
  st.add = async (t, rows) => { for (const o of rows) hoja[t].push(TABLES[t].map((k) => o[k] ?? '')); };
  cacheDb.save(await st.load());
  const off = new OfflineStore();
  await off.add('Diario', [{ id: 'q1', asiento: 'q1', fecha: '2026-12-05', concepto: 'Sin red', debe: '600', haber: '5721', importe: 7 }]);
  assert.equal(cola.n(), 1);
  assert.ok((await off.load()).Diario.some((r) => r.id === 'q1'), 'se ve aunque no haya red');
  await assert.rejects(() => off.update('Diario', [{}]), /Sin conexión/);
  assert.equal(await cola.enviar(st), 1); assert.equal(cola.n(), 0);
  assert.equal(hoja.Diario.filter((r) => r[0] === 'q1').length, 1);
  cola.push('Diario', [{ id: 'q1', concepto: 'repetido' }]); // si se quedó a medias y se reintenta, no duplica
  assert.equal(await cola.enviar(st), 0); assert.equal(hoja.Diario.filter((r) => r[0] === 'q1').length, 1);
  void add;
});

import { seedData } from '../js/store.js';
import { Libro, kindOf as kindOfC, CUENTAS_BASICAS } from '../js/model.js';
test('hoja nueva: categorías básicas genéricas, con las cuentas que la app necesita y sin automatizaciones', () => {
  const s = seedData(true); assert.equal(s.Cuentas, CUENTAS_BASICAS); assert.equal(s.Recurrentes.length, 0);
  const codigos = s.Cuentas.map((c) => c.codigo); assert.equal(new Set(codigos).size, codigos.length, 'sin códigos repetidos');
  for (const c of ['100', '540', '5701', '5721', '5726', '659', '759', '663', '763', '681', '281', '700']) assert.ok(codigos.includes(c), `falta ${c}`);
  assert.ok(!s.Cuentas.some((c) => /mam[aá]|revolut|mediolanum|openbank|amazon|gimnasio/i.test(c.nombre)), 'nada personal');
  const L = new Libro({ Cuentas: s.Cuentas, Diario: [], Config: [] }); assert.equal(L.principal, '5721'); assert.equal(L.fondo, '5726'); assert.ok(L.isInv('540'));
  assert.ok(s.Cuentas.filter((c) => kindOfC(c) === 'gasto' && c.grupo === 'Gastos variables').length >= 5);
  assert.ok(seedData().Cuentas.some((c) => c.nombre === 'Mediolanum'), 'el modo demo sigue con su plan');
});
