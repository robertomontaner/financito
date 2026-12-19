// Modelo contable: esquema de la hoja, plan de cuentas y cálculos (mayor, PyG, balance, automatizaciones).

export const TABLES = {
  Cuentas: ['codigo', 'nombre', 'tipo', 'grupo', 'orden', 'activa', 'notas'],
  Diario: ['id', 'asiento', 'fecha', 'concepto', 'debe', 'haber', 'importe', 'clase', 'origen', 'notas', 'creado', 'borrado', 'confirmado', 'conciliado'],
  Recurrentes: ['id', 'nombre', 'dia', 'debe', 'haber', 'importe', 'clase', 'desde', 'hasta', 'activo', 'modo'],
  Activos: ['id', 'nombre', 'cuenta', 'fecha_alta', 'valor', 'vida_meses', 'residual', 'activo'],
  Prestamos: ['id', 'nombre', 'capital', 'interes_anual', 'plazo_meses', 'primera_cuota', 'cuenta_banco', 'cuenta_pasivo', 'cuenta_interes', 'activo', 'participacion'],
  Presupuesto: ['id', 'mes', 'cuenta', 'importe', 'borrado'],
  Saldos: ['id', 'fecha', 'cuenta', 'saldo', 'notas'],
  Reparto: ['id', 'orden', 'hacia', 'importe', 'activo', 'borrado'],
  RepartoMes: ['id', 'mes', 'linea', 'hacia', 'importe', 'borrado'],
  Inversiones: ['id', 'nombre', 'tipo', 'cuenta', 'fecha_inicio', 'importe_inicial', 'valor_actual', 'fecha_valor', 'fecha_fin', 'importe_final', 'notas', 'borrado', 'origen'],
  Recordatorios: ['id', 'texto', 'fecha', 'repetir', 'notas', 'hecho', 'borrado'],
  Config: ['clave', 'valor'],
  // Simulador de mes (calculadora): una fila por ítem. `bloque` = ingresos | casa | propias | ahorro | variables, o `_esc` para la fila que da nombre a un escenario
  // (`concepto` = nombre); `escenario` = id de esa fila. `reparto` = persona | total (a repartir entre `personas`). `periodicidad` = mensual | trimestral | semestral | anual.
  Simulador: ['id', 'escenario', 'bloque', 'concepto', 'cantidad', 'reparto', 'personas', 'periodicidad', 'orden', 'borrado'],
};

// tipo: activo | pasivo | patrimonio | ingreso | gasto
// grupo: agrupación para pantallas e informes
export const CUENTAS_INICIALES = [
  ['100', 'Patrimonio inicial', 'patrimonio', 'Patrimonio neto'],
  ['119', 'Histórico sin cuenta', 'patrimonio', 'Patrimonio neto'],
  ['170', 'Hipoteca', 'pasivo', 'Deudas'],
  ['211', 'Piso', 'activo', 'Inmovilizado'],
  ['216', 'Mobiliario y hogar', 'activo', 'Inmovilizado'],
  ['217', 'Equipos informáticos', 'activo', 'Inmovilizado'],
  ['218', 'Vehículos', 'activo', 'Inmovilizado'],
  ['281', 'Amortización acumulada', 'activo', 'Inmovilizado'],
  ['540', 'Trade Republic', 'activo', 'Inversiones'],
  ['5701', 'Efectivo', 'activo', 'Tesorería'],
  ['5721', 'Mediolanum', 'activo', 'Tesorería'],
  ['5722', 'Revolut Ana', 'activo', 'Tesorería'],
  ['5723', 'Revolut Coche', 'activo', 'Tesorería'],
  ['5724', 'Revolut Caprichos', 'activo', 'Tesorería'],
  ['5725', 'Openbank', 'activo', 'Tesorería'],
  ['5726', 'Revolut Extraordinarios', 'activo', 'Tesorería'],
  ['600', 'Súper y casa', 'gasto', 'Gastos variables'],
  ['601', 'Coche y transporte', 'gasto', 'Gastos variables'],
  ['602', 'Salud y cuidado', 'gasto', 'Gastos variables'],
  ['603', 'Ocio y social', 'gasto', 'Gastos variables'],
  ['604', 'Compras y proyectos', 'gasto', 'Gastos variables'],
  ['605', 'Viajes', 'gasto', 'Gastos variables'],
  ['620', 'Mamá', 'gasto', 'Gastos fijos'],
  ['625', 'Seguros', 'gasto', 'Gastos fijos'],
  ['629', 'Suscripciones', 'gasto', 'Gastos fijos'],
  ['6291', 'Gimnasio', 'gasto', 'Gastos fijos'],
  ['659', 'Descuadres', 'gasto', 'Otros gastos'],
  ['662', 'Intereses hipoteca', 'gasto', 'Gastos financieros'],
  ['663', 'Pérdidas en inversiones', 'gasto', 'Gastos financieros'],
  ['681', 'Amortización', 'gasto', 'Amortizaciones'],
  ['700', 'Nómina', 'ingreso', 'Ingresos'],
  ['705', 'Trabajo por cuenta propia', 'ingreso', 'Ingresos'],
  ['706', 'Comisiones', 'ingreso', 'Ingresos'],
  ['707', 'Cheques Amazon', 'ingreso', 'Ingresos'],
  ['759', 'Descuadres a favor', 'ingreso', 'Otros ingresos'],
  ['763', 'Ganancias en inversiones', 'ingreso', 'Ingresos financieros'],
  ['769', 'Otros ingresos financieros', 'ingreso', 'Ingresos financieros'],
  ['778', 'Ingresos excepcionales', 'ingreso', 'Otros ingresos'],
].map(([codigo, nombre, tipo, grupo], i) => ({ codigo, nombre, tipo, grupo, orden: i + 1, activa: 1 }));

