import test from 'node:test';
import assert from 'node:assert/strict';
import { kindOf } from '../js/model.js';
import { initImport, prepararFilas, conciliar, planConciliacion, limpiarConcepto, claveConcepto } from '../js/importar.js';
import { revisar } from '../js/revision.js';
import { libro, base, mov } from './libro.js';

const ctx = (L) => initImport({ S: { libro: L }, isUsable: (c) => !!c && c.activa !== 0 && c.activa !== '0', isGasto: (c) => kindOf(c) === 'gasto', isIngreso: (c) => kindOf(c) === 'ingreso', isPayer: (c) => ['dinero', 'deuda'].includes(kindOf(c)) });
const extracto = [
  { fecha: '2026-01-10', concepto: 'COMPRA EN SUPER', importe: -300 },        // igual al céntimo → se enlaza solo
  { fecha: '2026-01-13', concepto: 'TRANSFERENCIA MAMA', importe: -251.5 },   // parecido (250 el día 12) → a decidir
  { fecha: '2026-01-28', concepto: 'ALGO NUEVO', importe: -42 },              // no hay nada → nuevo
];

test('conciliar: lo igual se enlaza, lo parecido se pregunta y lo demás es nuevo', () => {
  const L = libro({ diario: base() }); ctx(L);
  const rows = prepararFilas(L, '5721', extracto.map((x) => ({ ...x })));
  const r = conciliar(L, '5721', rows);
  const por = Object.fromEntries(rows.map((x) => [x.importe, x]));
  assert.equal(por[-300].estado, 'cuadra'); assert.equal(por[-300].dec.tipo, 'match');
  assert.equal(por[-251.5].estado, 'revisar'); assert.equal(por[-251.5].cands[0].r.concepto, 'Mamá');
  assert.equal(por[-42].estado, 'nuevo');
  assert.ok(r.soloFin.some((s) => s.r.concepto === 'Avería'), 'lo apuntado que no está en el extracto se enseña aparte');
});

test('conciliar: aplicar no pisa lo manual, ajusta si se pide y reimportar no duplica', () => {
  const L = libro({ diario: base() }); ctx(L);
  const rows = prepararFilas(L, '5721', extracto.map((x) => ({ ...x })));
  const { soloFin } = conciliar(L, '5721', rows);
  const parecido = rows.find((x) => x.importe === -251.5); parecido.dec = { tipo: 'match', id: parecido.cands[0].r.id, ajustar: true };
  const nuevo = rows.find((x) => x.importe === -42); nuevo.cat = '600'; nuevo.dec = { tipo: 'nuevo' };
  const { upd, add } = planConciliacion(L, '5721', rows, soloFin);
  assert.equal(add.length, 1); assert.equal(add[0].importe, 42); assert.equal(add[0].debe, '600'); assert.equal(add[0].haber, '5721');
  const mama = upd.find((u) => u.concepto === 'Mamá'); assert.equal(mama.importe, 251.5); assert.equal(mama.fecha, '2026-01-13');
  const sup = upd.find((u) => u.concepto === 'Súper' && u.fecha === '2026-01-10'); assert.equal(sup.importe, 300); assert.ok(sup.conciliado);
  // segunda pasada con el resultado aplicado
  const byId = new Map(upd.map((u) => [u.id, u]));
  const L2 = libro({ diario: [...L.rows.map((r) => byId.get(r.id) || r), ...add.map((a, i) => ({ ...a, id: `n${i}` }))] }); ctx(L2);
  const rows2 = prepararFilas(L2, '5721', extracto.map((x) => ({ ...x }))); conciliar(L2, '5721', rows2);
  assert.ok(rows2.every((x) => x.estado === 'hecho'), 'al reimportar, todo sale como ya conciliado');
});

test('conceptos: la versión corta quita el ruido del banco', () => {
  assert.equal(limpiarConcepto('COMPRA EN MERCADONA GANDIA, CON LA TARJETA : 5489XXXXXXXX1234 EL 2026-11-03'), 'MERCADONA GANDIA');
  assert.equal(claveConcepto('Compra en Plenergy Gandía 123'), claveConcepto('COMPRA EN PLENERGY GANDIA 999'));
});

test('revisión: encuentra duplicados y cuentas que no existen', () => {
  const dup = mov('2026-01-11', 'Súper', '600', '5721', 300);
  const rara = mov('2026-01-15', 'Raro', '999', '5721', 10);
  const hall = revisar(libro({ diario: [...base(), dup, rara] }), '2026-03-01');
  assert.ok(hall.some((h) => h.tipo === 'duplicado'));
  assert.ok(hall.some((h) => h.tipo === 'sincuenta' && h.nivel === 'error'));
  assert.equal(revisar(libro({ diario: base() }), '2026-03-01').filter((h) => h.nivel === 'error').length, 0, 'un libro sano no da errores');
});
