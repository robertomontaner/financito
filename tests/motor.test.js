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
  await assert.rejects(preguntar({ L, clave: 'sk-ant-x', modelo: 'm', mensajes: [], fetchFn: async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid x-api-key' } }) }) }), /no es válida/);
});

import { interpretarApunte, proponerCategorias, cargarModelos, modeloPorDefecto, costeAprox } from '../js/ia.js';
const fichaFalsa = (input, visto) => async (url, opt) => { const b = JSON.parse(opt.body); visto?.push(b); return { ok: true, status: 200, json: async () => ({ usage: { input_tokens: 700, output_tokens: 60 }, content: [{ type: 'tool_use', id: 'x', name: b.tool_choice.name, input }] }) }; };

test('asistente: una frase se convierte en apunte con cuentas que existen (y lo que no existe se deja vacío)', async () => {
  const L = libro({ diario: base() }); const visto = [];
  const r = await interpretarApunte(L, 'ayer 23 de cena con mediolanum', { clave: 'sk-ant-k', modelo: 'm', hoy: '2026-01-31', fetchFn: fichaFalsa({ tipo: 'gasto', importe: -23, concepto: 'Cena', fecha: '2026-01-30', categoria: 'no existe', banco: 'Mediolanum' }, visto) });
  assert.deepEqual({ ...r.apunte }, { tipo: 'gasto', importe: 23, concepto: 'Cena', fecha: '2026-01-30', categoria: '', banco: '5721', destino: '', imprevisto: false });
  assert.equal(visto[0].tool_choice.name, 'apunte'); assert.match(visto[0].system, /Hoy es sábado 2026-01-31/); assert.match(visto[0].system, /5721 Mediolanum/);
  const t = await interpretarApunte(L, 'paso 500 a trade', { clave: 'sk-ant-k', modelo: 'm', hoy: '2026-01-31', fetchFn: fichaFalsa({ tipo: 'traspaso', importe: 500, concepto: 'Ahorro', fecha: 'mañana', banco: '5721', destino: '540', categoria: '600' }) });
  assert.equal(t.apunte.destino, '540'); assert.equal(t.apunte.categoria, ''); assert.equal(t.apunte.fecha, '2026-01-31', 'una fecha rara pasa a hoy');
});

test('asistente: propuestas del importador solo con cuentas válidas para el signo del movimiento', async () => {
  const L = libro({ diario: base() });
  const filas = [{ i: 0, fecha: '2026-01-05', importe: -12, concepto: 'MERCADONA' }, { i: 1, fecha: '2026-01-06', importe: 900, concepto: 'TRANSFERENCIA' }, { i: 2, fecha: '2026-01-07', importe: -5, concepto: 'X' }];
  const r = await proponerCategorias(L, filas, '5721', { clave: 'sk-ant-k', modelo: 'm', fetchFn: fichaFalsa({ propuestas: [{ i: 0, cuenta: '600', motivo: 'supermercado' }, { i: 1, cuenta: '600', motivo: 'un gasto no vale para un cobro' }, { i: 2, cuenta: '5721' }, { i: 9, cuenta: '600' }] }) });
  assert.deepEqual(r.propuestas, [{ i: 0, cuenta: '600', motivo: 'supermercado' }]); assert.deepEqual(r.uso, { entrada: 700, salida: 60 });
});

test('asistente: lista de modelos, Haiku más reciente por defecto y coste aproximado', async () => {
  const ls = await cargarModelos('sk-ant-k', async () => ({ ok: true, status: 200, json: async () => ({ data: [{ id: 'claude-haiku-4', display_name: 'Haiku 4', created_at: '2025-01-01' }, { id: 'claude-sonnet-9', display_name: 'Sonnet 9', created_at: '2026-11-01' }, { id: 'claude-haiku-9', display_name: 'Haiku 9', created_at: '2026-10-01' }] }) }));
  assert.deepEqual(ls.map((m) => m.id), ['claude-sonnet-9', 'claude-haiku-9', 'claude-haiku-4']); assert.equal(modeloPorDefecto(ls), 'claude-haiku-9'); assert.equal(modeloPorDefecto([]), 'claude-haiku-5-5');
  assert.equal(costeAprox('claude-haiku-9', { entrada: 1e6, salida: 1e6 }), 0.6); assert.equal(costeAprox('otro', { entrada: 1, salida: 1 }), null);
  await assert.rejects(cargarModelos('sk-ant-k', async () => ({ ok: false, status: 401, json: async () => ({}) })), /no es válida/);
});

import { proveedor, aOpenAI, deOpenAI } from '../js/ia.js';
test('asistente: con una clave de OpenAI se traduce la conversación, las herramientas y la respuesta', async () => {
  assert.equal(proveedor('sk-ant-abc'), 'anthropic'); assert.equal(proveedor('sk-proj-abc'), 'openai');
  const L = libro({ diario: base() }); const vistos = []; let n = 0;
  const fetchFn = async (url, opt) => {
    vistos.push({ url, h: opt.headers, b: JSON.parse(opt.body) }); n++;
    return { ok: true, status: 200, json: async () => (n === 1
      ? { choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'totales', arguments: '{"desde":"2026-01-01","hasta":"2026-01-31"}' } }] } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }
      : { choices: [{ finish_reason: 'stop', message: { content: 'Has ahorrado.' } }], usage: { prompt_tokens: 200, completion_tokens: 30 } }) };
  };
  const r = await preguntar({ L, clave: 'sk-proj-x', modelo: 'gpt-6-luna', mensajes: [{ role: 'user', content: '¿Cómo fue enero?' }], fetchFn });
  assert.equal(r.texto, 'Has ahorrado.'); assert.deepEqual(r.uso, { entrada: 300, salida: 50 });
  assert.equal(vistos[0].url, 'https://api.openai.com/v1/chat/completions'); assert.equal(vistos[0].h.authorization, 'Bearer sk-proj-x'); assert.equal(vistos[0].h['x-api-key'], undefined);
  assert.equal(vistos[0].b.messages[0].role, 'system'); assert.equal(vistos[0].b.tools[0].type, 'function'); assert.ok(vistos[0].b.tools[0].function.parameters);
  const m = vistos[1].b.messages; assert.equal(m.at(-2).tool_calls[0].id, 'c1'); assert.equal(m.at(-1).role, 'tool'); assert.equal(m.at(-1).tool_call_id, 'c1');
  assert.equal(JSON.parse(m.at(-1).content).ingresos, iaTotales(L, { desde: '2026-01-01', hasta: '2026-01-31' }).ingresos);
  // ficha forzada (apuntar con una frase) y errores
  const a = await interpretarApunte(L, 'cena 23', { clave: 'sk-proj-x', modelo: 'gpt-6-luna', hoy: '2026-01-31', fetchFn: async (u, o) => { const b = JSON.parse(o.body); assert.deepEqual(b.tool_choice, { type: 'function', function: { name: 'apunte' } }); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { tool_calls: [{ id: 'c', function: { name: 'apunte', arguments: '{"tipo":"gasto","importe":23,"concepto":"Cena","fecha":"2026-01-31","banco":"5721"}' } }] } }], usage: {} }) }; } });
  assert.equal(a.apunte.importe, 23); assert.equal(a.apunte.banco, '5721');
  await assert.rejects(preguntar({ L, clave: 'sk-x', modelo: 'm', mensajes: [], fetchFn: async () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } }) }) }), /límite de uso|no tiene saldo/);
  assert.deepEqual(deOpenAI({ choices: [{ message: { tool_calls: [{ id: 'z', function: { name: 'saldos', arguments: 'no es json' } }] } }] }).content[0].input, {});
  assert.equal(aOpenAI({ model: 'm', system: 's', max_tokens: 300, messages: [{ role: 'user', content: 'hola' }] }).max_completion_tokens, 4000);
  // modelos de OpenAI: solo los de texto y, por defecto, el barato
  const ls = await cargarModelos('sk-proj-x', async () => ({ ok: true, status: 200, json: async () => ({ data: [{ id: 'gpt-6-sol', created: 1790000000 }, { id: 'gpt-6-luna', created: 1780000000 }, { id: 'gpt-image-2', created: 1795000000 }, { id: 'whisper-1', created: 1 }] }) }));
  assert.deepEqual(ls.map((x) => x.id), ['gpt-6-sol', 'gpt-6-luna']); assert.equal(modeloPorDefecto(ls, 'openai'), 'gpt-6-luna'); assert.equal(modeloPorDefecto([], 'openai'), 'gpt-6-luna');
});

