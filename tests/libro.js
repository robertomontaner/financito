// Libro de mentira para las pruebas: datos inventados, fechas fijas.
import { Libro, CUENTAS_INICIALES } from '../js/model.js';

let n = 0;
export const mov = (fecha, concepto, debe, haber, importe, extra = {}) => ({ id: `t${++n}`, asiento: `t${n}`, fecha, concepto, debe, haber, importe, clase: 'corriente', origen: 'manual', notas: '', creado: fecha, borrado: '', confirmado: '', conciliado: '', ...extra });

export function libro({ diario = [], recurrentes = [], config = {}, cuentas = [] } = {}) {
  const Cuentas = [...CUENTAS_INICIALES.map((c) => ({ ...c, notas: '' })), ...cuentas];
  const Config = Object.entries({ inicio: '2026-01-01', cuenta_principal: '5721', ...config }).map(([clave, valor]) => ({ clave, valor }));
  return new Libro({ Cuentas, Diario: diario, Recurrentes: recurrentes, Config, Activos: [], Prestamos: [], Presupuesto: [], Saldos: [], Reparto: [], RepartoMes: [], Inversiones: [], Recordatorios: [] });
}

// Un año pequeño y redondo: apertura, dos meses de vida normal, una inversión, una revalorización y un descuadre.
export const base = () => [
  mov('2026-01-01', 'Saldo inicial banco', '5721', '100', 1000, { clase: 'apertura', origen: 'apertura' }),
  mov('2026-01-01', 'Saldo inicial inversión', '540', '100', 5000, { clase: 'apertura', origen: 'apertura' }),
  mov('2026-01-05', 'Nómina', '5721', '700', 2000, { clase: 'ingreso' }),
  mov('2026-01-10', 'Súper', '600', '5721', 300),
  mov('2026-01-12', 'Mamá', '620', '5721', 250),
  mov('2026-01-20', 'Avería', '600', '5721', 150, { clase: 'imprevisto' }),
  mov('2026-01-25', 'Aportación', '540', '5721', 500, { clase: 'traspaso' }),
  mov('2026-01-31', 'Revalorización', '540', '763', 400, { clase: 'ajuste', origen: 'cuadre' }),
  mov('2026-01-31', 'Corrección de saldo', '659', '5721', 20, { clase: 'ajuste', origen: 'cuadre' }),
  mov('2026-02-05', 'Nómina', '5721', '700', 2000, { clase: 'ingreso' }),
  mov('2026-02-10', 'Súper', '600', '5721', 320),
  mov('2026-02-28', 'Revalorización', '663', '540', 900, { clase: 'ajuste', origen: 'cuadre' }),
];
