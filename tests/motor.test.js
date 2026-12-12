import test from 'node:test';
import assert from 'node:assert/strict';
import { CTA, round2 } from '../js/model.js';
import { libro, base, mov } from './libro.js';

test('saldos: el banco y la inversión cuadran con lo apuntado', () => {
  const L = libro({ diario: base() });
  assert.equal(L.balanceToDate('5721', '2026-01-31'), 1000 + 2000 - 300 - 250 - 150 - 500 - 20);
  assert.equal(L.balanceToDate('540', '2026-01-31'), 5000 + 500 + 400);
  assert.equal(L.balanceToDate('540', '2026-02-28'), 5000 + 500 + 400 - 900);
  assert.equal(L.balanceToDate('5721', '2025-12-31'), 0);
});

test('un movimiento borrado no cuenta', () => {
  const d = base(); d[3].borrado = 1; const L = libro({ diario: d });
  assert.equal(L.balanceToDate('5721', '2026-01-31'), 1780 + 300);
});

test('PyG: ingresos, gastos y ahorro, sin revalorizaciones ni descuadres', () => {
  const L = libro({ diario: base() });
  const p = L.pygCols([{ from: '2026-01', to: '2026-01' }, { from: '2026-02', to: '2026-02' }, { from: '2026-01', to: '2026-12' }]);
  assert.deepEqual(p.totalIngresos, [2000, 2000, 4000]);
  assert.deepEqual(p.totalGastos, [700, 320, 1020]);
  assert.deepEqual(p.resultado, [1300, 1680, 2980]);
  assert.deepEqual(p.imprevistos, [150, 0, 150]);
  assert.ok(!p.gastos.some((r) => ['663', '659'].includes(r.code)), 'las cuentas de ajuste no salen como categoría de gasto');
  assert.ok(!p.ingresos.some((r) => ['763', '759'].includes(r.code)));
});

test('PyG: lo de las inversiones y los descuadres va aparte y suma el cambio total', () => {
  const p = libro({ diario: base() }).pygCols([{ from: '2026-01', to: '2026-01' }, { from: '2026-02', to: '2026-02' }]);
  assert.deepEqual(p.ajustes.inv, [400, -900]);
  assert.deepEqual(p.ajustes.desc, [-20, 0]);
  assert.deepEqual(p.resultadoTotal, [1680, 780]);
});

test('Inicio y calculadoras: gasto e ingreso del mes sin ajustes', () => {
  const L = libro({ diario: base() });
  assert.equal(L.ingresoMes('2026-01'), 2000);
  assert.equal(L.gastoMes('2026-01').total, 550, 'gasto corriente: sin imprevistos ni ajustes');
  assert.equal(L.gastoMes('2026-01', { incluirImprevistos: true }).total, 700);
  assert.deepEqual(L.realMes('2026-02'), { ing: 2000, gas: 320 });
});

test('«Qué has hecho con tu ahorro» suma exactamente el ahorro', () => {
  const L = libro({ diario: base() });
  const a = L.aplicacion('2026-01-01', '2026-01-31');
  assert.equal(a.total, 1300);
  const conRev = L.aplicacion('2026-01-01', '2026-01-31', { rev: true });
  assert.equal(conRev.total, 1700, 'con revalorizaciones (los descuadres nunca entran)');
});

test('balance: activo = pasivo + patrimonio, y separa el ahorro de los ajustes', () => {
  const L = libro({ diario: base() });
  for (const m of ['2026-01', '2026-02']) {
    const b = L.balance(m);
    assert.equal(b.descuadre, 0, `el balance de ${m} cuadra`);
    assert.equal(b.totalActivo, L.balanceToDate('5721', `${m}-31`) + L.balanceToDate('540', `${m}-31`));
  }
  assert.equal(L.ajustesAcumulados('2026-02'), 400 - 20 - 900);
  assert.equal(L.balance('2026-02').resultado, 2980 + 400 - 20 - 900);
});

test('tus inversiones: valían + metido ± mercado = valen', () => {
  const L = libro({ diario: base() });
  const e = L.invEvol('2026-01-01', '2026-01-31');
  assert.deepEqual([e.ini, e.aportado, e.variacion, e.fin], [5000, 500, 400, 5900]);
  const f = L.invEvol('2026-02-01', '2026-02-28');
  assert.deepEqual([f.ini, f.aportado, f.variacion, f.fin], [5900, 0, -900, 5000]);
});

