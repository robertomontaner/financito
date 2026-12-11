import test from 'node:test';
import assert from 'node:assert/strict';
import { CTA } from '../js/model.js';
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
