import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV } from '../js/importar.js';
import { operacionesDeTabla, posiciones, cruzar, filaInversion } from '../js/invext.js';

// extractos inventados con el mismo formato que dan los brókeres
const TR = `"datetime","date","account_type","category","type","asset_class","name","symbol","shares","price","amount","fee","tax","currency"
"2026-01-10T08:00:00Z","2026-01-10","DEFAULT","TRADING","BUY","STOCK","Acme","XX0000000001","10","100","-1000.00","-1.00","","EUR"
"2026-01-30T08:00:00Z","2026-01-30","DEFAULT","TRADING","BUY","STOCK","Acme","XX0000000001","10","120","-1200.00","-1.00","","EUR"
"2026-02-01T08:00:00Z","2026-02-01","DEFAULT","CASH","INTEREST_PAYMENT","","","","","","1.00","","-0.19","EUR"
"2026-03-01T08:00:00Z","2026-03-01","DEFAULT","TRADING","DIVIDEND","STOCK","Acme","XX0000000001","20","","10.00","","-1.90","EUR"
"2026-04-01T08:00:00Z","2026-04-01","DEFAULT","TRADING","SELL","STOCK","Acme","XX0000000001","-5","130","650.00","-1.00","","EUR"
"2026-05-01T08:00:00Z","2026-05-01","DEFAULT","TRADING","SELL","FUND","Oro","XX0000000002","-3","50","150.00","-1.00","","EUR"
"2026-05-02T08:00:00Z","2026-05-02","DEFAULT","CASH","TRANSFER_INSTANT_INBOUND","","","","","","500","","","EUR"`;
const MI = `Fecha de operación;Fecha de valor;Concepto;Importe;Divisa
29/04/2026;28/04/2026;PERIODO 28/03/2026 28/04/2026;0,03;EUR
20/04/2026;20/04/2026;Transferencia desde MyInvestor;-985,12;EUR
16/04/2026;17/04/2026;EMPRESA SA @ 11;2900,00;EUR
17/03/2026;17/03/2026;EMPRESA SA @ 11;14,50;EUR`;
const leer = (txt) => { const { broker, ops } = operacionesDeTabla(parseCSV(txt)); return { broker, ops, pos: posiciones(ops, broker) }; };

test('Trade Republic: junta compras y ventas por valor, con coste medio y comisiones', () => {
  const { broker, ops, pos } = leer(TR);
  assert.equal(broker, 'tr'); assert.equal(ops.length, 5, 'intereses y transferencias no cuentan');
  const ab = pos.find((p) => p.nombre === 'Acme' && !p.cerrada); const ce = pos.find((p) => p.nombre === 'Acme' && p.cerrada);
  // invertido 1001 + 1201 = 2202 por 20 títulos; se venden 5 → sale la cuarta parte
  assert.equal(ce.importe_inicial, 550.5); assert.equal(ce.importe_final, 649); assert.equal(ce.fecha_fin, '2026-04-01');
  assert.equal(ab.importe_inicial, 1651.5); assert.equal(ab.titulos, 15);
  assert.equal(ab.valor_actual, 1950, 'valor = títulos × precio de la última operación'); assert.equal(ab.fecha_valor, '2026-04-01');
  assert.equal(ab.fecha_inicio, '2026-01-21', 'fecha de entrada = media ponderada de las compras'); // 1001 el día 10 y 1201 el 30 → día 20,9
  assert.equal(ab.dividendos, 8.1); assert.match(ab.notas, /dividendos netos cobrados: 8,10 €/);
  assert.equal(ab.tipo, 'accion');
});

test('Trade Republic: una venta sin su compra en el extracto queda sin coste, para que lo ponga el usuario', () => {
  const oro = leer(TR).pos.find((p) => p.nombre === 'Oro');
  assert.equal(oro.cerrada, true); assert.equal(oro.importe_inicial, ''); assert.equal(oro.faltan, 3); assert.equal(oro.importe_final, 149); assert.equal(oro.tipo, 'etf');
});

test('MyInvestor: «NOMBRE @ títulos»; lo pequeño que entra es dividendo y lo grande, venta', () => {
  const { broker, ops, pos } = leer(MI);
  assert.equal(broker, 'myinvestor'); assert.deepEqual(ops.map((o) => o.tipo).sort(), ['dividendo', 'venta']); assert.ok(ops.every((o) => o.dudoso));
  assert.equal(pos.length, 1); assert.equal(pos[0].importe_final, 2900); assert.equal(pos[0].faltan, 11); assert.equal(pos[0].dividendos, 14.5);
});

test('Volver a subir el extracto no duplica y respeta lo que cambiaste a mano', () => {
  const { pos } = leer(TR); const ab = pos.find((p) => p.nombre === 'Acme' && !p.cerrada);
  const guardada = { ...filaInversion({ ...ab, previa: null }, { id: 'i1', cuenta: '540' }), nombre: 'Mi Acme', valor_actual: 2100, fecha_valor: '2026-06-01' };
  assert.equal(guardada.origen, ab.origen); assert.equal(guardada.cuenta, '540');
  const otra = cruzar([guardada, { id: 'x', origen: ab.origen, borrado: 1 }], pos);
  const p2 = otra.find((p) => p.origen === ab.origen); assert.equal(p2.previa.id, 'i1');
  assert.ok(otra.filter((p) => p.origen !== ab.origen).every((p) => !p.previa));
  const fila = filaInversion(p2);
  assert.equal(fila.id, 'i1'); assert.equal(fila.nombre, 'Mi Acme'); assert.equal(fila.valor_actual, 2100, 'no pisa un valor más reciente'); assert.equal(fila.importe_inicial, 1651.5);
});

test('Un archivo que no es de un bróker no da operaciones', () => {
  assert.equal(operacionesDeTabla(parseCSV('Fecha;Concepto;Importe\n01/01/2026;Súper;-20')).ops.length, 0);
});