test('salud financiera: medias sin ajustes y colchón sobre lo líquido', () => {
  const s = libro({ diario: base() }).salud('2026-03-15');
  assert.equal(s.meses, 2);
  assert.equal(s.ingresoMes, 2000);
  assert.equal(s.gastoMes, 510);
  assert.ok(Math.abs(s.tasaAhorro - 2980 / 4000) < 1e-9);
  assert.equal(s.liquido, 3460);
  assert.ok(Math.abs(s.colchon - 3460 / 510) < 1e-9);
});

const rec = (extra = {}) => ({ id: 'r1', nombre: 'Internet', dia: 5, debe: '629', haber: '5721', importe: 30, clase: 'corriente', desde: '2026-01', hasta: '', activo: 1, modo: '', ...extra });

test('automáticos: se generan una vez por mes y no se repiten', () => {
  const L = libro({ diario: base(), recurrentes: [rec()] });
  const gen = L.pendientes('2026-02-20');
  assert.deepEqual(gen.map((r) => r.origen), ['rec:r1:2026-01', 'rec:r1:2026-02']);
  assert.ok(gen.every((r) => r.debe === '629' && r.haber === '5721' && r.importe === 30));
  const L2 = libro({ diario: [...base(), ...gen.map((r, i) => mov(r.fecha, r.concepto, r.debe, r.haber, r.importe, { origen: r.origen, id: `g${i}` }))], recurrentes: [rec()] });
  assert.equal(L2.pendientes('2026-02-20').length, 0);
});

test('automático «cuando lo confirme»: cuenta como gasto, no toca el banco hasta el ✓', () => {
  const L0 = libro({ diario: base(), recurrentes: [rec({ modo: 'confirmar' })] });
  const [g] = L0.pendientes('2026-01-20');
  assert.equal(g.haber, CTA.pagar);
  const fila = mov(g.fecha, g.concepto, g.debe, g.haber, g.importe, { origen: g.origen, id: 'dev1' });
  const L = libro({ diario: [...base(), fila], recurrentes: [rec({ modo: 'confirmar' })] });
  assert.equal(L.balanceToDate('5721', '2026-01-31'), 1780, 'el banco no se mueve');
  assert.equal(L.realMes('2026-01').gas, 730, 'pero el gasto ya cuenta');
  const liq = L.liquidacion(L.rows.find((r) => r.id === 'dev1'), '2026-02-02');
  assert.deepEqual([liq.debe, liq.haber, liq.importe, liq.fecha], [CTA.pagar, '5721', 30, '2026-02-02']);
});

test('gasto pendiente con vencimiento: gasto en su mes, pago al confirmar, aviso al vencer', () => {
  const pd = mov('2026-01-15', 'Billete', '605', CTA.pagar, 200, { origen: 'pdte:2026-02-10:5721', id: 'pd' });
  const L = libro({ diario: [...base(), pd] });
  assert.equal(L.realMes('2026-01').gas, 900);
  assert.equal(L.balanceToDate('5721', '2026-01-31'), 1780);
  assert.equal(L.porConfirmar('2026-02-01').length, 0);
  assert.equal(L.pendientesFuturos('2026-02-01').length, 1);
  assert.equal(L.porConfirmar('2026-02-10').length, 1);
  const liq = L.liquidacion(L.rows.find((r) => r.id === 'pd'), '2026-02-10');
  assert.equal(liq.haber, '5721');
  const b = L.balance('2026-01'); assert.equal(b.descuadre, 0); assert.equal(b.totalPasivo, 200);
});

test('gasto compartido: como gasto solo tu parte; lo demás, en «me deben»', () => {
  const g = mov('2026-01-18', 'Comida', '603', '5721', 20, { asiento: 'c1' });
  const d = mov('2026-01-18', 'Comida (parte que me deben)', CTA.meDeben, '5721', 41, { asiento: 'c1', clase: 'traspaso' });
  const cobro = mov('2026-01-22', 'Me devuelven', '5721', CTA.meDeben, 41, { clase: 'traspaso' });
  const L = libro({ diario: [...base(), g, d] });
  assert.equal(L.realMes('2026-01').gas, 720);
  assert.equal(L.balanceToDate(CTA.meDeben, '2026-01-31'), 41);
  const L2 = libro({ diario: [...base(), g, d, cobro] });
  assert.equal(L2.balanceToDate(CTA.meDeben, '2026-01-31'), 0);
  assert.equal(L2.realMes('2026-01').ing, 2000, 'que te devuelvan no es un ingreso');
  assert.equal(L2.balanceToDate('5721', '2026-01-31'), 1780 - 20);
});

