// Inversiones desde el extracto del bróker (Trade Republic, MyInvestor).
// Funciones puras: leen compras, ventas y dividendos y los juntan por valor.
// No tocan la contabilidad: solo proponen filas para la pestaña Inversiones.
import { parseNum, parseDate } from './importar.js';

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const EPS = 1e-6;
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const n0 = (v) => { const n = parseNum(v); return Number.isNaN(n) ? 0 : n; };

export const BROKERS = { tr: 'Trade Republic', myinvestor: 'MyInvestor' };
const TR_CLASE = { STOCK: 'accion', FUND: 'etf', ETF: 'etf', CRYPTO: 'cripto', BOND: 'deposito', DERIVATIVE: 'otro' };

// tabla (filas de celdas) → operaciones { fecha, tipo: compra|venta|dividendo, nombre, clave, clase, tit, precio, importe (neto, en positivo), dudoso }
const FONDO = /\b(VANGUARD|ISHARES|AMUNDI|FIDELITY|MSCI|INDEX|INDX|STOCK|EQ|ETF|FUND|FI|ACC)\b/;
export function operacionesDeTabla(table, { incluir = new Set() } = {}) {
  let hi = -1; let head = [];
  for (let i = 0; i < Math.min(table.length, 15); i++) {
    const h = table[i].map(norm);
    if ((h.includes('type') && h.includes('shares') && h.includes('amount')) || (h.includes('concepto') && h.includes('importe'))) { hi = i; head = h; break; }
  }
  if (hi < 0) return { broker: '', ops: [], ignoradas: 0 };
  const col = (...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i; } return -1; };
  const filas = table.slice(hi + 1); const ops = []; let ignoradas = 0;

  if (head.includes('shares')) { // Trade Republic
    const c = { fecha: col('date', 'datetime'), tipo: col('type'), clase: col('asset_class'), nombre: col('name'), isin: col('symbol'), tit: col('shares'), precio: col('price'), imp: col('amount'), fee: col('fee'), tax: col('tax') };
    for (const r of filas) {
      const t = String(r[c.tipo] ?? '').trim().toUpperCase();
      const tipo = { BUY: 'compra', SELL: 'venta', DIVIDEND: 'dividendo' }[t];
      const fecha = parseDate(r[c.fecha]); const nombre = String(r[c.nombre] ?? '').trim(); const isin = String(r[c.isin] ?? '').trim();
      if (!tipo || !fecha || !(nombre || isin)) { ignoradas++; continue; }
      const gastos = Math.abs(n0(r[c.fee])) + Math.abs(n0(r[c.tax])); const bruto = Math.abs(n0(r[c.imp]));
      // compra: lo que sale del bolsillo, con comisión; venta y dividendo: lo que entra, ya sin comisión ni retención
      const importe = r2(tipo === 'compra' ? bruto + gastos : bruto - gastos);
      ops.push({ fecha, tipo, nombre: nombre || isin, clave: slug(isin || nombre), isin, clase: TR_CLASE[String(r[c.clase] ?? '').trim().toUpperCase()] || 'otro', tit: Math.abs(n0(r[c.tit])), precio: n0(r[c.precio]), importe });
    }
    return { broker: 'tr', ops, ignoradas };
  }

  // MyInvestor (movimientos de la cuenta). El concepto viene cortado a 30 letras: «NOMBRE @ títulos» en acciones; en fondos el «@» o los títulos
  // se pierden, así que se reconocen por el nombre y se siguen por importe. Depósitos: «APERTURA DEP.: nº» y su vuelta «INTERESES DEP.: nº».
  // No dice si lo que entra es venta o dividendo: se adivina por tamaño y se puede cambiar. `incluir`: otros conceptos que el usuario marca como inversión.
  const c = { fecha: col('fecha de operacion', 'fecha operacion', 'fecha'), con: col('concepto'), imp: col('importe') };
  const otros = new Map();
  for (const r of filas) {
    const con = String(r[c.con] ?? '').replace(/\s+/g, ' ').trim(); const fecha = parseDate(r[c.fecha]); const imp = parseNum(r[c.imp]);
    if (!con || !fecha || Number.isNaN(imp) || !imp) { ignoradas++; continue; }
    const base = { fecha, isin: '', precio: 0, importe: r2(Math.abs(imp)), tipo: imp < 0 ? 'compra' : 'venta' };
    const dep = con.match(/^(APERTURA|INTERESES) DEP\.?:\s*0*(\d+)$/i);
    if (dep) { ops.push({ ...base, nombre: `Depósito ${dep[2]}`, clave: `dep-${dep[2]}`, clase: 'deposito', tit: 1, entra: imp > 0, fijo: true }); continue; }
    const arroba = con.indexOf('@'); const k = slug(con);
    const esFondo = arroba < 0 && con.length >= 28 && con === con.toUpperCase() && FONDO.test(con);
    if (arroba < 0 && !esFondo && !incluir.has(k)) {
      if (imp < 0 && !/^ret(enci[oó]n|\.)/i.test(con)) { const o = otros.get(k) || { clave: k, nombre: con, n: 0, total: 0 }; o.n++; o.total = r2(o.total + Math.abs(imp)); otros.set(k, o); }
      ignoradas++; continue;
    }
    const nombre = (arroba >= 0 ? con.slice(0, arroba) : con).trim().replace(/\s(INS|INV)$/, '').trim(); // INS / INV: clases del mismo fondo
    const tit = arroba >= 0 && con.length < 30 ? n0(con.slice(arroba + 1)) : 0; // con 30 letras el número está cortado: no vale
    ops.push({ ...base, nombre, clave: slug(nombre), clase: tit ? 'accion' : arroba >= 0 || esFondo ? 'fondo' : 'otro', tit, entra: imp > 0, porNombre: esFondo });
  }
  // reconocido solo por el nombre y sin ninguna compra: no es un fondo (p. ej. una promoción que nombra «INDEX»)
  const conCompra = new Set(ops.filter((o) => o.tipo === 'compra').map((o) => o.clave));
  for (let i = ops.length - 1; i >= 0; i--) { if (ops[i].porNombre && !conCompra.has(ops[i].clave)) { ops.splice(i, 1); ignoradas++; } else delete ops[i].porNombre; }
  const max = {}; for (const o of ops) max[o.clave] = Math.max(max[o.clave] || 0, o.importe);
  for (const o of ops) { if (o.entra) { if (!o.fijo) o.dudoso = true; if (o.importe < 0.2 * max[o.clave]) o.tipo = 'dividendo'; } delete o.entra; delete o.fijo; }
  return { broker: 'myinvestor', ops, ignoradas, otros: [...otros.values()].sort((x, y) => y.total - x.total) };
}