// Plan de partida para una hoja nueva: bancos y categorías genéricos que cada persona adapta en Ajustes.
// Mantiene los códigos que la app usa por defecto (5721 principal, 5726 fondo, 540 inversión) y las cuentas de sistema.
export const CUENTAS_BASICAS = [
  ['100', 'Patrimonio inicial', 'patrimonio', 'Patrimonio neto'], ['119', 'Histórico sin cuenta', 'patrimonio', 'Patrimonio neto'],
  ['170', 'Hipoteca o préstamo', 'pasivo', 'Deudas'],
  ['211', 'Vivienda', 'activo', 'Inmovilizado'], ['216', 'Mobiliario y hogar', 'activo', 'Inmovilizado'], ['217', 'Equipos informáticos', 'activo', 'Inmovilizado'], ['218', 'Vehículos', 'activo', 'Inmovilizado'], ['281', 'Amortización acumulada', 'activo', 'Inmovilizado'],
  ['540', 'Inversiones', 'activo', 'Inversiones'],
  ['5701', 'Efectivo', 'activo', 'Tesorería'], ['5721', 'Cuenta principal', 'activo', 'Tesorería'], ['5722', 'Cuenta de ahorro', 'activo', 'Tesorería'], ['5726', 'Fondo de imprevistos', 'activo', 'Tesorería'],
  ['600', 'Súper y casa', 'gasto', 'Gastos variables'], ['601', 'Transporte', 'gasto', 'Gastos variables'], ['602', 'Salud y cuidado', 'gasto', 'Gastos variables'], ['603', 'Ocio y restaurantes', 'gasto', 'Gastos variables'], ['604', 'Compras', 'gasto', 'Gastos variables'], ['605', 'Viajes', 'gasto', 'Gastos variables'],
  ['621', 'Vivienda (alquiler, comunidad)', 'gasto', 'Gastos fijos'], ['622', 'Suministros (luz, agua, internet)', 'gasto', 'Gastos fijos'], ['625', 'Seguros', 'gasto', 'Gastos fijos'], ['629', 'Suscripciones', 'gasto', 'Gastos fijos'],
  ['659', 'Descuadres', 'gasto', 'Otros gastos'], ['662', 'Intereses hipoteca', 'gasto', 'Gastos financieros'], ['663', 'Pérdidas en inversiones', 'gasto', 'Gastos financieros'], ['681', 'Amortización', 'gasto', 'Amortizaciones'],
  ['700', 'Nómina', 'ingreso', 'Ingresos'], ['705', 'Trabajo por cuenta propia', 'ingreso', 'Ingresos'],
  ['759', 'Descuadres a favor', 'ingreso', 'Otros ingresos'], ['763', 'Ganancias en inversiones', 'ingreso', 'Ingresos financieros'], ['769', 'Otros ingresos financieros', 'ingreso', 'Ingresos financieros'], ['778', 'Ingresos excepcionales', 'ingreso', 'Otros ingresos'],
].map(([codigo, nombre, tipo, grupo], i) => ({ codigo, nombre, tipo, grupo, orden: i + 1, activa: 1 }));

export const RECURRENTES_INICIALES = [
  { nombre: 'Mamá', dia: 1, debe: '620', haber: '5721', importe: 250, clase: 'corriente', desde: '2027-01', hasta: '', activo: 0 },
  { nombre: 'Gimnasio', dia: 1, debe: '6291', haber: '5721', importe: 38.33, clase: 'corriente', desde: '2027-01', hasta: '', activo: 0 },
  { nombre: 'Suscripciones (Netflix, iCloud, GPT, internet)', dia: 1, debe: '629', haber: '5721', importe: 54, clase: 'corriente', desde: '2027-01', hasta: '', activo: 0 },
  { nombre: 'Fondo extraordinarios', dia: 1, debe: '5726', haber: '5721', importe: 100, clase: 'traspaso', desde: '2027-01', hasta: '', activo: 0 },
];

export const CLASES = {
  corriente: 'Corriente',
  imprevisto: 'Imprevisto',
  patrimonial: 'Patrimonial',
  ingreso: 'Ingreso',
  traspaso: 'Traspaso',
  amortizacion: 'Amortización',
  apertura: 'Apertura',
  ajuste: 'Ajuste',
  historico: 'Histórico',
};

// ---------- utilidades ----------
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replace(/-/g, '').slice(0, 12);
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const num = (v) => {
  if (v === '' || v === null || v === undefined) return 0;
  if (typeof v === 'number') return v;
  const s = String(v).trim().replace(/\s|€/g, '');
  const normal = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normal);
  return Number.isFinite(n) ? n : 0;
};
export const truthy = (v) => v === true || v === 1 || v === '1' || v === 'TRUE' || v === 'true' || v === 'sí';
export const pad = (n) => String(n).padStart(2, '0');
export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const ym = (iso) => String(iso).slice(0, 7);
export const lastDay = (y, m) => new Date(y, m, 0).getDate(); // m: 1-12
export const addMonths = (ymStr, k) => {
  const [y, m] = ymStr.split('-').map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
};
export const monthsBetween = (a, b) => { // inclusive list of YYYY-MM
  const out = []; let cur = a; let guard = 0;
  while (cur <= b && guard++ < 1200) { out.push(cur); cur = addMonths(cur, 1); }
  return out;
};
const dateInMonth = (ymStr, day) => {
  const [y, m] = ymStr.split('-').map(Number);
  return `${ymStr}-${pad(Math.min(Math.max(1, Number(day) || 1), lastDay(y, m)))}`;
};
export const normDate = (v) => {
  if (!v) return '';
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  if (typeof v === 'number') { // número de serie de Sheets
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return d.toISOString().slice(0, 10);
  }
  return s;
};

// ---------- libro ----------
export class Libro {
  constructor(db) { this.set(db); }

  set(db) {
    this.db = db;
    this.cuentas = (db.Cuentas || []).filter((c) => c.codigo !== '' && c.codigo !== undefined)
      .map((c) => ({ ...c, codigo: String(c.codigo) }))
      .sort((a, b) => num(a.orden) - num(b.orden) || a.codigo.localeCompare(b.codigo));
    this.byCode = Object.fromEntries(this.cuentas.map((c) => [c.codigo, c]));
    this.rows = (db.Diario || []).map((r) => ({
      ...r, debe: String(r.debe), haber: String(r.haber), importe: num(r.importe), fecha: normDate(r.fecha),
    }));
    this.activeRows = this.rows.filter((r) => !truthy(r.borrado) && r.fecha);
    // si una clave está repetida en la hoja, manda la primera (la que actualiza setConfig)
    this.config = {}; for (const c of db.Config || []) if (c.clave && !(c.clave in this.config)) this.config[c.clave] = c.valor;
    // Fecha desde la que se llevan saldos (asiento de apertura). Lo anterior solo cuenta para estadísticas (PyG, gráficos).
    this.inicio = normDate(this.config.inicio || '');
    this.balRows = this.inicio ? this.activeRows.filter((r) => r.fecha >= this.inicio) : this.activeRows;
    this._index();
  }

  _index() {
    // mov[codigo][YYYY-MM] = { d, h }  (todos)   movB: solo desde el inicio de saldos
    const build = (rows) => {
      const mov = {};
      for (const r of rows) {
        const m = ym(r.fecha);
        for (const [code, k] of [[r.debe, 'd'], [r.haber, 'h']]) { mov[code] ??= {}; mov[code][m] ??= { d: 0, h: 0 }; mov[code][m][k] += r.importe; }
      }
      return mov;
    };
    const mov = build(this.activeRows);
    this.movB = this.inicio ? build(this.balRows) : mov;
    this.mov = mov;
    const months = this.activeRows.map((r) => ym(r.fecha)).sort();
    this.firstMonth = months[0] || ym(todayISO());
  }

  tipo(code) { return this.byCode[code]?.tipo || guessTipo(code); }
  nombre(code) { return this.byCode[code]?.nombre || code; }
  label(code) { return `${code} · ${this.nombre(code)}`; }
  debitNormal(code) { const t = this.tipo(code); return t === 'activo' || t === 'gasto'; }