test('previsión de caja: saldo de hoy más lo ya decidido', () => {
  const pd = mov('2026-02-12', 'Billete', '605', CTA.pagar, 200, { origen: 'pdte:2026-02-25:5721' });
  const L = libro({ diario: [...base(), pd], recurrentes: [rec({ dia: 28 })] });
  const p = L.prevision('2026-02-15');
  assert.equal(p.saldo, 3460);
  assert.equal(p.fin, 3460 - 200 - 30, 'el pendiente que vence este mes y el automático del día 28 que aún no ha pasado');
  assert.deepEqual(p.items.map((x) => x.v).sort((a, b) => a - b), [-200, -30]);
});

// ---------- asistente: las herramientas que usa la IA ----------
import { totales as iaTotales, movimientos as iaMovs, saldos as iaSaldos, situacion as iaSituacion, preguntar, sistema } from '../js/ia.js';

test('asistente: totales de un periodo cuadran con la PyG y dejan aparte inversiones y descuadres', () => {
  const L = libro({ diario: base() });
  const t = iaTotales(L, { desde: '2026-01-01', hasta: '2026-01-31', por_mes: true }); const real = L.realMes('2026-01');
  assert.equal(t.ingresos, round2(real.ing)); assert.equal(t.gastos, round2(real.gas)); assert.equal(t.ahorro, round2(real.ing - real.gas));
  assert.equal(round2(t.gastos_por_categoria.reduce((s, c) => s + c.total, 0)), t.gastos);
  assert.deepEqual(Object.keys(t.por_mes), ['2026-01']); assert.equal(t.dias, 31);
  assert.ok(iaTotales(L, { desde: 'ayer', hasta: 'hoy' }).error);
});

test('asistente: buscar movimientos por texto y por cuenta, con total y reparto por mes', () => {
  const L = libro({ diario: base() });
  const m = iaMovs(L, { texto: 'super', tipo: 'gasto' });
  assert.ok(m.n >= 1); assert.equal(m.total, round2(m.muestra.reduce((s, r) => s + r.importe, 0))); assert.equal(round2(Object.values(m.por_mes).reduce((s, x) => s + x.total, 0)), m.total);
  assert.ok(m.muestra.every((r) => /s[uú]per/i.test(r.concepto)));
  assert.ok(iaMovs(L, { cuenta: 'no existe esta cuenta' }).error);
  assert.equal(iaMovs(L, { texto: 'super', limite: 1 }).muestra.length, 1);
});

test('asistente: saldos, situación y conversación con herramientas (API simulada)', async () => {
  const L = libro({ diario: base() });
  const s = iaSaldos(L, { fecha: '2026-01-31' }); assert.equal(s.total_bancos, round2(s.bancos.reduce((t, x) => t + x.saldo, 0)));
  const si = iaSituacion(L, { hoy: '2026-01-31' }); assert.equal(si.mes, '2026-01'); assert.equal(si.ahorro_mes, round2(si.ingresos_mes - si.gastos_mes));
  assert.match(sistema(L, '2026-01-31'), /Hoy es 2026-01-31/);
  // la API pide primero una herramienta y luego contesta
  const vistos = []; let n = 0;
  const fetchFn = async (url, opt) => {
    const body = JSON.parse(opt.body); vistos.push(body); assert.equal(opt.headers['x-api-key'], 'sk-ant-prueba'); n++;
    return { ok: true, status: 200, json: async () => (n === 1
      ? { stop_reason: 'tool_use', usage: { input_tokens: 100, output_tokens: 20 }, content: [{ type: 'tool_use', id: 't1', name: 'totales', input: { desde: '2026-01-01', hasta: '2026-01-31' } }] }
      : { stop_reason: 'end_turn', usage: { input_tokens: 200, output_tokens: 30 }, content: [{ type: 'text', text: 'Has ahorrado.' }] }) };
  };
  const usados = [];
  const r = await preguntar({ L, clave: 'sk-ant-prueba', modelo: 'm', mensajes: [{ role: 'user', content: '¿Cómo fue enero?' }], alUsar: (x) => usados.push(x), fetchFn });
  assert.equal(r.texto, 'Has ahorrado.'); assert.deepEqual(usados, ['totales']); assert.deepEqual(r.uso, { entrada: 300, salida: 50 });
  const res = JSON.parse(vistos[1].messages.at(-1).content[0].content); assert.equal(res.ingresos, iaTotales(L, { desde: '2026-01-01', hasta: '2026-01-31' }).ingresos);
  await assert.rejects(preguntar({ L, clave: 'x', modelo: 'm', mensajes: [], fetchFn: async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid x-api-key' } }) }) }), /no es válida/);
});