const ms = (iso) => new Date(`${iso}T12:00:00`).getTime();
const isoDe = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// operaciones → posiciones por valor. Coste medio: al vender una parte, sale la parte proporcional de lo invertido.
// De cada valor puede salir una fila «vendida» (todo lo vendido junto) y otra «abierta» (lo que queda).
export function posiciones(ops, broker) {
  const por = new Map();
  [...ops].sort((a, b) => a.fecha.localeCompare(b.fecha)).forEach((o) => { if (!por.has(o.clave)) por.set(o.clave, []); por.get(o.clave).push(o); });
  const out = [];
  for (const [clave, list] of por) {
    let tit = 0; let coste = 0; let falta = 0; let div = 0; let precio = 0; let fPrecio = '';
    const compras = []; const v = { coste: 0, recibido: 0, tit: 0, n: 0, fin: '' };
    // sin títulos fiables (fondos de MyInvestor) se sigue por importe: cada compra suma y una venta se toma como venta de todo
    const sinTit = list.some((o) => o.tipo !== 'dividendo' && !o.tit);
    for (const o of list) {
      if (o.precio) { precio = o.precio; fPrecio = o.fecha; }
      if (o.tipo === 'compra') { tit += sinTit ? o.importe : o.tit; coste += o.importe; compras.push(o); }
      else if (o.tipo === 'dividendo') div += o.importe;
      else {
        const q = (sinTit ? 0 : o.tit) || tit || 1; const conocido = Math.min(q, tit);
        const sale = tit > EPS ? coste * (conocido / tit) : 0;
        coste -= sale; tit -= conocido; falta += q - conocido;
        v.coste += sale; v.recibido += o.importe; v.tit += q; v.n++; v.fin = o.fecha;
      }
    }
    const { nombre, clase, isin } = list[list.length - 1];
    // fecha de entrada: la de la compra o, si hay varias, la media ponderada por importe (para que la rentabilidad anual no salga falseada)
    const totC = compras.reduce((s, o) => s + o.importe, 0);
    const entrada = compras.length ? isoDe(compras.reduce((s, o) => s + ms(o.fecha) * o.importe, 0) / totC) : '';
    const nota = (extra) => [`Del extracto de ${BROKERS[broker] || 'tu bróker'}`, isin, compras.length > 1 ? `${compras.length} compras (fecha de entrada = media ponderada)` : '', extra, div ? `dividendos netos cobrados: ${r2(div).toFixed(2).replace('.', ',')} €` : ''].filter(Boolean).join(' · ');
    const comun = { clave, nombre, tipo: clase, dividendos: r2(div), movs: list, sinTit, nCompras: compras.length };
    if (v.n) {
      out.push({ ...comun, origen: `ext:${broker}:${clave}:c`, cerrada: true, fecha_inicio: entrada, importe_inicial: falta > EPS ? '' : r2(v.coste), costeConocido: r2(v.coste), faltan: falta > EPS ? falta : 0, titulos: v.tit,
        fecha_fin: v.fin, importe_final: r2(v.recibido), valor_actual: '', fecha_valor: '', notas: nota(`${v.n} venta${v.n === 1 ? '' : 's'}`) });
    }
    if (tit > EPS) {
      out.push({ ...comun, origen: `ext:${broker}:${clave}:a`, cerrada: false, fecha_inicio: entrada, importe_inicial: r2(coste), costeConocido: r2(coste), faltan: 0, titulos: sinTit ? 0 : tit,
        fecha_fin: '', importe_final: '', valor_actual: precio ? r2(tit * precio) : '', fecha_valor: precio ? fPrecio : '', notas: nota(sinTit ? '' : `${Number(tit.toFixed(6))} títulos`) });
    }
    if (!v.n && tit <= EPS && div) out.push({ ...comun, origen: `ext:${broker}:${clave}:d`, soloDiv: true, cerrada: false, titulos: 0, faltan: 0 });
  }
  return out.sort((a, b) => (a.cerrada === b.cerrada ? a.nombre.localeCompare(b.nombre) : a.cerrada ? 1 : -1));
}