test('asistente con OpenAI: reasoning_effort «none» para poder usar herramientas, y sin él si el modelo lo rechaza', async () => {
  const L = libro({ diario: base() }); const cuerpos = [];
  const ok = { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Vale.' } }], usage: {} }) };
  await preguntar({ L, clave: 'sk-proj-x', modelo: 'gpt-6-luna', mensajes: [{ role: 'user', content: 'hola' }], fetchFn: async (u, o) => { cuerpos.push(JSON.parse(o.body)); return ok; } });
  assert.equal(cuerpos[0].reasoning_effort, 'none');
  const viejo = []; const f = async (u, o) => { const b = JSON.parse(o.body); viejo.push(b.reasoning_effort); return b.reasoning_effort ? { ok: false, status: 400, json: async () => ({ error: { message: "Unsupported parameter: 'reasoning_effort' is not supported with this model." } }) } : ok; };
  const r = await preguntar({ L, clave: 'sk-proj-x', modelo: 'gpt-viejo', mensajes: [{ role: 'user', content: 'hola' }], fetchFn: f });
  assert.equal(r.texto, 'Vale.'); assert.deepEqual(viejo, ['none', undefined]);
  await preguntar({ L, clave: 'sk-proj-x', modelo: 'gpt-viejo', mensajes: [{ role: 'user', content: 'otra' }], fetchFn: f }); assert.deepEqual(viejo, ['none', undefined, undefined], 'la segunda vez ya no lo intenta');
  const ls = [{ id: 'gpt-6-luna-healthcare' }, { id: 'gpt-6-sol' }, { id: 'gpt-6-luna' }]; assert.equal(modeloPorDefecto(ls, 'openai'), 'gpt-6-luna');
  assert.equal(modeloPorDefecto([{ id: 'gpt-6-luna-healthcare' }], 'openai'), 'gpt-6-luna-healthcare');
});

import { simularMes, simuMensual, puedoPermitirmelo, antiImpulso, amortizarHipoteca, interesCompuesto, libertadFinanciera, basePrevision } from '../js/calcpuro.js';
import { preverGastos, HERRAMIENTAS, ejecutar } from '../js/ia.js';
test('calculadoras como funciones: mismas cuentas que la sección Calculadoras', () => {
  const L = libro({ diario: base() });
  const p = puedoPermitirmelo(L, { importe: 300, categoria: 'super' }, '2026-01-31'); const real = L.realMes('2026-01');
  assert.equal(p.categoria, 'Súper y casa'); assert.equal(p.ahorro_del_mes.antes, round2(real.ing - real.gas)); assert.equal(p.ahorro_del_mes.despues, round2(real.ing - real.gas - 300));
  assert.ok(puedoPermitirmelo(L, {}).error);
  const h = amortizarHipoteca({ capital: 100000, interes: 3, anios: 25, extra: 10000 }); assert.equal(h.cuota_mensual, 474.21); assert.ok(h.si_amortiza.bajando_plazo.ahorro_intereses > h.si_amortiza.bajando_cuota.ahorro_intereses);
  const a = antiImpulso(L, { precio: 200, dias_esperando: 0 }); const b = antiImpulso(L, { precio: 200, dias_esperando: 20, necesidad: 5, buscabas: true });
  assert.equal(a.espera_recomendada_dias, 14); assert.ok(b.puntuacion_sobre_100 > a.puntuacion_sobre_100); assert.ok(b.indice_impulso_sobre_5 < a.indice_impulso_sobre_5);
  assert.equal(interesCompuesto({ inicial: 1000, anios: 1, rentabilidad: 10 }).valor_final, 1100);
  assert.equal(libertadFinanciera(L, { gasto_anual: 20000, invertido: 600000 }).anios_que_faltan, 0);
  // el asistente las tiene como herramientas
  for (const n of ['puedo_permitirmelo', 'filtro_anti_impulso', 'amortizar_hipoteca', 'interes_compuesto', 'libertad_financiera', 'base_prevision_gastos']) assert.ok(HERRAMIENTAS.some((t) => t.name === n), n);
  assert.equal(ejecutar(L, 'amortizar_hipoteca', { capital: 100000, interes: 3, anios: 25 }).cuota_mensual, 474.21);
});

test('previsión de gastos: base por categoría y ajuste de la IA', async () => {
  const L = libro({ diario: [...base(), mov('2026-02-03', 'Súper', '600', '5721', 120)] });
  const b = basePrevision(L, { horizonte: '3m', base: '3m', hoy: '2026-02-10' });
  assert.deepEqual(b.meses_de_referencia, ['2026-01']); assert.equal(b.hasta, '2026-04-30'); assert.equal(b.meses_completos_despues, 2);
  const sup = b.categorias.find((c) => c.codigo === '600'); const mama = b.categorias.find((c) => c.codigo === '620');
  assert.equal(sup.media_mensual, 300); assert.ok(sup.gastado_este_mes >= 120); assert.equal(sup.previsto_por_media, round2(300 * 18 / 28 + 600), 'variable: media por los días que quedan + meses completos');
  assert.equal(mama.previsto_por_media, round2(Math.max(0, 250 - mama.gastado_este_mes) + 500), 'fijo: lo que falta hasta su media + meses completos');
  assert.equal(b.total_previsto_por_media, round2(b.categorias.reduce((t, c) => t + c.previsto_por_media, 0)));
  assert.ok(!b.categorias.some((c) => c.bloque === 'imprevistos')); assert.equal(basePrevision(L, { horizonte: 'mes', base: '3m', hoy: '2026-02-10' }).meses_completos_despues, 0);
  assert.equal(basePrevision(L, { horizonte: 'anio', base: 'anio', hoy: '2026-02-10' }).hasta, '2026-12-31');
  const r = await preverGastos(L, b, { clave: 'sk-ant-k', modelo: 'm', fetchFn: fichaFalsa({ comentario: 'Todo normal.', categorias: [{ codigo: '600', previsto: 700, motivo: 'vas algo por debajo' }, { codigo: '999', previsto: 5 }, { codigo: '620', previsto: -3 }] }) });
  assert.equal(r.categorias.find((c) => c.codigo === '600').previsto_ia, 700); assert.equal(r.categorias.find((c) => c.codigo === '620').previsto_ia, null, 'una cifra imposible no se usa');
  assert.equal(r.total_ia, round2(700 + r.categorias.filter((c) => c.codigo !== '600').reduce((t, c) => t + c.previsto_por_media, 0))); assert.equal(r.comentario, 'Todo normal.');
});

test('previsión: un fijo ya apuntado este mes con fecha posterior a hoy cuenta como pagado', () => {
  const L = libro({ diario: [...base(), mov('2026-02-15', 'Mamá', '620', '5701', 250)] });
  const m = basePrevision(L, { horizonte: 'mes', base: '3m', hoy: '2026-02-10' }).categorias.find((c) => c.codigo === '620');
  assert.equal(m.gastado_este_mes, 250); assert.equal(m.previsto_por_media, 0);
});

test('previsión: base «los mismos meses de otros años», con los años que se pidan', () => {
  // regalos (603) solo en diciembre: 400 en 2023, 300 en 2024, 200 en 2025; el súper, 100 todos los meses de otoño de 2026
  const d = [mov('2023-12-10', 'Regalos', '603', '5721', 400), mov('2024-12-10', 'Regalos', '603', '5721', 300), mov('2025-12-10', 'Regalos', '603', '5721', 200),
    mov('2025-01-10', 'Rebajas', '603', '5721', 90),
    mov('2026-09-05', 'Súper', '600', '5721', 100), mov('2026-10-05', 'Súper', '600', '5721', 100), mov('2026-11-05', 'Súper', '600', '5721', 100)];
  const L = libro({ diario: d }); const hoy = '2026-12-01'; const queda = 30 / 31;
  const tres = basePrevision(L, { horizonte: 'mes', base: 'mismo', anios: 3, hoy }); const r3 = tres.categorias.find((c) => c.codigo === '603');
  assert.deepEqual(tres.meses_de_referencia, ['2023-12', '2024-12', '2025-12']); assert.equal(r3.media_mensual, 300); assert.equal(r3.previsto_por_media, round2(300 * queda));
  const uno = basePrevision(L, { horizonte: 'mes', base: 'mismo', anios: 1, hoy }).categorias.find((c) => c.codigo === '603');
  assert.equal(uno.media_mensual, 200, 'con un año, solo el diciembre pasado');
  assert.ok(!basePrevision(L, { horizonte: 'mes', base: '3m', hoy }).categorias.some((c) => c.codigo === '603'), 'por la media de los 3 últimos meses, los regalos no salen');
  // dos meses más: enero se mira con los eneros de 2024 a 2026 (solo hubo gasto en 2025: 90 / 3 = 30); febrero igual, sin gasto
  const largo = basePrevision(L, { horizonte: '3m', base: 'mismo', anios: 3, hoy }); const l3 = largo.categorias.find((c) => c.codigo === '603');
  assert.equal(l3.previsto_por_media, round2(300 * queda + 30 + 0)); assert.deepEqual(largo.referencia_por_mes['2027-01'], ['2024-01', '2025-01', '2026-01']); assert.ok(!largo.aviso);
  // acumulativo: la base de siempre (sep, oct y nov de 2026, sin regalos) más diciembre de los años que se marquen, todo a una media
  const suma = basePrevision(L, { horizonte: 'mes', base: '3m', incluir_anios: [2024, 2025], hoy }); const s3 = suma.categorias.find((c) => c.codigo === '603');
  assert.deepEqual(suma.meses_de_referencia, ['2024-12', '2025-12', '2026-09', '2026-10', '2026-11']); assert.equal(s3.media_mensual, 100, '(300 + 200 + 0 + 0 + 0) / 5');
  assert.equal(suma.categorias.find((c) => c.codigo === '600').media_mensual, 60, 'el súper: 300 entre 5 meses'); assert.deepEqual(suma.anios_disponibles, [2025, 2024, 2023]);
  const unoSolo = basePrevision(L, { horizonte: 'mes', base: 'mismo', incluir_anios: [2023], hoy }).categorias.find((c) => c.codigo === '603'); assert.equal(unoSolo.media_mensual, 400, 'solo el año elegido');
  // un libro que empieza hace poco no tiene años anteriores: avisa y usa la media de los 3 últimos meses
  const corto = basePrevision(libro({ diario: d.slice(4) }), { horizonte: 'mes', base: 'mismo', anios: 3, hoy });
  assert.match(corto.aviso, /ningún año anterior/); assert.equal(corto.categorias.find((c) => c.codigo === '600').previsto_por_media, round2(100 * queda));
});

test('simulador de mes: cada ítem a €/mes y a tu parte, y el resultado cuadra', () => {
  const it = (bloque, cantidad, reparto = 'persona', personas = 1, periodicidad = 'mensual') => ({ bloque, cantidad, reparto, personas, periodicidad });
  assert.equal(simuMensual(it('casa', 600, 'total', 2)), 300); assert.equal(round2(simuMensual(it('casa', 360, 'total', 2, 'anual'))), 15);
  assert.equal(simuMensual(it('propias', 90, 'persona', 1, 'trimestral')), 30); assert.equal(simuMensual(it('casa', 100, 'total', 0)), 100, 'sin personas, no divide');
  const s = simularMes([it('ingresos', 2000), it('casa', 600, 'total', 2), it('casa', 360, 'total', 2, 'anual'), it('propias', 185), it('ahorro', 400), it('variables', 300), it('otra', 999)]);
  assert.deepEqual(s.totales, { ingresos: 2000, casa: 315, propias: 185, ahorro: 400, variables: 300 });
  assert.equal(s.fijos, 500); assert.equal(s.netos, 1500); assert.equal(s.trasAhorro, 1100); assert.equal(s.resultado, 800);
  assert.equal(s.regla.necesidades, 0.25); assert.equal(s.regla.personal, 0.15); assert.equal(s.regla.ahorro, 0.6);
  assert.equal(round2(s.regla.necesidades + s.regla.personal + s.regla.ahorro), 1, 'los tres trozos suman el 100 %');
  assert.equal(s.ahorroAnual, 14400); assert.equal(s.en10, 144000);
  const corto = simularMes([it('ingresos', 1000), it('propias', 900), it('variables', 300)]); assert.equal(corto.resultado, -200); assert.equal(corto.regla.ahorro, -0.2);
  assert.equal(simularMes([]).pct.fijos, null, 'sin ingresos no hay porcentajes');
  // categorías a medida: lo que cuenta es el tipo de cada una, se llamen como se llamen
  const mias = [{ id: 'sueldo', tipo: 'ingreso' }, { id: 'piso', tipo: 'necesidad' }, { id: 'hucha', tipo: 'ahorro' }, { id: 'ocio', tipo: 'personal' }, { id: 'proyectos', tipo: 'personal' }];
  const m = simularMes([it('sueldo', 2000), it('piso', 800), it('hucha', 300), it('ocio', 200), it('proyectos', 100), it('casa', 500)], mias);
  assert.deepEqual(m.totales, { sueldo: 2000, piso: 800, hucha: 300, ocio: 200, proyectos: 100 }, 'lo de una categoría que ya no existe no cuenta');
  assert.deepEqual(m.porTipo, { ingreso: 2000, necesidad: 800, ahorro: 300, personal: 300 }); assert.equal(m.resultado, 600); assert.equal(m.regla.personal, 0.15); assert.equal(m.pct.proyectos, 0.05);
});
