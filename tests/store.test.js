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