const CAMPOS = ['nombre', 'tipo', 'fecha_inicio', 'importe_inicial', 'valor_actual', 'fecha_valor', 'fecha_fin', 'importe_final', 'notas', 'origen'];
// cruza con lo que ya hay: por «origen» (ya importada antes) → `previa`
export function cruzar(inversiones, pos) {
  const vivas = (inversiones || []).filter((x) => !x.borrado || x.borrado === '0');
  return pos.map((p) => ({ ...p, previa: vivas.find((x) => x.origen && x.origen === p.origen) || null }));
}
// fila lista para guardar. Si ya existía, no se pisa un valor actual más reciente que el del extracto, ni el nombre, el tipo o la cuenta que hayas cambiado
export function filaInversion(p, { id, cuenta = '' } = {}) {
  const base = Object.fromEntries(CAMPOS.map((k) => [k, p[k] ?? '']));
  if (!p.previa) return { id, cuenta, borrado: '', ...base };
  const x = p.previa; const fila = { ...x, ...base, nombre: x.nombre, tipo: x.tipo || base.tipo };
  if (!p.cerrada && x.fecha_valor && String(x.fecha_valor) >= String(base.fecha_valor || '')) { fila.valor_actual = x.valor_actual; fila.fecha_valor = x.fecha_valor; }
  return fila;
}