  // movimiento neto (en signo natural de la cuenta) en un mes
  monthNet(code, month) {
    const m = this.mov[code]?.[month]; if (!m) return 0;
    return round2(this.debitNormal(code) ? m.d - m.h : m.h - m.d);
  }
  // saldo acumulado a fin de mes (inclusive)
  balanceAt(code, month) {
    const all = this.movB[code]; if (!all) return 0;
    let s = 0;
    for (const [mm, v] of Object.entries(all)) if (mm <= month) s += this.debitNormal(code) ? v.d - v.h : v.h - v.d;
    return round2(s);
  }
  balanceToDate(code, date = todayISO()) {
    let s = 0;
    for (const r of this.balRows) {
      if (r.fecha > date) continue;
      if (r.debe === code) s += this.debitNormal(code) ? r.importe : -r.importe;
      if (r.haber === code) s += this.debitNormal(code) ? -r.importe : r.importe;
    }
    return round2(s);
  }

  // clase "humana" de una cuenta: dinero (bancos, efectivo, inversiones), bien, deuda, gasto, ingreso, contable
  kind(code) { return kindOf(this.byCode[code] || { codigo: code, tipo: this.tipo(code) }); }

  // PyG por columnas arbitrarias: cols = [{ label, from: 'AAAA-MM', to: 'AAAA-MM' }]
  pygCols(cols) {
    const val = {}; const imp = cols.map(() => 0); const ajInv = cols.map(() => 0); const ajDesc = cols.map(() => 0);
    for (const r of this.activeRows) {
      const m = ym(r.fecha);
      const idx = cols.map((c, i) => (m >= c.from && m <= c.to ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) continue;
      for (const [code, side] of [[r.debe, 'd'], [r.haber, 'h']]) {
        const t = this.tipo(code);
        if (t !== 'gasto' && t !== 'ingreso') continue;
        if (esAj(code)) { for (const i of idx) (AJ_REV.has(code) ? ajInv : ajDesc)[i] += (side === 'h' ? 1 : -1) * r.importe; continue; }
        const sign = t === 'gasto' ? (side === 'd' ? 1 : -1) : (side === 'h' ? 1 : -1);
        const key = t === 'gasto' && r.clase === 'imprevisto' ? `imp:${code}` : code;
        val[key] ??= cols.map(() => 0);
        for (const i of idx) { val[key][i] += sign * r.importe; if (t === 'gasto' && r.clase === 'imprevisto') imp[i] += sign * r.importe; }
      }
    }
    const codeOf = (k) => k.replace(/^imp:/, '');
    const build = (tipo) => Object.keys(val).filter((k) => this.tipo(codeOf(k)) === tipo)
      .map((k) => ({ key: k, code: codeOf(k), nombre: this.nombre(codeOf(k)), grupo: displayGroup(this.byCode[codeOf(k)]) || '', bloque: this.bloque(codeOf(k), k.startsWith('imp:')), values: val[k].map(round2) }))
      .filter((r) => r.values.some((v) => Math.abs(v) > 0.004))
      .sort((a, b) => a.code.localeCompare(b.code));
    const ingresos = build('ingreso'); const gastos = build('gasto');
    const sum = (list) => cols.map((_, i) => round2(list.reduce((s, r) => s + r.values[i], 0)));
    const ti = sum(ingresos); const tg = sum(gastos);
    const resultado = ti.map((v, i) => round2(v - tg[i]));
    return { cols, ingresos, gastos, totalIngresos: ti, totalGastos: tg, resultado, imprevistos: imp.map(round2),
      ajustes: { inv: ajInv.map(round2), desc: ajDesc.map(round2) }, resultadoTotal: resultado.map((v, i) => round2(v + ajInv[i] + ajDesc[i])) };
  }

  // bloque de la PyG: ingresos | fijos | variables | imprevistos | financieros
  bloque(code, imprevisto = false) {
    const t = this.tipo(code);
    if (t === 'ingreso') return 'ingresos';
    if (imprevisto) return 'imprevistos';
    if (['659', '662', '663', '681'].includes(code) || ['Gastos financieros', 'Amortizaciones', 'Otros gastos'].includes(this.byCode[code]?.grupo)) return 'financieros';
    if (this.byCode[code]?.grupo === 'Gastos fijos') return 'fijos';
    return 'variables';
  }

  // ---------- plan del mes (reparto) ----------
  get principal() { return String(this.config.cuenta_principal || (this.byCode['5721'] ? '5721' : '')); }
  get fondo() { return String(this.config.cuenta_fondo || (this.byCode['5726'] ? '5726' : '')); }
  // importe distinto de una automatización solo en un mes (null = sin excepción)
  recOverride(id, m) {
    const o = (this.db.RepartoMes || []).filter((x) => x.mes === m && x.linea === `rec:${id}` && !truthy(x.borrado)).pop();
    return o ? num(o.importe) : null;
  }
    repRow(m, linea) { return this.activeRows.find((r) => r.origen === `rep:${m}:${linea}`); }
  // Plan de un mes: cada mes tiene sus propias líneas (pestaña RepartoMes). Una línea va a una cuenta tuya (reparto) o es una fuente de ingreso (cuenta 7xx).
  planMes(m) {
    const all = (this.db.RepartoMes || []).filter((x) => x.mes === m);
    const rows = all.filter((x) => !truthy(x.borrado) && x.linea !== 'ingresos' && x.hacia !== '' && !String(x.linea).startsWith('rec:'));
    const hasPlan = all.some((x) => !truthy(x.borrado) && !String(x.linea).startsWith('rec:'));
    const lines = []; const ingresos = [];
    for (const x of rows) {
      const code = String(x.hacia); const c = this.byCode[code]; const plan = num(x.importe);
      if (this.tipo(code) === 'ingreso') { ingresos.push({ ...x, linea: String(x.linea || x.id), code, nombre: this.nombre(code), plan, real: this.monthNet(code, m), row: x }); continue; }
      const linea = String(x.linea || x.id);
      const done = this.repRow(m, linea);
      const grupo = code === this.fondo ? 'fondo' : (c?.grupo === 'Inversiones' ? 'ahorro' : 'sobre');
      let gastado = 0;
      if (grupo === 'sobre') for (const r of this.activeRows) if (ym(r.fecha) === m && r.haber === code && ((this.tipo(r.debe) === 'gasto' && !['imprevisto', 'ajuste'].includes(r.clase)) || r.debe === CTA.pagar)) gastado += r.importe; // un gasto pendiente cuenta en el sobre el mes en que se paga (criterio de caja)
      lines.push({ ...x, linea, code, nombre: this.nombre(code), grupo, plan, real: done ? done.importe : 0, done, gastado: round2(gastado), row: x });
    }
    // ingresos automáticos (recurrentes) de este mes: cuentan como previstos (devengados) aunque aún no hayan llegado.
    // Si el plan ya tiene una línea de esa misma fuente, la línea es la estimación total de la fuente: los automáticos
    // salen aparte y la línea solo conserva lo que sobre (otros cobros de esa fuente), para no contar dos veces.
    const autoReal = {}; const autoPlan = {};
    for (const r of this.db.Recurrentes || []) {
      const code = String(r.haber);
      if (!r.nombre || String(r.nombre).endsWith('(borrada)') || this.tipo(code) !== 'ingreso' || !truthy(r.activo)) continue;
      if (String(r.desde).slice(0, 7) > m || (r.hasta && String(r.hasta).slice(0, 7) < m)) continue;
      const gen = this.activeRows.filter((x) => x.origen === `rec:${r.id}:${m}`);
      const real = round2(gen.reduce((s, x) => s + x.importe, 0)); const ov = this.recOverride(r.id, m);
      const plan = gen.length ? real : (ov === null ? num(r.importe) : ov);
      autoReal[code] = round2((autoReal[code] || 0) + real); autoPlan[code] = round2((autoPlan[code] || 0) + plan);
      ingresos.push({ id: r.id, auto: true, code, nombre: r.nombre, plan, real, override: ov, gen: gen[0], rec: r, activo: true, dia: r.dia });
    }
    for (const i of ingresos) {
      if (i.auto || !(i.code in autoPlan)) continue;
      i.planLinea = i.plan; i.plan = round2(Math.max(0, i.plan - autoPlan[i.code])); i.real = round2(Math.max(0, i.real - autoReal[i.code])); i.resto = true;
    }
    for (let k = ingresos.length - 1; k >= 0; k--) if (ingresos[k].resto && !ingresos[k].plan && !ingresos[k].real) ingresos.splice(k, 1);
    // fuentes de ingreso que han entrado sin estar en el plan (descontando lo que ya cuentan los automáticos)
    const enPlan = new Set(ingresos.filter((i) => !i.auto).map((i) => i.code));
    for (const c of this.allCodes()) {
      if (this.tipo(c) !== 'ingreso' || enPlan.has(c)) continue;
      const v = round2(this.monthNet(c, m) - (autoReal[c] || 0)); if (Math.abs(v) > 0.004) ingresos.push({ code: c, nombre: this.nombre(c), plan: 0, real: v, extra: true });
    }
    const legacyIng = all.find((x) => x.linea === 'ingresos' && !truthy(x.borrado));
    const ingresosPlan = ingresos.some((i) => !i.extra) ? round2(ingresos.reduce((s, i) => s + i.plan, 0)) : num(legacyIng?.importe ?? 0);
    const ingresosReal = this.ingresoMes(m);
    const fijos = (this.db.Recurrentes || []).filter((r) => r.nombre && !String(r.nombre).endsWith('(borrada)') && (r.clase || 'corriente') === 'corriente' && this.tipo(String(r.debe)) === 'gasto'
      && String(r.desde).slice(0, 7) <= m && (!r.hasta || String(r.hasta).slice(0, 7) >= m))
      .map((r) => {
        const gen = this.activeRows.filter((x) => x.origen === `rec:${r.id}:${m}`);
        const real = gen.reduce((s, x) => s + x.importe, 0);
        const ov = this.recOverride(r.id, m);
        const base = truthy(r.activo) ? num(r.importe) : 0;
        return { id: r.id, nombre: r.nombre, code: String(r.debe), activo: truthy(r.activo), plan: gen.length ? round2(real) : (ov === null ? base : ov), override: ov, real: round2(real), gen: gen[0], rec: r };
      });
    // cuotas de préstamos (tu parte): salen del banco aunque solo los intereses sean gasto
    for (const p of this.db.Prestamos || []) {
      if (!p.nombre || !truthy(p.activo)) continue;
      const f = participacion(p); const q = cuadroPrestamo(p).find((x) => ym(x.fecha) === m); if (!q) continue;
      const real = this.activeRows.filter((x) => String(x.origen).startsWith(`pres:${p.id}:${q.n}:`)).reduce((s, x) => s + x.importe, 0);
      fijos.push({ id: `pres:${p.id}`, prestamo: p, nombre: `${p.nombre}${f < 1 ? ` (tu parte, ${Math.round(f * 100)} %)` : ''}`, code: String(p.cuenta_pasivo || '170'), activo: true, plan: round2(q.cuota * f), real: round2(real), dia: Number(q.fecha.slice(8, 10)) });
    }
    const sum = (l, k) => round2(l.reduce((s, x) => s + x[k], 0));
    const tot = { fijosPlan: sum(fijos, 'plan'), fijosReal: sum(fijos, 'real'), repartoPlan: sum(lines, 'plan'), repartoReal: sum(lines, 'real') };
    const dupes = rows.length - new Set(rows.map((x) => String(x.hacia))).size;
    // los meses que empiezan antes de la apertura ya se repartieron fuera de la app: se dan por hechos
    const previo = !!this.inicio && `${m}-01` < this.inicio;
    for (const l of lines) l.hecho = !!l.done || previo;
    const pendientes = previo ? [] : lines.filter((l) => !l.done && l.plan > 0);
    const hechos = lines.filter((l) => l.done).map((l) => l.done.fecha).sort();
    return {
      m, hasPlan, hasSnap: hasPlan, lines, ingresos, fijos, ingresosPlan, ingresosReal, dupes, ...tot,
      previo, pendientes, fechaReparto: hechos[hechos.length - 1] || '',
      estado: previo ? 'previo' : !lines.length ? 'sin' : !pendientes.length ? 'hecho' : 'pendiente',
      sobrantePlan: round2(ingresosPlan - tot.fijosPlan - tot.repartoPlan),
      sobranteReal: round2(ingresosReal - tot.fijosReal - tot.repartoReal),
    };
  }

  // de dónde copiar el plan para un mes sin plan: el último mes anterior con plan, o la plantilla antigua
  fuentePlan(m) {
    const meses = [...new Set((this.db.RepartoMes || []).filter((x) => !truthy(x.borrado) && x.mes < m && !String(x.linea).startsWith('rec:')).map((x) => x.mes))].sort();
    const prev = meses[meses.length - 1];
    if (prev) return { mes: prev, rows: this.planMes(prev) };
    const tpl = (this.db.Reparto || []).filter((x) => !truthy(x.borrado) && x.hacia !== '');
    if (tpl.length) return { mes: null, tpl: true, rows: { lines: tpl.map((t) => ({ code: String(t.hacia), plan: num(t.importe) })), ingresos: [], ingresosPlan: num(this.config.ingreso_previsto) } };
    return null;
  }

  // dónde ha acabado el ahorro de un mes: variación de cada cuenta de balance
  // ---------- aplicación del ahorro ----------
  isInv(code) { return this.byCode[String(code)]?.grupo === 'Inversiones'; }
  // Destino del resultado entre dos fechas (ISO, inclusivas). Para cada apunte, la parte que toca
  // cuentas de balance suma +importe si va al debe y −importe si va al haber. La suma de todo
  // es exactamente ingresos − gastos (las dos partes de cada asiento se compensan).
  // evolución de tus inversiones en un periodo: lo que valían, lo que has metido (o sacado), lo que ha movido el mercado y lo que valen
  invEvol(from, to) {
    if (!this.inicio) return null;
    const cuentas = {}; const de = (c) => (cuentas[c] ??= { code: c, nombre: this.nombre(c), ini: 0, aportado: 0, variacion: 0, fin: 0 });
    for (const r of this.balRows) {
      if (r.fecha > to) continue;
      for (const [c, sg, otra] of [[r.debe, 1, r.haber], [r.haber, -1, r.debe]]) {
        if (!this.isInv(c)) continue; const x = de(c); const v = sg * r.importe;
        x.fin += v;
        if (r.fecha < from || r.clase === 'apertura') x.ini += v;
        else if (['gasto', 'ingreso'].includes(this.tipo(otra))) x.variacion += v; // revalorización (o cualquier resultado apuntado contra la inversión)
        else x.aportado += v;
      }
    }
    const list = Object.values(cuentas).map((x) => ({ ...x, ini: round2(x.ini), aportado: round2(x.aportado), variacion: round2(x.variacion), fin: round2(x.fin) })).filter((x) => Math.abs(x.ini) > 0.004 || Math.abs(x.fin) > 0.004 || Math.abs(x.aportado) > 0.004);
    const sum = (k) => round2(list.reduce((t, x) => t + x[k], 0));
    return list.length ? { ini: sum('ini'), aportado: sum('aportado'), variacion: sum('variacion'), fin: sum('fin'), cuentas: list.sort((a, b) => b.fin - a.fin) } : null;
  }
  // por defecto, sin revalorizaciones ni descuadres: así suma lo mismo que el ahorro (ingresos − gastos). Con `rev`, las revalorizaciones sí entran
  aplicacion(from, to, { rev = false } = {}) {
    const G = { inversion: 0, fondo: 0, bancos: 0, bienes: 0, deudas: 0, otros: 0 };
    const det = {};
    const grupo = (c) => {
      const t = this.tipo(c);
      if (t === 'gasto' || t === 'ingreso') return null;
      if (this.isInv(c)) return 'inversion';
      if (c === this.fondo) return 'fondo';
      const k = this.kind(c);
      if (k === 'dinero') return 'bancos';
      if (k === 'deuda') return 'deudas';
      if (k === 'bien' || String(c).startsWith('28')) return 'bienes';
      return 'otros';
    };
    for (const r of this.activeRows) {
      if (r.fecha < from || r.fecha > to || r.clase === 'apertura') continue; // la apertura no es ahorro
      if (AJ_DESC.has(r.debe) || AJ_DESC.has(r.haber) || (!rev && (AJ_REV.has(r.debe) || AJ_REV.has(r.haber)))) continue;
      for (const [c, sg] of [[r.debe, 1], [r.haber, -1]]) {
        const g = grupo(String(c)); if (!g) continue;
        G[g] += sg * r.importe; det[c] = (det[c] || 0) + sg * r.importe;
      }
    }
    Object.keys(G).forEach((k) => { G[k] = round2(G[k]); });
    const detalle = Object.entries(det).map(([code, v]) => ({ code, nombre: this.nombre(code), grupo: grupo(code), v: round2(v) })).filter((x) => Math.abs(x.v) > 0.004);
    return { ...G, total: round2(Object.values(G).reduce((a, b) => a + b, 0)), detalle };
  }
  // dinero nuevo metido en cuentas de inversión (traspasos netos desde otras cuentas; sin revalorizaciones)
  invertido(from, to) {
    let s = 0;
    for (const r of this.activeRows) {
      if (r.fecha < from || r.fecha > to) continue;
      if (r.clase === 'apertura') continue; // el saldo inicial es lo acumulado de antes, no dinero metido ese día (eso ya está en el histórico)
      const di = this.isInv(r.debe); const hi = this.isInv(r.haber);
      // desde cualquier cuenta de balance (bancos o, en el histórico, «sin cuenta»); nunca revalorizaciones de la PyG
      const bal = (c) => !['gasto', 'ingreso'].includes(this.tipo(c));
      if (di && !hi && bal(r.haber)) s += r.importe;
      if (hi && !di && bal(r.debe)) s -= r.importe;
    }
    return round2(s);
  }

  dondeAhorro(m) {
    const prev = addMonths(m, -1); const out = [];
    for (const c of this.allCodes()) {
      const t = this.tipo(c); if (t !== 'activo' && t !== 'pasivo') continue;
      const d = round2(this.balanceAt(c, m) - this.balanceAt(c, prev));
      if (Math.abs(d) > 0.004) out.push({ code: c, nombre: this.nombre(c), kind: kindOf(this.byCode[c] || { codigo: c, tipo: t }), aporta: t === 'pasivo' ? -d : d });
    }
    return out.sort((a, b) => b.aporta - a.aporta);
  }

  accountsOf(tipo) { return this.cuentas.filter((c) => c.tipo === tipo); }
  usedCodes() { return new Set(Object.keys(this.mov)); }
  allCodes() { return [...new Set([...this.cuentas.map((c) => c.codigo), ...this.usedCodes()])]; }

  // ---------- PyG ----------
  pyg(year, { soloCorriente = false } = {}) {
    const months = Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}`);
    const rowsYear = this.activeRows.filter((r) => r.fecha.startsWith(String(year)));
    const val = {}; // code -> month -> v
    const imprev = Object.fromEntries(months.map((m) => [m, 0]));
    const ajInv = Object.fromEntries(months.map((m) => [m, 0])); const ajDesc = Object.fromEntries(months.map((m) => [m, 0]));
    for (const r of rowsYear) {
      const m = ym(r.fecha);
      for (const [code, side] of [[r.debe, 'd'], [r.haber, 'h']]) {
        const t = this.tipo(code);
        if (t !== 'gasto' && t !== 'ingreso') continue;
        if (esAj(code)) { (AJ_REV.has(code) ? ajInv : ajDesc)[m] += (side === 'h' ? 1 : -1) * r.importe; continue; }
        if (soloCorriente && (r.clase === 'imprevisto' || r.clase === 'amortizacion')) continue;
        const sign = t === 'gasto' ? (side === 'd' ? 1 : -1) : (side === 'h' ? 1 : -1);
        val[code] ??= Object.fromEntries(months.map((mm) => [mm, 0]));
        val[code][m] += sign * r.importe;
        if (t === 'gasto' && r.clase === 'imprevisto') imprev[m] += sign * r.importe;
      }
    }
    const build = (tipo) => this.allCodes().filter((c) => this.tipo(c) === tipo && val[c])
      .map((c) => ({ code: c, nombre: this.nombre(c), grupo: this.byCode[c]?.grupo || '', values: months.map((m) => round2(val[c][m])), total: round2(months.reduce((s, m) => s + val[c][m], 0)) }))
      .sort((a, b) => a.code.localeCompare(b.code));
    const ingresos = build('ingreso');
    const gastos = build('gasto');
    const sumCols = (list) => months.map((_, i) => round2(list.reduce((s, r) => s + r.values[i], 0)));
    const ti = sumCols(ingresos); const tg = sumCols(gastos);
    const res = ti.map((v, i) => round2(v - tg[i]));
    const tot = (a) => round2(a.reduce((s, v) => s + v, 0));
    return {
      months, ingresos, gastos,
      totalIngresos: ti, totalGastos: tg, resultado: res,
      imprevistos: months.map((m) => round2(imprev[m])),
      ajustes: { inv: months.map((m) => round2(ajInv[m])), desc: months.map((m) => round2(ajDesc[m])) },
      totals: { ingresos: tot(ti), gastos: tot(tg), resultado: tot(res), imprevistos: tot(Object.values(imprev)) },
    };
  }

  // resultado (ingresos - gastos) acumulado hasta fin de mes
  // parte del resultado acumulado que viene de revalorizaciones y descuadres
  ajustesAcumulados(month) {
    let s = 0;
    for (const c of [...AJ_REV, ...AJ_DESC]) { const t = this.tipo(c); if (t === 'ingreso') s += this.balanceAt(c, month); if (t === 'gasto') s -= this.balanceAt(c, month); }
    return round2(s);
  }
  resultadoAcumulado(month) {
    let s = 0;
    for (const c of this.allCodes()) {
      const t = this.tipo(c);
      if (t === 'ingreso') s += this.balanceAt(c, month);
      if (t === 'gasto') s -= this.balanceAt(c, month);
    }
    return round2(s);
  }

  // ---------- balance ----------
  balance(month) {
    const codes = this.allCodes();
    const pick = (tipo) => codes.filter((c) => this.tipo(c) === tipo)
      .map((c) => ({ code: c, nombre: this.nombre(c), grupo: this.byCode[c]?.grupo || (tipo === 'activo' ? 'Otros activos' : tipo === 'pasivo' ? 'Deudas' : 'Patrimonio neto'), saldo: this.balanceAt(c, month) }))
      .filter((x) => Math.abs(x.saldo) > 0.004 || this.byCode[x.code]?.activa !== 0)
      .sort((a, b) => a.code.localeCompare(b.code));
    const activo = pick('activo'); const pasivo = pick('pasivo'); const pn = pick('patrimonio');
    const resultado = this.resultadoAcumulado(month);
    const sum = (l) => round2(l.reduce((s, x) => s + x.saldo, 0));
    const totalActivo = sum(activo); const totalPasivo = sum(pasivo);
    const totalPN = round2(sum(pn) + resultado);
    return { month, activo, pasivo, pn, resultado, totalActivo, totalPasivo, totalPN, patrimonioNeto: round2(totalActivo - totalPasivo), descuadre: round2(totalActivo - totalPasivo - totalPN) };
  }

  // ---------- previsión de caja del mes en curso ----------
  // Solo con lo que ya está decidido: automáticos que aún no han pasado, pendientes de pago/cobro que vencen este mes,
  // traspasos del reparto sin hacer y lo que tu plan espera ingresar y aún no ha entrado. No estima gastos variables.
  prevision(hoy = todayISO()) {
    const m = ym(hoy); const banco = this.principal; if (!this.inicio || !banco) return null;
    const P = this.planMes(m); const fin = `${m}-31`; const items = [];
    const add = (label, v, cuando = '') => { if (Math.abs(v) > 0.004) items.push({ label, v: round2(v), cuando }); };
    for (const i of P.ingresos) {
      if (i.auto) { if (!i.gen && i.plan > 0 && String(i.rec.debe) === banco && i.rec.modo !== 'confirmar') add(i.nombre, i.plan, `día ${i.rec.dia}`); }
      else if (!i.extra && i.plan - i.real > 0.5) add(`${i.resto ? 'Otros de ' : ''}${i.nombre} (según tu plan)`, i.plan - i.real, 'sin fecha');
    }
    for (const f of P.fijos) {
      if (f.prestamo) { if (!f.real && String(f.prestamo.cuenta_banco) === banco) add(f.nombre, -f.plan, f.dia ? `día ${f.dia}` : ''); continue; }
      if (!f.gen && f.activo && f.plan > 0 && String(f.rec.haber) === banco && f.rec.modo !== 'confirmar') add(f.nombre, -f.plan, `día ${f.rec.dia}`);
    }
    // pendientes de pago y de cobro que pasarán por esta cuenta (automáticos «cuando lo confirme» ya devengados y manuales que vencen este mes)
    for (const r of this.activeRows) {
      if (truthy(r.confirmado) || !(r.haber === CTA.pagar || r.debe === CTA.cobrar)) continue;
      const o = String(r.origen || '').split(':'); let b = ''; let vence = r.fecha;
      if (o[0] === 'pdte') { b = o[2]; vence = o[1]; } else if (o[0] === 'rec') { const rc = (this.db.Recurrentes || []).find((x) => String(x.id) === o[1]); b = String(rc ? (r.haber === CTA.pagar ? rc.haber : rc.debe) : banco); } else continue;
      if (b !== banco || vence > fin) continue;
      add(`${r.concepto} (pendiente)`, r.haber === CTA.pagar ? -r.importe : r.importe, vence > hoy ? `vence el ${vence.slice(8)}` : 'por confirmar');
    }
    for (const l of P.pendientes) add(`Traspaso a ${l.nombre}`, -l.plan, 'reparto del mes');
    const saldo = round2(this.balanceToDate(banco, hoy));
    return { banco, nombre: this.nombre(banco), saldo, items, fin: round2(saldo + items.reduce((t, x) => t + x.v, 0)) };
  }

  // ---------- salud financiera ----------
  // Ratios sobre los últimos meses completos (hasta 12) y la foto de hoy. Las revalorizaciones y los descuadres no cuentan.
  // ingresos y gastos «de verdad» de un mes: sin revalorizaciones de inversiones (663/763) ni descuadres del cierre (659/759)
  realMes(m) {
    const AJ = { has: esAj }; let ing = 0; let gas = 0;
    for (const r of this.activeRows) {
      if (ym(r.fecha) !== m) continue;
      for (const [code, side] of [[r.debe, 'd'], [r.haber, 'h']]) {
        if (AJ.has(code)) continue; const t = this.tipo(code);
        if (t === 'ingreso') ing += side === 'h' ? r.importe : -r.importe;
        if (t === 'gasto') gas += side === 'd' ? r.importe : -r.importe;
      }
    }
    return { ing: round2(ing), gas: round2(gas) };
  }
  salud(hoy = todayISO()) {
    const mes = ym(hoy); const AJ = { has: esAj };
    const meses = Array.from({ length: 12 }, (_, i) => addMonths(mes, -(i + 1)));
    const por = Object.fromEntries(meses.map((m) => [m, { ing: 0, gas: 0, fij: 0 }]));
    for (const r of this.activeRows) {
      const b = por[ym(r.fecha)]; if (!b) continue;
      for (const [code, side] of [[r.debe, 'd'], [r.haber, 'h']]) {
        if (AJ.has(code)) continue; const t = this.tipo(code);
        if (t === 'ingreso') b.ing += side === 'h' ? r.importe : -r.importe;
        if (t === 'gasto') { const v = side === 'd' ? r.importe : -r.importe; b.gas += v; if (this.bloque(code, r.clase === 'imprevisto') === 'fijos') b.fij += v; }
      }
    }
    const con = meses.filter((m) => por[m].ing || por[m].gas); const n = con.length;
    const sum = (k) => con.reduce((t, m) => t + por[m][k], 0);
    const ing = sum('ing'); const gas = sum('gas'); const fij = sum('fij');
    const gastoMes = n ? gas / n : 0;
    const liquido = this.inicio ? round2(this.cuentas.filter((c) => kindOf(c) === 'dinero' && !this.isInv(c.codigo)).reduce((t, c) => t + this.balanceToDate(c.codigo, hoy), 0)) : null;
    const invertido = this.inicio ? round2(this.cuentas.filter((c) => this.isInv(c.codigo)).reduce((t, c) => t + this.balanceToDate(c.codigo, hoy), 0)) : null;
    const bal = this.inicio ? this.balance(mes) : null;
    const desde = this.inicio ? [ym(this.inicio), addMonths(mes, -12)].sort().pop() : null;
    const pnAntes = desde && desde < mes ? this.balance(desde).patrimonioNeto : null;
    return {
      meses: n, ingresoMes: n ? round2(ing / n) : 0, gastoMes: round2(gastoMes),
      tasaAhorro: ing > 0 ? (ing - gas) / ing : null,
      colchon: liquido !== null && gastoMes > 0 ? liquido / gastoMes : null, liquido,
      fijos: ing > 0 ? fij / ing : null,
      deuda: bal && bal.totalActivo > 0 ? bal.totalPasivo / bal.totalActivo : null,
      libertad: invertido !== null && gastoMes > 0 ? (invertido * 0.04) / (gastoMes * 12) : null, invertido,
      patrimonio: bal ? bal.patrimonioNeto : null, patrimonioVar: bal && pnAntes !== null ? round2(bal.patrimonioNeto - pnAntes) : null, desde,
    };
  }

  // ---------- gastos para estadística ----------
  gastoMes(month, { incluirImprevistos = false } = {}) {
    const out = {}; let total = 0;
    for (const r of this.activeRows) {
      if (ym(r.fecha) !== month) continue;
      if (r.clase === 'amortizacion' || r.clase === 'ajuste' || esAj(r.debe) || esAj(r.haber)) continue; // ni revalorizaciones ni descuadres
      if (!incluirImprevistos && r.clase === 'imprevisto') continue;
      if (this.tipo(r.debe) === 'gasto') { out[r.debe] = (out[r.debe] || 0) + r.importe; total += r.importe; }
      if (this.tipo(r.haber) === 'gasto') { out[r.haber] = (out[r.haber] || 0) - r.importe; total -= r.importe; }
    }
    return { porCuenta: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, round2(v)])), total: round2(total) };
  }
  ingresoMes(month) {
    let s = 0;
    for (const c of this.allCodes()) if (this.tipo(c) === 'ingreso' && !esAj(c)) s += this.monthNet(c, month);
    return round2(s);
  }

  // ---------- presupuesto por sobres ----------
  presupuesto(month) {
    const rows = (this.db.Presupuesto || []).filter((p) => !truthy(p.borrado) && p.cuenta !== '' && num(p.importe) !== 0);
    const specific = rows.filter((p) => p.mes === month);
    const general = rows.filter((p) => p.mes === '*' && !specific.some((s) => String(s.cuenta) === String(p.cuenta)));
    return [...specific, ...general].map((p) => {
      const code = String(p.cuenta);
      let real = 0;
      for (const r of this.activeRows) {
        if (ym(r.fecha) !== month || ['imprevisto', 'amortizacion', 'ajuste'].includes(r.clase)) continue;
        if (this.tipo(code) === 'gasto') {
          if (r.debe === code) real += r.importe; if (r.haber === code) real -= r.importe;
        } else if (r.haber === code && this.tipo(r.debe) === 'gasto') real += r.importe;
      }
      const asignado = num(p.importe);
      return { ...p, code, nombre: this.nombre(code), asignado, real: round2(real), resto: round2(asignado - real), pct: asignado ? real / asignado : 0, general: p.mes === '*' };
    }).sort((a, b) => a.code.localeCompare(b.code));
  }

  // ---------- recordatorios ----------
  recordatorios() { return (this.db.Recordatorios || []).filter((r) => r.texto && !truthy(r.borrado) && !truthy(r.hecho)).map((r) => ({ ...r, fecha: normDate(r.fecha) })).sort((a, b) => a.fecha.localeCompare(b.fecha)); }
  recordatoriosPendientes(today = todayISO()) { return this.recordatorios().filter((r) => r.fecha && r.fecha <= today); }

  // ---------- automatizaciones ----------
  // movimientos automáticos (recurrentes y préstamos) que aún no has confirmado que pasaron de verdad
  porConfirmar(today = todayISO()) {
    // automáticos ya generados y, además, lo apuntado a mano como «lo pago/cobro más adelante» (origen pdte:<vencimiento>:<banco>) cuando vence
    return this.activeRows.filter((r) => !truthy(r.confirmado) && ((/^(rec|pres):/.test(r.origen || '') && r.fecha <= today) || (/^pdte:/.test(r.origen || '') && r.origen.split(':')[1] <= today))).sort((a, b) => a.fecha.localeCompare(b.fecha));
  }
  // pendientes manuales que aún no vencen
  pendientesFuturos(today = todayISO()) {
    return this.activeRows.filter((r) => /^pdte:/.test(r.origen || '') && !truthy(r.confirmado) && r.origen.split(':')[1] > today).sort((a, b) => a.origen.localeCompare(b.origen));
  }
  // al confirmar un automático en modo «confirmar»: el movimiento que lo pasa por el banco (pago o cobro)
  liquidacion(r, fecha = todayISO()) {
    const esPago = r.haber === CTA.pagar; const esCobro = r.debe === CTA.cobrar; if (!esPago && !esCobro) return null;
    if (this.rows.some((x) => x.origen === `liq:${r.id}`)) return null;
    const o = String(r.origen || '').split(':');
    const rc = o[0] === 'rec' ? (this.db.Recurrentes || []).find((x) => String(x.id) === o[1]) : null;
    const banco = String((o[0] === 'pdte' && o[2]) || (rc && (esPago ? rc.haber : rc.debe)) || this.principal);
    return { asiento: uid(), fecha, concepto: r.concepto, debe: esPago ? CTA.pagar : banco, haber: esPago ? banco : CTA.cobrar, importe: r.importe, clase: 'traspaso', origen: `liq:${r.id}`, confirmado: 1 };
  }
  // si dos dispositivos generan a la vez el mismo automático, sobran copias: devuelve las que hay que borrar
  duplicadosAuto() {
    const seen = new Map(); const extra = [];
    for (const r of this.activeRows) {
      if (!/^(rec|pres|amort):/.test(r.origen || '')) continue;
      if (seen.has(r.origen)) extra.push(r); else seen.set(r.origen, r);
    }
    return extra;
  }
  pendientes(today = todayISO()) {
    const out = [];
    const origins = new Set(this.rows.map((r) => r.origen).filter(Boolean)); // incluye borrados: si borras uno generado, no vuelve
    const curMonth = ym(today);
    const push = (row) => { if (!origins.has(row.origen)) { out.push(row); origins.add(row.origen); } };

    for (const rc of this.db.Recurrentes || []) {
      if (!truthy(rc.activo) || !rc.desde || !num(rc.importe)) continue;
      const until = rc.hasta && rc.hasta < curMonth ? rc.hasta : curMonth;
      for (const m of monthsBetween(String(rc.desde).slice(0, 7), until)) {
        const fecha = dateInMonth(m, rc.dia);
        if (fecha > today) continue;
        const ov = this.recOverride(rc.id, m); const imp = ov === null ? num(rc.importe) : ov;
        if (!imp) continue; // saltado ese mes
        // modo «confirmar»: el gasto o el ingreso cuenta ya en el mes, pero no toca el banco hasta que lo confirmas (queda en pendiente de pago o de cobro)
        let debe = String(rc.debe); let haber = String(rc.haber);
        if (rc.modo === 'confirmar') {
          if (this.tipo(debe) === 'gasto' && this.kind(haber) === 'dinero') haber = CTA.pagar;
          else if (this.tipo(haber) === 'ingreso' && this.kind(debe) === 'dinero') debe = CTA.cobrar;
        }
        push({ asiento: uid(), fecha, concepto: rc.nombre, debe, haber, importe: round2(imp), clase: rc.clase || 'corriente', origen: `rec:${rc.id}:${m}` });
      }
    }

    for (const a of this.db.Activos || []) {
      const vida = num(a.vida_meses);
      if (!truthy(a.activo) || !vida || !a.fecha_alta) continue;
      const cuota = round2((num(a.valor) - num(a.residual)) / vida);
      const start = ym(normDate(a.fecha_alta));
      let acumulado = 0;
      for (let k = 0; k < vida; k++) {
        const m = addMonths(start, k);
        const [y, mm] = m.split('-').map(Number);
        const fecha = `${m}-${pad(lastDay(y, mm))}`;
        const importe = k === vida - 1 ? round2(num(a.valor) - num(a.residual) - acumulado) : cuota;
        acumulado = round2(acumulado + importe);
        if (fecha > today) break;
        push({ asiento: uid(), fecha, concepto: `Amortización ${a.nombre} (${k + 1}/${vida})`, debe: '681', haber: '281', importe, clase: 'amortizacion', origen: `amort:${a.id}:${m}` });
      }
    }

    for (const p of this.db.Prestamos || []) {
      if (!truthy(p.activo)) continue;
      const f = participacion(p); const parte = f < 1 ? ' (tu parte)' : '';
      for (const q of cuadroPrestamo(p)) {
        if (q.fecha > today) break;
        const asiento = uid();
        if (q.intereses > 0) push({ asiento, fecha: q.fecha, concepto: `${p.nombre} · intereses cuota ${q.n}${parte}`, debe: String(p.cuenta_interes || '662'), haber: String(p.cuenta_banco), importe: round2(q.intereses * f), clase: 'corriente', origen: `pres:${p.id}:${q.n}:i` });
        push({ asiento, fecha: q.fecha, concepto: `${p.nombre} · capital cuota ${q.n}${parte}`, debe: String(p.cuenta_pasivo || '170'), haber: String(p.cuenta_banco), importe: round2(q.capital * f), clase: 'traspaso', origen: `pres:${p.id}:${q.n}:c` });
      }
    }
    return out.sort((a, b) => a.fecha.localeCompare(b.fecha));
  }
}

// parte del préstamo que es tuya (hipoteca a medias = 0,5)
export function participacion(p) { const v = num(p.participacion); return v > 0 && v < 100 ? v / 100 : 1; }

export function cuadroPrestamo(p) {
  const C = num(p.capital); const n = Math.round(num(p.plazo_meses)); const r = num(p.interes_anual) / 100 / 12;
  if (!C || !n || !p.primera_cuota) return [];
  const cuota = r ? C * r / (1 - Math.pow(1 + r, -n)) : C / n;
  const start = normDate(p.primera_cuota); const day = Number(start.slice(8, 10));
  let saldo = C; const out = [];
  for (let k = 1; k <= n; k++) {
    const intereses = round2(saldo * r);
    let capital = round2(cuota - intereses);
    if (k === n) capital = round2(saldo);
    saldo = round2(saldo - capital);
    out.push({ n: k, fecha: dateInMonth(addMonths(ym(start), k - 1), day), cuota: round2(intereses + capital), intereses, capital, pendiente: saldo });
  }
  return out;
}

// ---------- vocabulario "humano" sobre el plan de cuentas ----------
const DINERO = ['Tesorería', 'Inversiones', 'Bancos', 'Bancos y efectivo'];
// Lo que cambia tu patrimonio sin ser cosa tuya: revalorizaciones de inversiones y descuadres del cierre.
// No cuentan como ingreso ni gasto en ningún total; se enseñan aparte, después del resultado.
export const AJ_REV = new Set(['663', '763']); export const AJ_DESC = new Set(['659', '759']);
export const esAj = (c) => AJ_REV.has(c) || AJ_DESC.has(c);
// Cuentas puente: lo devengado que aún no ha pasado por el banco y lo que te deben de gastos compartidos
export const CTA = { cobrar: '431', pagar: '411', meDeben: '440' };
export const CTA_DEF = {
  431: { nombre: 'Pendiente de cobro', tipo: 'activo' }, 411: { nombre: 'Pendiente de pago', tipo: 'pasivo' }, 440: { nombre: 'Me deben (gastos compartidos)', tipo: 'activo' },
};
export function kindOf(c) {
  if (!c) return 'contable';
  if (c.grupo === 'Pendientes' || CTA_DEF[c.codigo]) return 'contable';
  const t = c.tipo || guessTipo(c.codigo);
  if (t === 'gasto') return 'gasto';
  if (t === 'ingreso') return 'ingreso';
  if (t === 'pasivo') return 'deuda';
  if (t === 'patrimonio') return 'contable';
  if (String(c.codigo).startsWith('281')) return 'contable';
  if (DINERO.includes(c.grupo) || String(c.codigo).startsWith('57') || String(c.codigo).startsWith('54')) return 'dinero';
  return 'bien';
}
export const KIND_LABEL = { dinero: 'Bancos e inversiones', bien: 'Bienes', deuda: 'Deudas', gasto: 'Categorías de gasto', ingreso: 'Tipos de ingreso', contable: 'Cuentas contables' };
export function displayGroup(c) {
  if (!c) return '';
  if (c.grupo === 'Tesorería') return 'Bancos y efectivo';
  if (c.grupo === 'Inmovilizado') return 'Bienes';
  return c.grupo || '';
}
// siguiente código libre dentro de un rango (para crear cuentas sin pensar en códigos)
export function nextCode(cuentas, kind) {
  const used = new Set(cuentas.map((c) => String(c.codigo)));
  const ranges = { dinero: [5701, 5799], bien: [210, 219], deuda: [171, 179], gasto: [606, 699], ingreso: [708, 799], contable: [101, 199] };
  const [a, b] = ranges[kind] || [900, 999];
  for (let n = a; n <= b; n++) if (!used.has(String(n))) return String(n);
  return String(Date.now()).slice(-6);
}

export function guessTipo(code) {
  const c = String(code);
  if (c.startsWith('6')) return 'gasto';
  if (c.startsWith('7')) return 'ingreso';
  if (c.startsWith('1')) return c.startsWith('17') || c.startsWith('16') ? 'pasivo' : 'patrimonio';
  if (c.startsWith('41')) return 'pasivo';
  if (c.startsWith('4')) return 'activo';
  if (c.startsWith('52')) return 'pasivo';
  return 'activo';
}

export const fmt = (n, dec = 2) => new Intl.NumberFormat('es-ES', { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(Number(n) || 0);
export const eur = (n, dec = 2) => `${fmt(n, dec)} €`;
export const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
export const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const mesLargo = (ymStr) => { const [y, m] = ymStr.split('-').map(Number); return `${MESES_LARGOS[m - 1]} ${y}`; };
