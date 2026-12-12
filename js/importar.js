// Importadores: extractos bancarios (CSV, Excel, Norma 43, CAMT.053, OFX) y el asistente «con Claude» (JSON).
// Este módulo no conoce la interfaz por dentro: app.js le pasa sus utilidades con initImport(ctx).
import { proponerCategorias, iaClave, iaModelo, configIA, costeTxt } from './ia.js';
import { uid, round2, num, todayISO, eur, kindOf, displayGroup, normDate } from './model.js';

let C = null;
export const initImport = (ctx) => { C = ctx; };

// =====================================================================
// 1. Lectura de números, fechas y formatos de fichero (funciones puras)
// =====================================================================
export function parseNum(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/[€$£\s ]|EUR/gi, '');
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = true; s = s.slice(0, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
  const lc = s.lastIndexOf(','); const ld = s.lastIndexOf('.');
  if (lc >= 0 && ld >= 0) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (lc >= 0) s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (ld >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d*\.?\d+$/.test(s)) return NaN;
  const n = Number(s);
  return neg ? -n : n;
}

const pad2 = (n) => String(n).padStart(2, '0');
const isoOk = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 1990 && y < 2100 ? `${y}-${pad2(m)}-${pad2(d)}` : '');
export function parseDate(v) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return isoOk(v.getFullYear(), v.getMonth() + 1, v.getDate());
  if (typeof v === 'number' && v > 20000 && v < 80000) { // número de serie de Excel
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5);
    return isoOk(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const s = String(v ?? '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return isoOk(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})(?:\d{6})?(?:\.\d+)?(?:\[.*\])?$/))) return isoOk(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/))) {
    let d = +m[1]; let mo = +m[2]; let y = +m[3]; if (y < 100) y += 2000;
    if (mo > 12 && d <= 12) [d, mo] = [mo, d]; // por si viene en formato de EE. UU.
    return isoOk(y, mo, d);
  }
  const MES = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12 };
  if ((m = s.toLowerCase().match(/^(\d{1,2})[\s-]+([a-zñ]{3})[a-zñ.]*[\s-]+(\d{2,4})/)) && MES[m[2]]) { let y = +m[3]; if (y < 100) y += 2000; return isoOk(y, MES[m[2]], +m[1]); }
  return '';
}

// CSV con comillas; el separador se detecta solo
export function parseCSV(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).slice(0, 30);
  const count = (l, ch) => { let n = 0; let q = false; for (const c of l) { if (c === '"') q = !q; else if (!q && c === ch) n++; } return n; };
  const sep = [';', ',', '\t', '|'].map((ch) => [ch, lines.reduce((s, l) => s + count(l, ch), 0)]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = []; let cell = ''; let q = false; const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

// Norma 43 (AEB/CSB 43): el formato estándar de extractos de los bancos españoles
export function parseN43(text) {
  const out = []; let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.padEnd(80); const t = l.slice(0, 2);
    if (t === '22') {
      const f = l.slice(10, 16);
      cur = { fecha: isoOk(2000 + +f.slice(0, 2), +f.slice(2, 4), +f.slice(4, 6)), importe: (l[27] === '1' ? -1 : 1) * (Number(l.slice(28, 42)) / 100), concepto: [l.slice(52, 64), l.slice(64, 80)].map((x) => x.trim()).filter((x) => x && !/^0+$/.test(x)).join(' '), extra: [] };
      out.push(cur);
    } else if (t === '23' && cur) cur.extra.push(`${l.slice(4, 42).trim()} ${l.slice(42, 80).trim()}`.trim());
  }
  return out.map((r) => ({ fecha: r.fecha, importe: round2(r.importe), concepto: (r.extra.filter(Boolean).join(' ') || r.concepto || 'Movimiento').replace(/\s+/g, ' ') }));
}

// CAMT.053 (ISO 20022, XML): el estándar europeo de extractos que acompaña a SEPA
export function parseCAMT(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const by = (el, n) => (el ? [...el.getElementsByTagNameNS('*', n)] : []);
  const first = (el, ...ns) => { for (const n of ns) { const x = by(el, n)[0]; if (x && x.textContent.trim()) return x.textContent.trim(); } return ''; };
  return by(doc, 'Ntry').map((e) => {
    const sign = first(e, 'CdtDbtInd') === 'DBIT' ? -1 : 1;
    const fecha = parseDate(first(by(e, 'BookgDt')[0], 'Dt', 'DtTm') || first(by(e, 'ValDt')[0], 'Dt', 'DtTm'));
    const parte = first(by(by(e, 'RltdPties')[0], sign < 0 ? 'Cdtr' : 'Dbtr')[0], 'Nm');
    const texto = first(e, 'Ustrd', 'AddtlTxInf', 'AddtlNtryInf');
    return { fecha, importe: round2(sign * parseNum(first(e, 'Amt'))), concepto: [...new Set([parte, texto].filter(Boolean))].join(' · ') || 'Movimiento' };
  });
}

// OFX / QFX (Money, Quicken y algunos bancos)
export function parseOFX(text) {
  return text.split(/<STMTTRN>/i).slice(1).map((b) => {
    const g = (tag) => (b.match(new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i')) || [])[1]?.trim() || '';
    return { fecha: parseDate(g('DTPOSTED').slice(0, 8)), importe: round2(parseNum(g('TRNAMT'))), concepto: [...new Set([g('NAME'), g('MEMO')].filter(Boolean))].join(' · ') || 'Movimiento' };
  });
}

export function detectFormat(name, text) {
  const n = String(name || '').toLowerCase();
  if (/<\?xml|<Document/i.test(text.slice(0, 600)) && /BkToCstmrStmt|camt\.05/i.test(text.slice(0, 4000))) return 'camt';
  if (/OFXHEADER|<OFX>/i.test(text.slice(0, 1000)) || /\.(ofx|qfx)$/.test(n)) return 'ofx';
  const ls = text.split(/\r?\n/).filter((l) => l.trim());
  if (ls.length > 1 && ls[0].startsWith('11') && ls.some((l) => /^22\d{20}/.test(l)) && ls.filter((l) => /^(11|22|23|33|88)/.test(l)).length >= ls.length * 0.9) return 'n43';
  return 'csv';
}

// --------- tablas (CSV / Excel): qué columna es cada cosa ---------
const H = {
  fecha: /fecha|date|f\.\s*oper/i,
  valor: /valor|value/i,
  concepto: /concepto|descrip|detalle|movimiento|payee|beneficiar|comercio|merchant|texto|referencia|observ|nombre/i,
  importe: /^\s*(importe|amount|cantidad|monto|import)/i,
  cargo: /cargo|debe\b|debit|salida|withdraw|paid out|gastos?$/i,
  abono: /abono|haber|credit|entrada|deposit|paid in|ingresos?$/i,
  comision: /^\s*(fee|comisi)/i,
  estado: /^\s*(state|estado|status)\s*$/i,
  saldo: /saldo|balance/i,
  impuesto: /^\s*(tax|taxes|impuesto|retenci)/i,
  producto: /^\s*(producto|product)\s*$/i,
};

// Bancos españoles por el código de entidad del IBAN (los 4 dígitos tras «ESkk»): sirve para reconocer traspasos entre tus cuentas
const ENTIDAD = { '0049': 'Santander', '0073': 'Openbank', '0081': 'Sabadell', '0128': 'Bankinter', '0182': 'BBVA', '0186': 'Mediolanum', '0239': 'EVO', '1465': 'ING', '1491': 'Triodos', '1544': 'MyInvestor', '1583': 'Revolut', '2080': 'Abanca', '2085': 'Ibercaja', '2095': 'Kutxabank', '2100': 'CaixaBank', '2103': 'Unicaja', '3058': 'Cajamar', '3035': 'Laboral Kutxa', '0061': 'Banca March', '0019': 'Deutsche Bank' };
// Quita ruido de los conceptos: números de tarjeta, «CON LA TARJETA … EL fecha», el IBAN (se cambia por el nombre del banco)…
export function limpiarConcepto(txt) {
  let c = String(txt || '').replace(/\s+/g, ' ').trim();
  const pago = /^(apple|google) pay:\s*/i.test(c) ? c.match(/^(apple|google) pay/i)[0].replace(/^./, (x) => x.toUpperCase()) : '';
  c = c.replace(/^(apple|google) pay:\s*/i, '');
  c = c.replace(/,?\s*CON LA TARJETA\s*:?\s*[\d*Xx]+(?:\s[\d*Xx]+)*(\s+EL\s+\d{4}-\d{2}-\d{2})?/i, '').replace(/\s+EL\s+\d{4}-\d{2}-\d{2}\s*$/i, '').replace(/\bEN LA TARJETA\b/i, 'en la tarjeta');
  c = c.replace(/^COMPRA EN\s+/i, '');
  c = c.replace(/\b\d(?:[ *Xx]?\d){11,18}\b/g, '').replace(/\s+EL\s+\d{4}-\d{2}-\d{2}\b/i, '').replace(/\*{2,}\d{4}/g, '');
  c = c.replace(/\(?\b([A-Z]{2})(\d{2})\s?(\d{4})\s?(\d{4})\s?(\d{2})\s?(\d{10})\b\)?/g, (m, pais, k, ent) => (pais === 'ES' && ENTIDAD[ent] ? `· ${ENTIDAD[ent]}` : `· ${pais}…${m.replace(/\W/g, '').slice(-4)}`));
  c = c.replace(/\s+([,·])/g, '$1').replace(/[,·\s]+$/, '').replace(/\s{2,}/g, ' ').trim();
  return (c + (pago ? ` (${pago})` : '')) || String(txt || '').trim();
}

// Trade Republic: cada fila dice qué tipo de operación es; se traduce a un concepto legible
const TR_TIPO = { BUY: 'Compra', SELL: 'Venta', DIVIDEND: 'Dividendo', INTEREST_PAYMENT: 'Intereses', SAVEBACK: 'Saveback', ROUNDUP: 'Redondeo', TAX_REFUND: 'Devolución de impuestos', CARD_TRANSACTION: 'Tarjeta', BENEFITS_SAVEBACK: 'Saveback', STOCK_PERK: 'Acción regalo' };
export function guessMapping(table) {
  // la cabecera es la primera fila (de las 30 primeras) que nombra al menos una fecha y un importe
  let hi = table.slice(0, 30).findIndex((r) => r.some((c) => H.fecha.test(c)) && r.some((c) => H.importe.test(c) || H.cargo.test(c) || H.abono.test(c)));
  if (hi < 0) hi = 0;
  const head = (table[hi] || []).map((c) => String(c ?? '').trim());
  const find = (re, not) => head.findIndex((h) => re.test(h) && !(not && not.test(h)));
  let fecha = head.findIndex((h) => /completed|oper|contable|booking|transacci/i.test(h) && H.fecha.test(h));
  if (fecha < 0) fecha = find(H.fecha, H.valor); if (fecha < 0) fecha = find(H.fecha);
  const importe = find(H.importe, /saldo|balance/i);
  // concepto: si hay varias columnas de texto (p. ej. «Concepto» y «Descripción»), la principal es la más larga y la otra se añade detrás
  const data0 = table.slice(hi + 1, hi + 25);
  const largo = (k) => data0.reduce((t, r) => t + String(r[k] ?? '').length, 0);
  const txtCols = head.map((h, k) => k).filter((k) => H.concepto.test(head[k])).sort((x, y) => largo(y) - largo(x));
  const map = {
    header: hi, fecha, concepto: txtCols[0] ?? -1, concepto2: txtCols[1] ?? -1, saldo: find(H.saldo), importe,
    cargo: importe < 0 ? find(H.cargo) : -1, abono: importe < 0 ? find(H.abono) : -1,
    comision: find(H.comision), estado: find(H.estado), impuesto: find(H.impuesto), producto: find(H.producto), productoVal: '', invertir: false,
  };
  // Trade Republic (CSV de transacciones): fecha local, tipo de operación y nombre del valor
  const tr = head.includes('transaction_id') && head.includes('asset_class') && head.includes('type');
  if (tr) Object.assign(map, { perfil: 'tr', fecha: head.indexOf('date') >= 0 ? head.indexOf('date') : map.fecha, trTipo: head.indexOf('type'), trNombre: head.indexOf('name'), concepto: head.indexOf('description'), concepto2: -1 });
  // extractos con varias «partes» (Revolut: cuenta y huchas/depósito): por defecto, la que más movimientos tiene
  if (map.producto >= 0) {
    const cuenta = {}; for (const r of table.slice(hi + 1)) { const v = String(r[map.producto] ?? '').trim(); if (v) cuenta[v] = (cuenta[v] || 0) + 1; }
    const vals = Object.entries(cuenta).sort((a, b) => b[1] - a[1]); if (vals.length > 1) map.productoVal = vals[0][0]; else map.producto = -1;
  }
  if (map.fecha < 0 || (map.importe < 0 && map.cargo < 0 && map.abono < 0)) { // sin cabecera reconocible: se adivina por el contenido
    const data = table.slice(hi, hi + 15); const cols = Math.max(...data.map((r) => r.length));
    const score = (fn) => [...Array(cols).keys()].map((k) => data.filter((r) => fn(r[k])).length);
    const fd = score((x) => parseDate(x)); const fn = score((x) => String(x ?? '').trim() !== '' && !Number.isNaN(parseNum(x)) && !parseDate(x));
    const ft = score((x) => /[a-z]{3}/i.test(String(x ?? '')) && Number.isNaN(parseNum(x)));
    if (map.fecha < 0) map.fecha = fd.indexOf(Math.max(...fd));
    if (map.importe < 0) map.importe = fn.indexOf(Math.max(...fn));
    if (map.concepto < 0) map.concepto = ft.indexOf(Math.max(...ft));
  }
  return { map, head };
}
export function rowsFromTable(table, map) {
  const out = []; let skipped = 0;
  for (const r of table.slice(map.header + 1)) {
    const fecha = parseDate(r[map.fecha]);
    let imp = map.importe >= 0 ? parseNum(r[map.importe]) : (Number.isNaN(parseNum(r[map.abono])) ? 0 : Math.abs(parseNum(r[map.abono]))) - (Number.isNaN(parseNum(r[map.cargo])) ? 0 : Math.abs(parseNum(r[map.cargo])));
    if (!fecha || Number.isNaN(imp) || Math.abs(imp) < 0.005) { if (fecha || r.some((x) => String(x ?? '').trim())) skipped++; continue; }
    if (map.producto >= 0 && map.productoVal && String(r[map.producto] ?? '').trim() !== map.productoVal) continue;
    if (map.estado >= 0 && /revert|declin|fail|cancel|pend|rechaz|anulad|devuel/i.test(String(r[map.estado] ?? ''))) { skipped++; continue; }
    if (map.comision >= 0) { const f = parseNum(r[map.comision]); if (!Number.isNaN(f)) imp -= Math.abs(f); }
    if (map.impuesto >= 0) { const f = parseNum(r[map.impuesto]); if (!Number.isNaN(f)) imp -= Math.abs(f); }
    if (Math.abs(imp) < 0.005) { skipped++; continue; }
    if (map.invertir) imp = -imp;
    let c1 = String(r[map.concepto] ?? '').replace(/\s+/g, ' ').trim(); const c2 = map.concepto2 >= 0 ? String(r[map.concepto2] ?? '').replace(/\s+/g, ' ').trim() : '';
    let inv = false; let corto = '';
    const orig = [c1, c2].filter(Boolean).join(' · ') || 'Movimiento';
    if (map.perfil === 'tr') {
      const t = String(r[map.trTipo] ?? '').trim().toUpperCase(); const nom = String(r[map.trNombre] ?? '').trim();
      if (TR_TIPO[t] && !/^TRANSFER/.test(t)) corto = `${TR_TIPO[t]}${nom ? ` ${nom}` : ''}`;
      inv = t === 'BUY' || t === 'SELL';
    }
    const saldo = map.saldo >= 0 ? parseNum(r[map.saldo]) : NaN;
    // el concepto se queda tal cual lo da el banco; «corto» es la versión limpia, que se usa para proponer y que puedes elegir
    out.push({ fecha, importe: round2(imp), concepto: orig, corto: corto || limpiarConcepto(orig), ...(inv ? { inv: true } : {}), ...(Number.isNaN(saldo) ? {} : { saldo: round2(saldo) }) });
  }
  return { rows: out, skipped };
}

// ficheros: texto con la codificación correcta, o Excel con SheetJS
let xlsxLib = null;
export const loadXLSX = () => (xlsxLib ??= new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = () => res(window.XLSX); s.onerror = () => { xlsxLib = null; rej(new Error('No se pudo cargar el lector de Excel (¿sin conexión?)')); }; document.head.appendChild(s); }));
export async function readFile(file) {
  const buf = await file.arrayBuffer(); const b = new Uint8Array(buf.slice(0, 8));
  const isZip = b[0] === 0x50 && b[1] === 0x4b; const isOle = b[0] === 0xd0 && b[1] === 0xcf;
  if (isZip || isOle || /\.(xlsx|xls|ods)$/i.test(file.name)) {
    let text = null;
    if (!isZip && !isOle) { try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); } }
    if (text && !/<table/i.test(text)) return { kind: 'text', text }; // un «.xls» que en realidad es CSV
    if (text && typeof DOMParser !== 'undefined') { // un «.xls» que en realidad es una página web (Openbank y otros): se lee la tabla directamente
      const doc = new DOMParser().parseFromString(text, 'text/html');
      const table = [...doc.querySelectorAll('tr')].filter((tr) => !tr.querySelector('tr')).map((tr) => [...tr.children].filter((c) => /^(TD|TH)$/.test(c.tagName)).map((c) => c.textContent.replace(/\s+/g, ' ').trim()));
      if (table.length) return { kind: 'table', table };
    }
    const XLSX = await loadXLSX();
    const wb = XLSX.read(text ?? buf, { type: text ? 'string' : 'array', cellDates: true });
    const sheets = wb.SheetNames.map((n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }));
    return { kind: 'table', table: sheets.sort((x, y) => y.length - x.length)[0] || [] };
  }
  let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
  return { kind: 'text', text };
}

// =====================================================================
// 2. Clasificación: aprende de lo que ya tienes apuntado
// =====================================================================
const STOP = new Set('compra compras pago pagos tarjeta tarj transferencia transf trf recibo recibos fecha visa card debit debito credito con en de del la el los las al por para operacion oper num ref sepa mastercard contactless apple google pay eur es sl sa slu sau payment to from www com the and cargo abono adeudo emitida recibida inmediata favor'.split(' '));
const normTxt = (s) => String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
export const claveConcepto = (s) => normTxt(s).replace(/[^a-z ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).slice(0, 3).join(' ');
const KW = [
  [/gasolin|gasoil|repsol|cepsa|galp|plenergy|petroenergy|plenoil|ballenoil|exoil|autoil|petronor|\bshell\b|\bbp\b|renfe|ferrocarril|\bfgv\b|metro|parking|peaje|itv|taller|cabify|uber|bolt|taxi|emt\b|bus/, '601'],
  [/vuelo|hotel|booking|airbnb|ryanair|vueling|iberia|wizz|easyjet|billete|europcar|hertz|sixt|avis\b/, '605'],
  [/regalo|floris|flores/, '606'],
  [/farmac|fisio|dentist|clinica|peluquer|optica|gimnas|decathlon|protein/, '602'],
  [/libreria|udemy|curso|amazon kindle|casa del libro|fnac/, '607'],
  [/mercadona|lidl|carrefour|aldi|consum|\bdia\b|eroski|alcampo|hipercor|supermercado|primaprix|ikea|leroy|bricomart|penny|kaufland|selgros|alimerka|charter|\bspar\b|ahorramas|bonpreu|masymas|pepco|action\b/, '600'],
  [/restaurante|bar\b|cafe|coffee|cafeteria|glovo|just eat|uber eats|burger|mcdonald|kfc|telepizza|pizza|montaditos|heladeria|cerveceria|sidreria|tapas|cine|entradas/, '603'],
  [/netflix|spotify|hbo|disney|icloud|apple\.com|openai|chatgpt|claude|anthropic|digi|movistar|vodafone|orange|jazztel|google storage/, '629'],
];
const KW_ING = [[/nomina|salario|payroll/, '700'], [/devolucion hacienda|aeat/, '778'], [/intereses|interest|dividendo|dividend/, '769']];

// Reglas de importación tuyas (Config `reglas_imp`, una por línea: «texto<TAB>cuenta»). Mandan sobre lo aprendido del historial.
export const reglasImp = (L) => String(L.config.reglas_imp || '').split('\n').map((x) => x.split('\t')).filter((x) => x[0] && x[1]).map(([txt, cuenta]) => ({ txt, cuenta }));
export const reglasTxt = (list) => list.map((r) => `${r.txt.replace(/[\t\n]/g, ' ').trim()}\t${r.cuenta}`).join('\n');
// lo que ha aprendido solo: concepto → cuenta más usada (para enseñarlo en Ajustes)
export function aprendido(L) {
  const idx = buildIndex(L);
  return Object.entries(idx.full).map(([k, m]) => ({ clave: k, cuenta: top(m), veces: Object.values(m).reduce((a, b) => a + b, 0), dudas: Object.keys(m).length > 1 })).filter((x) => x.clave && x.veces >= 2).sort((a, b) => b.veces - a.veces);
}
function buildIndex(L) {
  const full = {}; const first = {};
  const add = (map, k, code) => { if (!k) return; (map[k] ??= {}); map[k][code] = (map[k][code] || 0) + 1; };
  for (const r of L.activeRows) {
    if (['apertura', 'ajuste', 'amortizacion'].includes(r.clase)) continue;
    const td = kindOf(L.byCode[r.debe] || {}); const th = kindOf(L.byCode[r.haber] || {});
    const money = (k, c) => k === 'dinero' || k === 'deuda' || c === '119';
    let other = null;
    if (money(th, r.haber) && r.debe !== r.haber) other = r.debe; else if (money(td, r.debe)) other = r.haber;
    if (!other || other === '119') continue;
    const k = claveConcepto(r.concepto); add(full, k, other); add(first, k.split(' ')[0], other);
  }
  return { full, first };
}
const top = (m) => (m ? Object.entries(m).sort((a, b) => b[1] - a[1])[0][0] : '');

// ¿qué cuentas tienen sentido como contrapartida según el signo?
function encaja(L, code, importe, banco) {
  const c = L.byCode[code]; if (!c || code === banco) return false;
  const k = kindOf(c);
  if (k === 'dinero' || k === 'deuda') return true;
  if (importe < 0) return k === 'gasto';
  return k === 'ingreso' || k === 'gasto'; // un abono en una categoría de gasto es una devolución
}
function sugerir(L, idx, row, banco) {
  const k = claveConcepto(row.concepto); const t = normTxt(row.concepto);
  const ok = (code) => code && encaja(L, code, row.importe, banco) && C.isUsable(L.byCode[code]);
  for (const r of reglasImp(L)) if (t.includes(normTxt(r.txt)) && L.byCode[r.cuenta] && r.cuenta !== banco) return [r.cuenta, 'regla'];
  let code = top(idx.full[k]); if (ok(code)) return [code, 'historial'];
  const f = k.split(' ')[0]; code = f.length >= 4 ? top(idx.first[f]) : ''; if (ok(code)) return [code, 'historial'];
  // ¿menciona otra cuenta tuya? (traspaso). Vale el nombre entero o, si comparte banco con esta, la palabra que la distingue
  // (en un extracto de Revolut, «A EUR Coche» es «Revolut Coche»)
  const propias = L.cuentas.filter((c) => ['dinero', 'deuda'].includes(kindOf(c)) && c.codigo !== banco && C.isUsable(c));
  const pal = (x) => normTxt(x).split(/[^a-z0-9]+/).filter(Boolean);
  const delBanco = new Set(pal(L.nombre(banco)));
  const palabrasTxt = ` ${pal(row.concepto).join(' ')} `; const tieneP = (w) => palabrasTxt.includes(` ${w} `) && !new RegExp(`${w}-`).test(t);
  const men = propias.filter((c) => {
    const n = normTxt(c.nombre); if (n.length >= 4 && t.includes(n)) return true;
    const dist = pal(c.nombre).filter((w) => !delBanco.has(w) && w.length >= 3 && !['cuenta', 'ahorro', 'eur'].includes(w));
    return dist.length > 0 && dist.length < pal(c.nombre).length && dist.every(tieneP);
  });
  if (men.length === 1) return [men[0].codigo, 'cuenta'];
  // compra o venta de valores (Trade Republic): va a tu cuenta de inversión de ese mismo bróker
  if (row.inv) {
    const invs = L.cuentas.filter((c) => L.isInv(c.codigo) && c.codigo !== banco && C.isUsable(c));
    const mismo = invs.filter((c) => pal(c.nombre).some((w) => w.length >= 4 && delBanco.has(w)));
    const elegida = mismo[0] || (invs.length === 1 ? invs[0] : null); if (elegida) return [elegida.codigo, 'cuenta'];
  }
  for (const [re, cd] of row.importe < 0 ? KW : KW_ING) if (re.test(t) && ok(cd)) return [cd, 'palabras'];
  return ['', ''];
}

// ¿qué hay ya apuntado? Conciliación movimiento a movimiento contra lo que tienes en esa cuenta.
//  · «cuadra»: mismo importe (al céntimo) y fecha a ±3 días → se enlaza solo.
//  · «revisar»: hay parecidos (importe a ±15 % o ±3 €, fecha a ±10 días) → eliges tú.
//  · «nuevo»: no hay nada parecido → se crea con la categoría que elijas.
//  · «hecho»: ya conciliado en una importación anterior (columna `conciliado` o `origen` ext:).
// Lo apuntado en Financito en esas fechas que no aparece en el banco sale aparte («solo en Financito»).
const ddias = (a, b) => Math.round((new Date(`${a}T12:00:00`) - new Date(`${b}T12:00:00`)) / 864e5);
const hash = (s) => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const signoEn = (r, banco) => (r.debe === banco ? r.importe : -r.importe);
// `conciliado` guarda «banco:hash» por cada extracto con el que se ha enlazado (separados por espacios): un traspaso
// entre dos cuentas tuyas se concilia una vez con cada extracto. Un hash sin banco (versiones anteriores) vale para todas.
export const tokensConc = (r) => String(r.conciliado || '').split(/\s+/).filter(Boolean);
const concPara = (r, banco) => tokensConc(r).some((t) => !t.includes(':') || t.startsWith(`${banco}:`));
export function conciliar(L, banco, rows) {
  const hechos = new Set();
  for (const r of L.activeRows) { for (const t of tokensConc(r)) hechos.add(t.split(':').pop()); if (String(r.origen).startsWith('ext:')) hechos.add(String(r.origen).slice(4)); }
  const vivos = rows.filter((r) => !r.previo);
  const fs = vivos.map((r) => r.fecha).sort(); const ini = fs[0] || ''; const fin = fs[fs.length - 1] || '';
  const pool = L.activeRows.filter((r) => (r.debe === banco || r.haber === banco) && !['apertura'].includes(r.clase) && !concPara(r, banco) && !(String(r.origen).startsWith('ext:') && !r.conciliado)
    && (!ini || (r.fecha >= addDaysISO(ini, -10) && r.fecha <= addDaysISO(fin, 10))));
  const usados = new Set();
  for (const row of rows) {
    row.cands = []; row.dec = null;
    if (row.previo) { row.estado = 'previo'; continue; }
    if (hechos.has(row.hash)) { row.estado = 'hecho'; continue; }
    const exacto = pool.find((p) => !usados.has(p.id) && Math.abs(signoEn(p, banco) - row.importe) < 0.005 && Math.abs(ddias(p.fecha, row.fecha)) <= 3);
    if (exacto) { usados.add(exacto.id); row.estado = 'cuadra'; row.dec = { tipo: 'match', id: exacto.id, ajustar: exacto.fecha !== row.fecha }; continue; }
    row.estado = 'pend';
  }
  // parecidos (después de los exactos, para no robarles el candidato)
  for (const row of rows.filter((r) => r.estado === 'pend')) {
    const tol = Math.max(3, Math.abs(row.importe) * 0.15);
    row.cands = pool.filter((p) => !usados.has(p.id) && Math.sign(signoEn(p, banco)) === Math.sign(row.importe) && Math.abs(signoEn(p, banco) - row.importe) <= tol && Math.abs(ddias(p.fecha, row.fecha)) <= 10)
      .map((p) => ({ r: p, dImp: round2(Math.abs(signoEn(p, banco)) - Math.abs(row.importe)), dDias: ddias(p.fecha, row.fecha) }))
      .sort((a, b) => Math.abs(a.dImp) / Math.max(1, Math.abs(row.importe)) + Math.abs(a.dDias) / 30 - (Math.abs(b.dImp) / Math.max(1, Math.abs(row.importe)) + Math.abs(b.dDias) / 30)).slice(0, 4);
    row.estado = row.cands.length ? 'revisar' : 'nuevo';
  }
  // todo lo de esas fechas; en pantalla se quita lo que esté enlazado en cada momento (así, si deshaces un enlace, vuelve a salir)
  const soloFin = pool.filter((p) => p.fecha >= ini && p.fecha <= fin).map((r) => ({ r, borrar: false }));
  return { soloFin, ini, fin };
}
const addDaysISO = (iso, k) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + k); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function prepararFilas(L, banco, base) {
  const idx = buildIndex(L); const seen = {};
  const rows = base.filter((r) => r.fecha).map((r, i) => {
    const k = `${banco}|${r.fecha}|${r.importe}|${claveConcepto(r.concepto)}`; seen[k] = (seen[k] || 0) + 1;
    const h = hash(`${k}|${seen[k]}`);
    const corto = r.corto || limpiarConcepto(r.concepto);
    const row = { i, ...r, orig: r.concepto, corto, hash: h, origen: `ext:${h}`, cat: '', src: '', imp: false, previo: !!L.inicio && r.fecha < L.inicio };
    [row.cat, row.src] = sugerir(L, idx, { ...row, concepto: `${corto} · ${r.concepto}` }, banco);
    return row;
  });
  return rows.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.i - b.i);
}

// lo que se escribe al aplicar: enlaces (con o sin ajuste), nuevos y borrados de «solo en Financito»
export function planConciliacion(L, banco, rows, soloFin) {
  const upd = []; const add = []; const byId = new Map(L.rows.map((r) => [String(r.id), r]));
  for (const row of rows) {
    const d = row.dec; if (!d) continue;
    if (d.tipo === 'match') {
      const r = byId.get(String(d.id)); if (!r) continue;
      const auto = /^(rec|pres):/.test(String(r.origen));
      upd.push({ ...r, conciliado: [...tokensConc(r), `${banco}:${row.hash}`].join(' '), ...(auto ? { confirmado: 1 } : {}), ...(d.ajustar ? { importe: round2(Math.abs(row.importe)), fecha: row.fecha } : {}) });
    } else if (d.tipo === 'nuevo' && row.cat) {
      const k = kindOf(L.byCode[row.cat] || {}); const out = row.importe < 0;
      const [debe, haber] = out ? [row.cat, banco] : [banco, row.cat];
      const clase = k === 'gasto' ? (row.imp ? 'imprevisto' : 'corriente') : k === 'ingreso' ? 'ingreso' : 'traspaso';
      add.push({ id: uid(), asiento: uid(), fecha: row.fecha, concepto: row.concepto.slice(0, 120), debe, haber, importe: round2(Math.abs(row.importe)), clase, origen: row.origen, notas: '', creado: todayISO(), borrado: '', confirmado: '', conciliado: `${banco}:${row.hash}` });
    }
  }
  const enlazados = new Set(rows.filter((r) => r.dec?.tipo === 'match').map((r) => String(r.dec.id)));
  for (const s of soloFin) if (s.borrar && !enlazados.has(String(s.r.id))) upd.push({ ...byId.get(String(s.r.id)), borrado: 1 });
  return { upd, add };
}

// =====================================================================
// 3. Asistente con Claude: prompt + revisión del JSON que devuelve
// =====================================================================
export function promptClaude(L) {
  const kinds = { dinero: 'banco o inversión', deuda: 'deuda', bien: 'bien', gasto: 'gasto', ingreso: 'ingreso' };
  const plan = L.cuentas.filter((c) => kinds[kindOf(c)] && C.isUsable(c)).map((c) => `${c.codigo}  ${c.nombre}  (${kinds[kindOf(c)]}${c.grupo ? ` · ${c.grupo}` : ''})`).join('\n');
  return `Quiero pasar mis gastos e ingresos a Financito, una app de contabilidad personal de doble partida. Te adjunto cómo los llevo ahora (capturas, Excel, Google Sheets o notas). Conviértelos al formato de importación de Financito.

Devuélveme un único bloque \`\`\`json con esta forma:
{
  "Cuentas": [ { "codigo": "608", "nombre": "Mascotas", "tipo": "gasto", "grupo": "Gastos variables", "activa": 1 } ],
  "Diario": [ { "fecha": "2026-03-14", "concepto": "Mercadona", "debe": "600", "haber": "5721", "importe": 42.5, "clase": "corriente" } ]
}

Reglas:
- Cada movimiento tiene dos cuentas: "debe" es a dónde va el dinero y "haber" de dónde sale.
  · Gasto: debe = categoría de gasto (6xx), haber = banco con el que se pagó.
  · Ingreso: debe = banco donde entra, haber = tipo de ingreso (7xx).
  · Traspaso entre mis cuentas (incluido meter dinero en inversiones): debe = la que recibe, haber = la que envía, clase "traspaso".
  · Si no se sabe con qué banco se pagó, usa "119" (Histórico sin cuenta).
- "importe" siempre positivo y con punto decimal. "fecha" en formato AAAA-MM-DD; si solo hay mes, usa el último día del mes.
- "clase": "corriente" (gasto normal), "imprevisto" (gasto grande y excepcional), "ingreso" o "traspaso".
- Usa los códigos de mi plan de cuentas (abajo). Si falta una categoría o un banco, créalo en "Cuentas" con un código libre del mismo grupo (gastos 6xx, ingresos 7xx, bancos 57xx) y tipo "gasto", "ingreso" o "activo". Omite "Cuentas" si no hace falta ninguna.
- Si son totales mensuales y no movimientos sueltos, crea un movimiento por categoría y mes.
- No inventes nada: lo que no se lea bien o sea ambiguo déjalo fuera y, después del JSON, dame una lista con lo que has dejado fuera y por qué.
- Si son muchos movimientos y no caben en una respuesta, divídelos en varias partes (cada una con su bloque JSON completo) y dime cuántas hay.${L.inicio ? `
- Mis saldos empiezan el ${L.inicio}: lo anterior solo cuenta para las estadísticas, así que antes de esa fecha usa "119" como banco si no estás seguro.` : ''}

Mi plan de cuentas:
${plan}`;
}

export function extraerJSON(text) {
  const t = String(text || '').trim();
  const fence = [...t.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1]);
  const cands = fence.length ? fence : [t.slice(Math.min(...['{', '['].map((c) => (t.indexOf(c) < 0 ? Infinity : t.indexOf(c)))), Math.max(t.lastIndexOf('}'), t.lastIndexOf(']')) + 1)];
  const out = { Cuentas: [], Diario: [], Activos: [], Inversiones: [], Recurrentes: [], Config: {} };
  let ok = 0;
  for (const c of cands) {
    let d; try { d = JSON.parse(c); } catch { continue; }
    ok++;
    if (Array.isArray(d)) { out.Diario.push(...d); continue; }
    for (const k of ['Cuentas', 'Diario', 'Activos', 'Inversiones', 'Recurrentes']) if (Array.isArray(d[k])) out[k].push(...d[k]);
    if (d.Config && typeof d.Config === 'object') Object.assign(out.Config, d.Config);
  }
  if (!ok) throw new Error('No encuentro un JSON válido en lo que has pegado. Copia la respuesta de Claude entera, con el bloque ```json.');
  return out;
}

export function planImport(L, data) {
  const nuevas = (data.Cuentas || []).map((c) => ({ activa: 1, orden: L.cuentas.length + 1, ...c, codigo: String(c.codigo) })).filter((c) => c.codigo && c.nombre && !L.byCode[c.codigo]);
  const codes = new Set([...Object.keys(L.byCode), ...nuevas.map((c) => c.codigo)]);
  const ids = new Set(L.rows.map((r) => String(r.id)));
  const firma = (r) => `${r.fecha}|${r.debe}|${r.haber}|${round2(r.importe)}`;
  const existentes = new Set(L.activeRows.map(firma));
  const errores = []; const repes = []; const diario = [];
  for (const [i, r0] of (data.Diario || []).entries()) {
    let r = { ...r0, debe: String(r0.debe ?? '').trim(), haber: String(r0.haber ?? '').trim(), fecha: normDate(parseDate(r0.fecha) || r0.fecha), importe: round2(typeof r0.importe === 'number' ? r0.importe : parseNum(r0.importe)) };
    if (r.importe < 0) r = { ...r, debe: r.haber, haber: r.debe, importe: -r.importe };
    const why = !/^\d{4}-\d{2}-\d{2}$/.test(r.fecha) ? 'fecha no válida' : !(r.importe > 0) ? 'importe no válido' : !codes.has(r.debe) ? `no existe la cuenta ${r.debe || '(vacía)'}` : !codes.has(r.haber) ? `no existe la cuenta ${r.haber || '(vacía)'}` : r.debe === r.haber ? 'las dos cuentas son la misma' : '';
    if (why) { errores.push({ n: i + 1, r, why }); continue; }
    if ((r.id && ids.has(String(r.id))) || existentes.has(firma(r))) { repes.push(r); continue; }
    existentes.add(firma(r));
    diario.push({ id: r.id || uid(), asiento: r.asiento || uid(), concepto: String(r.concepto || '').slice(0, 120) || 'Movimiento', clase: r.clase || 'corriente', origen: r.origen || 'importado', notas: r.notas || '', creado: todayISO(), borrado: '', fecha: r.fecha, debe: r.debe, haber: r.haber, importe: r.importe });
  }
  const byId = (t) => new Map((L.db[t] || []).map((x) => [String(x.id), x]));
  const actIds = byId('Activos'); const invIds = byId('Inversiones'); const recIds = byId('Recurrentes');
  return {
    cuentas: nuevas, diario, errores, repes,
    activos: (data.Activos || []).filter((x) => !actIds.has(String(x.id))).map((x) => ({ id: uid(), ...x })),
    inversiones: (data.Inversiones || []).filter((x) => !invIds.has(String(x.id))).map((x) => ({ id: uid(), ...x })),
    recUpd: (data.Recurrentes || []).filter((x) => x.id && recIds.has(String(x.id))).map((x) => ({ ...recIds.get(String(x.id)), ...x })),
    recNew: (data.Recurrentes || []).filter((x) => !x.id || !recIds.has(String(x.id))).map((x) => ({ id: uid(), ...x })),
    config: Object.entries(data.Config || {}),
  };
}
async function ejecutarPlan(p) {
  const { S } = C;
  if (p.cuentas.length) await S.store.add('Cuentas', p.cuentas);
  for (let i = 0; i < p.diario.length; i += 400) await S.store.add('Diario', p.diario.slice(i, i + 400));
  if (p.activos.length) await S.store.add('Activos', p.activos);
  if (p.inversiones.length) await S.store.add('Inversiones', p.inversiones);
  if (p.recUpd.length) await S.store.update('Recurrentes', p.recUpd);
  if (p.recNew.length) await S.store.add('Recurrentes', p.recNew);
  for (const [k, v] of p.config) await C.setConfig(k, v);
}

// =====================================================================
// 4. Interfaz (ruta #/importar)
// =====================================================================
const st = () => (C.S.imp ??= { tab: 'extracto', step: 'inicio', filtro: 'pend' });
export function abrirImportar(tab = 'extracto', extra = {}) { C.S.imp = { tab, step: 'inicio', filtro: 'pend', ...extra }; if (location.hash === '#/importar') C.render(); else location.hash = '#/importar'; }

export function viewImportar() {
  const s = st(); const { esc } = C;
  C.view().innerHTML = `<div class="seg imp-tabs" style="margin-bottom:12px"><button data-tab="extracto" class="${s.tab === 'extracto' ? 'on' : ''}">🏦 Extracto del banco</button><button data-tab="claude" class="${s.tab === 'claude' ? 'on' : ''}">✨ Con ayuda de Claude</button></div><div id="impx"></div>`;
  C.$$('[data-tab]').forEach((b) => { b.onclick = () => { if (b.dataset.tab !== s.tab) { C.S.imp = { tab: b.dataset.tab, step: 'inicio', filtro: 'pend' }; viewImportar(); } }; });
  (s.tab === 'claude' ? pasoClaude : pasoExtracto)(C.$('#impx'), esc);
}

// ---------- extracto ----------
function empezarConciliar(L, base) {
  const s = st(); s.rows = prepararFilas(L, s.banco, base); Object.assign(s, conciliar(L, s.banco, s.rows)); s.vista = 'uno'; s.foco = undefined; s.ajustar = true; s.step = 'clasificar'; viewImportar();
}
function pasoExtracto(box, esc) {
  const s = st(); const L = C.S.libro;
  if (s.step === 'mapa') return pasoMapa(box, esc);
  if (s.step === 'clasificar') return pasoClasificar(box, esc);
  if (s.step === 'hecho') {
    const sf = s.saldoFinal;
    box.innerHTML = `<div class="card center"><div style="font-size:40px">✅</div><h2 style="margin:6px 0">Extracto conciliado</h2><p class="muted small">En ${esc(L.nombre(s.banco))}: ${esc(s.hechoTxt || '')}. Lo que dejaste sin decidir no se ha tocado.</p>
      ${sf ? `<p class="small">Para dejar ${esc(L.nombre(s.banco))} cuadrada, haz un cierre con el saldo del banco (${eur(sf.saldo)} el ${esc(C.shortDate(sf.fecha))}).</p><button class="btn primary block" id="gocz" style="margin-bottom:8px">Hacer el cierre con ese saldo</button>` : ''}
      <div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap"><a class="btn" href="#/diario" id="verimp">Ver movimientos</a><button class="btn" id="gorevi">🩺 Revisar errores</button><button class="btn" id="otro">Importar otro extracto</button></div></div>`;
    C.$('#gorevi').onclick = () => { location.hash = '#/revision'; };
    C.$('#gocz')?.addEventListener('click', () => { C.S.informe = 'cuadre'; C.S.cuadreFecha = sf.fecha; C.S.cuadreVals = { [s.banco]: String(sf.saldo).replace('.', ',') }; location.hash = '#/informes'; });
    C.$('#verimp').onclick = () => { C.S.diario = { ...C.S.diario, cuenta: s.banco, mes: '', q: '' }; };
    C.$('#otro').onclick = () => abrirImportar('extracto', { banco: s.banco });
    return;
  }
  const bancos = L.cuentas.filter((c) => ['dinero', 'deuda'].includes(kindOf(c)) && C.isUsable(c));
  s.banco ??= L.principal && L.byCode[L.principal] ? L.principal : bancos[0]?.codigo;
  const c = L.byCode[s.banco];
  box.innerHTML = `<div class="card"><h2 style="margin-top:0">Importar un extracto</h2>
      ${C.S.store.kind === 'prueba' ? '' : '<p class="small" style="margin-top:0">🧪 ¿Primera vez con este banco? Prueba antes en <a href="#" id="goprueba">modo pruebas</a>: una copia de tus datos donde nada llega a tu hoja hasta que lo confirmes.</p>'}
      <p class="small muted" style="margin-top:0">Descarga los movimientos desde la web o la app de tu banco y súbelos aquí. No pisa lo que apuntas a mano: cada movimiento del banco se compara con lo que ya tienes en esa cuenta. Lo que cuadra al céntimo se enlaza solo; si hay algo parecido (otro importe o unos días de diferencia) te lo enseño para que decidas si es ese; y lo que no está, lo añades con su categoría. Nada se guarda hasta que pulses «Aplicar».</p>
      <div class="field"><label class="lbl">¿De qué cuenta es el extracto?</label><button type="button" class="picker" id="ibanco"><span class="pk-ic">${C.emojiFor(c)}</span><span class="pk-txt"><span class="pk-name">${esc(c?.nombre || 'Elegir…')}</span><span class="pk-sub">${esc(c ? displayGroup(c) : '')}</span></span><span class="pk-caret">›</span></button></div>
      <label class="btn primary block" for="ifile">Elegir archivo del banco…</label><input type="file" id="ifile" hidden accept=".csv,.txt,.tsv,.xls,.xlsx,.ods,.n43,.aeb,.q43,.csb,.xml,.ofx,.qfx">
      <div id="ierr"></div></div>
    <details class="card" style="margin-top:12px"><summary>Qué formatos valen y cómo sacarlos</summary>
      <ul class="small" style="padding-left:18px;margin-bottom:0">
        <li><strong>Excel o CSV:</strong> lo que da casi cualquier banco con «Descargar movimientos» o «Exportar» (Openbank, Revolut, BBVA, CaixaBank, ING, Santander…). Si el archivo es raro, te dejo decir qué columna es cada cosa.</li>
        <li><strong>Norma 43</strong> (.n43, .txt, también llamado AEB 43 o CSB 43): el formato estándar de los bancos españoles, en la banca online de empresa o «exportar en formato Norma 43».</li>
        <li><strong>CAMT.053</strong> (.xml): el extracto europeo ISO 20022. SEPA en sí es para órdenes de pago; para extractos el estándar es este.</li>
        <li><strong>OFX / QFX:</strong> el formato de Money y Quicken, que dan algunos bancos y brokers.</li>
      </ul></details>`;
  C.$('#goprueba')?.addEventListener('click', (e) => { e.preventDefault(); C.entrarPrueba(); });
  C.$('#ibanco').onclick = () => C.openPicker({ title: 'Cuenta del extracto', selected: s.banco, filter: (x) => ['dinero', 'deuda'].includes(kindOf(x)), onPick: (code) => { s.banco = code; viewImportar(); } });
  C.$('#ifile').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const err = C.$('#ierr'); err.innerHTML = '<p class="small muted"><span class="spin"></span> Leyendo…</p>';
    try {
      const f = await readFile(file); s.file = file.name;
      if (f.kind === 'text') {
        const fmt = detectFormat(file.name, f.text);
        if (fmt !== 'csv') {
          const base = fmt === 'n43' ? parseN43(f.text) : fmt === 'camt' ? parseCAMT(f.text) : parseOFX(f.text);
          if (!base.length) throw new Error('El archivo no tiene movimientos que pueda leer.');
          s.formato = { n43: 'Norma 43', camt: 'CAMT.053', ofx: 'OFX' }[fmt];
          empezarConciliar(L, base); return;
        }
        s.table = parseCSV(f.text);
      } else s.table = f.table;
      if (s.table.length < 2) throw new Error('El archivo está vacío o no tiene filas.');
      s.formato = /\.xls|\.ods/i.test(file.name) ? 'Excel' : 'CSV';
      ({ map: s.map } = guessMapping(s.table)); s.step = 'mapa'; viewImportar();
    } catch (ex) { err.innerHTML = `<div class="banner warn" style="margin-top:10px">${esc(ex.message || ex)}</div>`; } finally { e.target.value = ''; }
  };
}

function pasoMapa(box, esc) {
  const s = st(); const L = C.S.libro; const m = s.map;
  const head = (s.table[m.header] || []).map((h, i) => String(h ?? '').trim() || `Columna ${i + 1}`);
  const ncol = Math.max(...s.table.slice(m.header, m.header + 20).map((r) => r.length));
  const cols = [...Array(ncol).keys()].map((i) => head[i] || `Columna ${i + 1}`);
  const sel = (key, label, opt = false) => `<div class="field"><label class="lbl" for="mp_${key}">${label}</label><select id="mp_${key}" data-map="${key}">${opt ? '<option value="-1">— ninguna —</option>' : ''}${cols.map((h, i) => `<option value="${i}" ${m[key] === i ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></div>`;
  const sep = m.importe < 0;
  const { rows, skipped } = rowsFromTable(s.table, m);
  box.innerHTML = `<div class="card"><h2 style="margin-top:0">¿Qué es cada columna?</h2>
    <p class="small muted" style="margin-top:0">${esc(s.file)} · ${esc(s.formato)}. Lo he adivinado yo; corrígelo si algo no cuadra con la vista previa de abajo.</p>
    <div class="field"><label class="lbl" for="mp_header">La cabecera está en la fila</label><select id="mp_header" data-map="header">${s.table.slice(0, 30).map((r, i) => `<option value="${i}" ${m.header === i ? 'selected' : ''}>${i + 1}: ${esc(r.slice(0, 4).map((x) => String(x ?? '')).join(' · ').slice(0, 60))}</option>`).join('')}</select></div>
    <div class="two">${sel('fecha', 'Fecha')}${sel('concepto', 'Concepto')}</div>
    <div class="seg mini" style="margin:4px 0 10px"><button type="button" data-sep="0" class="${sep ? '' : 'on'}">Un importe con signo</button><button type="button" data-sep="1" class="${sep ? 'on' : ''}">Cargo y abono aparte</button></div>
    ${sep ? `<div class="two">${sel('cargo', 'Cargos (lo que sale)', true)}${sel('abono', 'Abonos (lo que entra)', true)}</div>` : sel('importe', 'Importe')}
    <div class="two">${sel('concepto2', 'Más detalle (opcional)', true)}${sel('saldo', 'Saldo (opcional)', true)}</div>
    <div class="two">${sel('comision', 'Comisión (opcional)', true)}${sel('estado', 'Estado (opcional)', true)}</div>
    <div class="two">${sel('impuesto', 'Impuestos o retenciones (opcional)', true)}${sel('producto', 'Parte del extracto (opcional)', true)}</div>
    ${m.producto >= 0 ? (() => { const vals = [...new Set(s.table.slice(m.header + 1).map((r) => String(r[m.producto] ?? '').trim()).filter(Boolean))]; return `<div class="field"><label class="lbl" for="mp_pval">Este extracto mezcla varias partes de la cuenta (por ejemplo la cuenta y una hucha). ¿Cuál importas aquí?</label><select id="mp_pval">${vals.map((v) => `<option ${v === m.productoVal ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select><div class="small muted">Las demás las importas aparte, cada una en su cuenta de Financito.</div></div>`; })() : ''}
    <label class="check small"><input type="checkbox" id="mp_inv" ${m.invertir ? 'checked' : ''}> Los gastos vienen en positivo (darles la vuelta a los signos)</label>
    </div>
    <div class="card" style="margin-top:12px"><div class="row between"><h3 style="margin:0">Vista previa</h3><span class="small muted">${rows.length} movimiento${rows.length === 1 ? '' : 's'}${skipped ? ` · ${skipped} fila${skipped > 1 ? 's' : ''} ignorada${skipped > 1 ? 's' : ''}` : ''}</span></div>
      <table class="ci-t keep" style="margin-top:6px"><thead><tr><th>Fecha</th><th>Concepto</th><th class="n">Importe</th></tr></thead><tbody>${rows.slice(0, 6).map((r) => `<tr><td>${esc(C.shortDate(r.fecha))}</td><td>${esc(r.concepto)}</td><td class="n ${r.importe < 0 ? 'neg' : 'pos'}">${eur(r.importe)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No sale ningún movimiento con esta configuración.</td></tr>'}</tbody></table></div>
    <div class="row" style="gap:8px;margin-top:12px"><button class="btn" id="mpback">Atrás</button><button class="btn primary grow" id="mpok" ${rows.length ? '' : 'disabled'}>Seguir con ${rows.length} movimientos</button></div>`;
  C.$$('[data-map]', box).forEach((x) => { x.onchange = () => { m[x.dataset.map] = Number(x.value); if (x.dataset.map === 'producto' && m.producto >= 0) m.productoVal = String(s.table[m.header + 1]?.[m.producto] ?? '').trim(); pasoMapa(box, esc); }; });
  C.$$('[data-sep]', box).forEach((b) => { b.onclick = () => { if (b.dataset.sep === '1') { m.cargo = m.cargo >= 0 ? m.cargo : m.importe; m.abono = m.abono >= 0 ? m.abono : -1; m.importe = -1; } else { m.importe = m.importe >= 0 ? m.importe : Math.max(m.cargo, m.abono, 0); } pasoMapa(box, esc); }; });
  C.$('#mp_inv').onchange = (e) => { m.invertir = e.target.checked; pasoMapa(box, esc); };
  C.$('#mp_pval')?.addEventListener('change', (e) => { m.productoVal = e.target.value; pasoMapa(box, esc); });
  C.$('#mpback').onclick = () => { s.step = 'inicio'; viewImportar(); };
  C.$('#mpok').onclick = () => empezarConciliar(L, rows);
}

// ---------- conciliar (uno a uno) ----------
function saldoBanco(rows) {
  const con = rows.filter((r) => r.saldo !== undefined && r.saldo !== null && !Number.isNaN(r.saldo)); if (!con.length) return null;
  const max = con.reduce((m, r) => (r.fecha > m ? r.fecha : m), ''); const delDia = con.filter((r) => r.fecha === max);
  const byI = [...rows].sort((a, b) => a.i - b.i); const desc = byI[0].fecha >= byI[byI.length - 1].fecha; // ¿el extracto va de más nuevo a más viejo?
  const r = desc ? delDia.reduce((a, b) => (b.i < a.i ? b : a)) : delDia.reduce((a, b) => (b.i > a.i ? b : a));
  return { fecha: max, saldo: r.saldo };
}
function proyeccion(L, banco, rows, soloFin, f) {
  const byId = new Map(L.rows.map((r) => [String(r.id), r])); let b = L.balanceToDate(banco, f);
  const efecto = (fecha, v) => (fecha <= f ? v : 0);
  for (const row of rows) {
    const d = row.dec; if (!d) continue;
    if (d.tipo === 'match' && d.ajustar) { const r = byId.get(String(d.id)); if (r) b += efecto(row.fecha, row.importe) - efecto(r.fecha, signoEn(r, banco)); }
    if (d.tipo === 'nuevo' && row.cat) b += efecto(row.fecha, row.importe);
  }
  const enl = new Set(rows.filter((r) => r.dec?.tipo === 'match').map((r) => String(r.dec.id)));
  for (const s of soloFin) if (s.borrar && !enl.has(String(s.r.id))) b -= efecto(s.r.fecha, signoEn(s.r, banco));
  return round2(b);
}
const ESTADO = { cuadra: ['✓ Cuadra', 'ok'], revisar: ['Por decidir', 'warn'], nuevo: ['Nuevo', ''], hecho: ['Ya conciliado', ''], previo: ['Antes de tu apertura', ''] };
function pasoClasificar(box, esc) {
  const s = st(); const L = C.S.libro; const rows = s.rows; const banco = s.banco; const bn = L.nombre(banco);
  const pend = rows.filter((r) => ['revisar', 'nuevo'].includes(r.estado) && !r.dec);
  const enlazados = new Set(rows.filter((r) => r.dec?.tipo === 'match').map((r) => String(r.dec.id)));
  // tampoco sale lo que aún es candidato de un movimiento sin decidir (se ve en su tarjeta)
  for (const r of pend) for (const c of r.cands || []) enlazados.add(String(c.r.id));
  const soloVis = s.soloFin.map((x, j) => ({ ...x, j })).filter((x) => !enlazados.has(String(x.r.id)));
  const n = (f) => rows.filter(f).length;
  const cambios = n((r) => r.dec && (r.dec.tipo === 'nuevo' || r.dec.tipo === 'match')) + soloVis.filter((x) => x.borrar).length;
  const contrap = (r) => L.nombre(r.debe === banco ? r.haber : r.debe);
  const decTxt = (row) => {
    const d = row.dec; if (!d) return row.estado === 'hecho' ? 'ya conciliado antes' : row.estado === 'previo' ? 'fuera: antes de tu apertura' : row.cat && row.estado === 'nuevo' ? `sin decidir · propongo ${L.nombre(row.cat)}` : 'sin decidir';
    if (d.tipo === 'match') { const r = L.rows.find((x) => String(x.id) === String(d.id)); return `es «${r?.concepto || '?'}»${d.ajustar ? ' (se ajusta a lo del banco)' : ''}`; }
    if (d.tipo === 'nuevo') return `nuevo → ${L.nombre(row.cat)}${row.imp ? ' (imprevisto)' : ''}`;
    return 'ignorado';
  };
  const catBtn = (r) => { const c = L.byCode[r.cat]; return c ? `<button class="ix-cat" data-cat="${r.i}"><span>${C.emojiFor(c)}</span> ${esc(c.nombre)}${r.src ? `<small>${{ regla: 'tu regla', historial: 'como otras veces', palabras: 'por el nombre', cuenta: 'traspaso', ia: `✨ ${r.motivo || 'lo propone la IA'}` }[r.src] || ''}</small>` : ''}</button>` : `<button class="ix-cat none" data-cat="${r.i}">${r.importe < 0 ? 'Elegir categoría…' : 'Elegir de dónde viene…'}</button>`; };
  const foco = s.foco !== undefined ? rows.find((r) => r.i === s.foco) : pend[0];
  const sb = saldoBanco(rows);
  const head = `<div class="ix-bar card"><div class="grow"><strong>${esc(bn)}</strong> <span class="small muted">· ${esc(s.file || '')}</span>
      <div class="small"><span class="pos">${n((r) => r.estado === 'cuadra')} cuadran</span> · <span class="${pend.length ? 'neg' : 'pos'}">${pend.length} por decidir</span> · ${n((r) => r.estado === 'hecho')} ya conciliados${soloVis.length ? ` · ${soloVis.length} solo en Financito` : ''}</div></div>
      <button class="btn primary" id="czgo">Aplicar${cambios ? ` (${cambios})` : ''}</button></div>
    <div class="seg mini" style="margin:10px 0"><button data-vista="uno" class="${s.vista !== 'lista' ? 'on' : ''}">Uno a uno</button><button data-vista="lista" class="${s.vista === 'lista' ? 'on' : ''}">Ver todos</button></div>`;
  let body = '';
  if (s.vista === 'lista') {
    body = `<div class="card ix-list">${rows.map((r) => `<div class="ix-row ${r.dec || r.estado === 'cuadra' ? '' : 'off'}"><div class="ix-main"><div class="ix-top"><span class="ix-date">${esc(C.shortDate(r.fecha))}</span>${['revisar', 'nuevo', 'cuadra'].includes(r.estado) && r.dec?.tipo !== 'match' && r.dec?.tipo !== 'ignorar' ? `<input class="ix-con-in" data-con="${r.i}" value="${esc(r.concepto)}" aria-label="Concepto">${r.corto && r.corto !== r.concepto ? `<button class="iconbtn sm" data-corto="${r.i}" title="Acortar: «${esc(r.corto)}»">✂︎</button>` : ''}` : `<span class="ix-con">${esc(r.concepto)}</span>`}<span class="ix-amt ${r.importe < 0 ? 'neg' : 'pos'}">${eur(r.importe)}</span></div>
      <div class="ix-bot"><span class="chip ${ESTADO[r.estado]?.[1] || ''}">${ESTADO[r.estado]?.[0] || r.estado}</span><span class="small muted">${esc(decTxt(r))}</span>${['revisar', 'nuevo', 'cuadra'].includes(r.estado) ? `<button class="btn sm" data-foco="${r.i}">${r.dec ? 'Cambiar' : 'Decidir'}</button>` : ''}</div></div></div>`).join('')}</div>`;
  } else if (foco) {
    const k = pend.indexOf(foco);
    const amtCh = (c) => [Math.abs(c.dImp) >= 0.005 ? `<span class="chip">${c.dImp > 0 ? `${eur(c.dImp)} más` : `${eur(-c.dImp)} menos`}</span>` : '<span class="chip ok">mismo importe</span>', c.dDias ? `<span class="chip">${Math.abs(c.dDias)} día${Math.abs(c.dDias) > 1 ? 's' : ''} ${c.dDias < 0 ? 'antes' : 'después'}</span>` : '<span class="chip ok">mismo día</span>'].join('');
    const cands = foco.cands.filter((c) => !rows.some((o) => o !== foco && o.dec?.tipo === 'match' && String(o.dec.id) === String(c.r.id)));
    body = `<div class="card cz-card">
      <div class="small muted">${k >= 0 ? `Por decidir: ${k + 1} de ${pend.length}` : `Ya decidido: ${esc(decTxt(foco))}`}</div>
      <div class="cz-mov"><div><div class="small muted">En el banco · ${esc(C.shortDate(foco.fecha))}</div><strong>${esc(foco.concepto)}</strong></div><span class="ix-amt ${foco.importe < 0 ? 'neg' : 'pos'}">${eur(foco.importe)}</span></div>
      <div class="field" style="margin:10px 0 0"><label class="lbl" for="czcon">Concepto si lo añades como nuevo</label>
        <div class="row" style="gap:6px"><input id="czcon" class="grow" value="${esc(foco.concepto)}">${foco.corto && foco.corto !== foco.orig ? `<button class="btn sm" data-cz-corto title="«${esc(foco.corto)}»">✂︎ Acortar</button>` : ''}${foco.concepto !== foco.orig ? '<button class="btn sm" data-cz-orig>↺ Original</button>' : ''}</div></div>
      ${cands.length ? `<h4>¿Es alguno de estos que ya apuntaste en ${esc(bn)}?</h4>${cands.map((c) => `<div class="cz-cand"><div class="grow"><div class="t">${esc(c.r.concepto)}</div><div class="s">${esc(C.shortDate(c.r.fecha))} · ${esc(contrap(c.r))} · ${eur(signoEn(c.r, banco))}</div><div class="cz-chips">${amtCh(c)}</div></div><button class="btn sm primary" data-es="${esc(c.r.id)}">Es este</button></div>`).join('')}
        <label class="check small" style="margin:6px 0 2px"><input type="checkbox" id="czaj" ${s.ajustar !== false ? 'checked' : ''}> Al enlazarlo, dejarlo con el importe y la fecha del banco</label>`
        : `<p class="small muted">No hay nada parecido apuntado en ${esc(bn)} en esas fechas.</p>`}
      ${foco.estado === 'cuadra' && foco.dec?.tipo === 'match' ? `<p class="small">Se enlazó solo con «${esc(L.rows.find((x) => String(x.id) === String(foco.dec.id))?.concepto || '')}» (mismo importe).</p>` : ''}
      <h4>${cands.length ? 'Si no es ninguno, es nuevo' : 'Es nuevo'}</h4>
      <div class="ix-bot" style="padding-left:0">${catBtn(foco)}${foco.cat && kindOf(L.byCode[foco.cat] || {}) === 'gasto' && foco.importe < 0 ? `<button class="gchip sm ${foco.imp ? 'on' : ''}" data-imp="${foco.i}">${foco.imp ? '✓ ' : ''}Imprevisto</button>` : ''}<button class="btn sm primary" data-nuevo ${foco.cat ? '' : 'disabled'}>Añadir como nuevo</button></div>
      ${foco.cat && foco.src !== 'regla' ? '<button class="linkbtn small" data-regla style="margin-top:6px">📌 Recordar siempre esta categoría para este concepto</button>' : ''}
      <div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn sm" data-ign>No lo apuntes (ignorar)</button>${foco.dec ? '<button class="btn sm" data-undo>Deshacer decisión</button>' : ''}<span class="grow"></span>${k >= 0 && pend.length > 1 ? '<button class="btn sm" data-skip>Saltar ›</button>' : ''}</div></div>`;
  } else {
    body = `<div class="card center"><div style="font-size:32px">👌</div><strong>Todo decidido</strong><p class="small muted" style="margin-bottom:0">Revisa abajo lo que solo está en Financito y pulsa «Aplicar».</p></div>`;
  }
  const nuevosSug = rows.filter((r) => r.estado === 'nuevo' && !r.dec && r.cat);
  // lo que la app no ha sabido clasificar con seguridad (sin propuesta o solo «por el nombre»): se le puede pedir a la IA
  const paraIA = rows.filter((r) => r.estado === 'nuevo' && !r.dec && (!r.cat || r.src === 'palabras'));
  const fin = soloVis.length ? `<div class="card" style="margin-top:12px"><h3 style="margin-top:0">Apuntado en Financito, pero no está en el extracto</h3>
      <p class="small muted" style="margin-top:0">Del ${esc(C.shortDate(s.ini))} al ${esc(C.shortDate(s.fin))} en ${esc(bn)}. Puede ser un duplicado, algo que pagaste desde otra cuenta o que aún no ha pasado por el banco.</p>
      <ul class="list">${soloVis.map((x) => `<li><div class="grow"><div class="t">${esc(x.r.concepto)}</div><div class="s">${esc(C.shortDate(x.r.fecha))} · ${esc(contrap(x.r))}</div></div><span class="ix-amt ${signoEn(x.r, banco) < 0 ? 'neg' : 'pos'}">${eur(signoEn(x.r, banco))}</span><button class="btn sm ${x.borrar ? 'danger' : ''}" data-sf="${x.j}">${x.borrar ? 'Se borrará' : 'Se queda'}</button></li>`).join('')}</ul></div>` : '';
  let saldoHtml = '';
  if (sb) { const p = proyeccion(L, banco, rows, s.soloFin, sb.fecha); const d = round2(sb.saldo - p); saldoHtml = `<div class="card" style="margin-top:12px"><strong>Saldo</strong><p class="small" style="margin:6px 0 0">El banco dice <strong>${eur(sb.saldo)}</strong> el ${esc(C.shortDate(sb.fecha))}. Con lo que vas a aplicar, Financito dirá <strong>${eur(p)}</strong>: ${Math.abs(d) < 0.01 ? '<span class="pos">✓ cuadra</span>' : `<span class="neg">${d < 0 ? `sobran ${eur(-d)}` : `faltan ${eur(d)}`}</span> (lo que quede se corrige en el cierre de saldos)`}.</p></div>`; }
  box.innerHTML = `${head}${nuevosSug.length > 1 ? `<button class="btn sm" id="cznsug" style="margin-bottom:10px">Añadir los ${nuevosSug.length} nuevos que ya tienen categoría propuesta</button>` : ''}${paraIA.length && C.S.store.kind !== 'offline' ? `<button class="btn sm" id="czia" style="margin:0 0 10px 6px">✨ Que la IA proponga categoría para ${paraIA.length === 1 ? 'el que no sé' : `los ${paraIA.length} que no sé`}</button>` : ''}${s.iaNota ? `<div class="small muted" style="margin:-4px 2px 10px">${esc(s.iaNota)}</div>` : ''}${body}${fin}${saldoHtml}
    <div class="row" style="gap:8px;margin-top:12px"><button class="btn" id="ixback">Empezar de nuevo</button></div>`;

  const redo = () => pasoClasificar(box, esc);
  const next = () => { s.foco = undefined; redo(); };
  C.$$('[data-vista]', box).forEach((b) => { b.onclick = () => { s.vista = b.dataset.vista; s.foco = undefined; redo(); }; });
  C.$$('[data-foco]', box).forEach((b) => { b.onclick = () => { s.foco = Number(b.dataset.foco); s.vista = 'uno'; redo(); scrollTo(0, 0); }; });
  C.$('#czaj')?.addEventListener('change', (e) => { s.ajustar = e.target.checked; });
  C.$('#czcon')?.addEventListener('input', (e) => { foco.concepto = e.target.value; });
  C.$('[data-cz-corto]', box)?.addEventListener('click', () => { foco.concepto = foco.corto; s.foco = foco.i; redo(); });
  C.$('[data-cz-orig]', box)?.addEventListener('click', () => { foco.concepto = foco.orig; s.foco = foco.i; redo(); });
  C.$$('[data-con]', box).forEach((x) => { x.oninput = () => { const r = rows.find((o) => o.i === Number(x.dataset.con)); if (r) r.concepto = x.value; }; });
  C.$$('[data-corto]', box).forEach((b) => { b.onclick = () => { const r = rows.find((o) => o.i === Number(b.dataset.corto)); if (r) { r.concepto = r.corto; const inp = C.$(`[data-con="${r.i}"]`, box); if (inp) inp.value = r.corto; } }; });
  C.$$('[data-es]', box).forEach((b) => { b.onclick = () => { foco.dec = { tipo: 'match', id: b.dataset.es, ajustar: s.ajustar !== false }; next(); }; });
  C.$('[data-nuevo]', box)?.addEventListener('click', () => { foco.dec = { tipo: 'nuevo' }; next(); });
  C.$('[data-regla]', box)?.addEventListener('click', async () => {
    const txt = prompt(`Cuando el concepto del banco contenga este texto, proponer siempre «${L.nombre(foco.cat)}»:`, claveConcepto(foco.corto || foco.concepto) || foco.corto || foco.concepto);
    if (!txt || !txt.trim()) return;
    const list = reglasImp(L).filter((r) => normTxt(r.txt) !== normTxt(txt)); list.unshift({ txt: txt.trim(), cuenta: foco.cat });
    try {
      await C.setConfig('reglas_imp', reglasTxt(list)); await C.reload(); let n = 0;
      for (const o of rows) if (!o.dec && o.estado === 'nuevo' && normTxt(`${o.corto} ${o.orig}`).includes(normTxt(txt))) { o.cat = foco.cat; o.src = 'regla'; n++; }
      s.foco = foco.i; redo(); C.toast(`Regla guardada${n > 1 ? ` · aplicada a ${n} de este extracto` : ''}`);
    } catch (e) { C.fail(e); }
  });
  C.$('[data-ign]', box)?.addEventListener('click', () => { foco.dec = { tipo: 'ignorar' }; next(); });
  C.$('[data-undo]', box)?.addEventListener('click', () => { foco.dec = null; if (foco.estado === 'cuadra') foco.estado = foco.cands.length ? 'revisar' : 'nuevo'; s.foco = foco.i; redo(); });
  C.$('[data-skip]', box)?.addEventListener('click', () => { const k = pend.indexOf(foco); s.foco = pend[(k + 1) % pend.length].i; redo(); });
  C.$$('[data-imp]', box).forEach((b) => { b.onclick = () => { const r = rows.find((x) => x.i === Number(b.dataset.imp)); r.imp = !r.imp; s.foco = r.i; redo(); }; });
  C.$$('[data-sf]', box).forEach((b) => { b.onclick = () => { const x = s.soloFin[Number(b.dataset.sf)]; x.borrar = !x.borrar; redo(); }; });
  C.$('#czia')?.addEventListener('click', async (e) => {
    if (!iaClave()) { configIA(() => { C.render(); }); return; }
    const b = e.currentTarget; b.disabled = true; b.textContent = '✨ Pensando…';
    try {
      const r = await proponerCategorias(L, paraIA.map((x) => ({ i: x.i, fecha: x.fecha, importe: x.importe, concepto: x.corto && x.corto !== x.concepto ? `${x.corto} (${x.orig || x.concepto})` : x.concepto })), banco, { clave: iaClave(), modelo: iaModelo() });
      for (const p of r.propuestas) { const row = rows.find((x) => x.i === p.i); if (row && !row.dec) { row.cat = p.cuenta; row.src = 'ia'; row.motivo = p.motivo; } }
      s.iaNota = `La IA ha propuesto ${r.propuestas.length} de ${paraIA.length}. Son propuestas: revísalas antes de añadirlas. (${r.uso.entrada + r.uso.salida} tokens${costeTxt(iaModelo(), r.uso)})`;
      redo();
    } catch (err) { b.disabled = false; b.textContent = '✨ Reintentar'; C.toast(err.status ? err.message : 'No he podido conectar con la IA.', 4000); }
  });
  C.$('#cznsug')?.addEventListener('click', () => { for (const r of nuevosSug) r.dec = { tipo: 'nuevo' }; redo(); });
  C.$$('[data-cat]', box).forEach((b) => {
    b.onclick = () => {
      const r = rows.find((x) => x.i === Number(b.dataset.cat)); const out = r.importe < 0;
      C.openPicker({
        title: `${out ? '¿En qué se gastó' : '¿Qué es'} «${r.concepto.slice(0, 40)}»?`, selected: r.cat, createKind: out ? 'gasto' : 'ingreso',
        filter: (c) => c.codigo !== banco && (out ? (C.isGasto(c) || C.isPayer(c)) : (C.isIngreso(c) || C.isPayer(c) || C.isGasto(c) || c.codigo === '440')), // 440: te devuelven un gasto compartido
        onPick: (code) => {
          r.cat = code; r.src = ''; s.foco = r.i;
          const k2 = claveConcepto(r.corto || r.concepto); let extra = 0;
          if (k2) for (const o of rows) if (o !== r && !o.dec && o.estado === 'nuevo' && Math.sign(o.importe) === Math.sign(r.importe) && claveConcepto(o.corto || o.concepto) === k2) { o.cat = code; o.src = 'historial'; extra++; }
          redo(); if (extra) C.toast(`Propuesto también para ${extra} parecido${extra > 1 ? 's' : ''}`);
        },
      });
    };
  });
  C.$('#ixback').onclick = () => { if (confirm('¿Descartar este extracto y empezar de nuevo? No se ha guardado nada.')) abrirImportar('extracto', { banco }); };
  C.$('#czgo').onclick = async () => {
    const { upd, add } = planConciliacion(L, banco, rows, soloVis); // solo se borra lo que está a la vista
    const nAj = rows.filter((r) => r.dec?.tipo === 'match' && r.dec.ajustar).length; const nEn = rows.filter((r) => r.dec?.tipo === 'match').length; const nBo = soloVis.filter((x) => x.borrar).length;
    const quedan = rows.filter((r) => ['revisar', 'nuevo'].includes(r.estado) && !r.dec).length;
    if (!upd.length && !add.length) { C.toast('No hay nada que aplicar'); return; }
    if (!confirm(`Se aplicará en ${bn}:\n· ${nEn} enlazado${nEn === 1 ? '' : 's'} con lo que ya tenías${nAj ? ` (${nAj} ajustado${nAj === 1 ? '' : 's'} al importe/fecha del banco)` : ''}\n· ${add.length} nuevo${add.length === 1 ? '' : 's'}\n· ${nBo} borrado${nBo === 1 ? '' : 's'} de «solo en Financito»${quedan ? `\n\n${quedan} sin decidir se quedan como están (puedes volver a subir el extracto más tarde).` : ''}\n\n¿Seguir?`)) return;
    const btn = C.$('#czgo'); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
    try {
      if (upd.length) await C.S.store.update('Diario', upd);
      for (let i = 0; i < add.length; i += 400) await C.S.store.add('Diario', add.slice(i, i + 400));
      await C.reload();
      s.hecho = add.length; s.hechoTxt = `${nEn} enlazados, ${add.length} nuevos${nBo ? `, ${nBo} borrados` : ''}`; s.saldoFinal = sb; s.step = 'hecho'; s.rows = null; s.table = null; viewImportar();
    } catch (e) { C.fail(e); redo(); }
  };
}

// ---------- con Claude ----------
function pasoClaude(box, esc) {
  const s = st(); const L = C.S.libro;
  if (s.step === 'revisar') return revisarJSON(box, esc);
  if (s.step === 'hecho') {
    box.innerHTML = `<div class="card center"><div style="font-size:40px">✅</div><h2 style="margin:6px 0">Importado</h2><p class="muted small">${esc(s.hecho)}</p><div class="row" style="justify-content:center;gap:8px"><a class="btn" href="#/diario">Ver movimientos</a><button class="btn primary" id="otro">Importar otra parte</button></div></div>`;
    C.$('#otro').onclick = () => abrirImportar('claude', { step: 'inicio' }); return;
  }
  const prompt = promptClaude(L);
  box.innerHTML = `<div class="card"><h2 style="margin-top:0">Pásalo todo con Claude</h2>
      <p class="small muted" style="margin-top:0">Si llevas las cuentas en un Excel, en Google Sheets, en notas o en capturas de la app del banco, Claude lo convierte al formato de Financito. Tú solo revisas el resultado antes de importarlo.</p>
      <ol class="ix-steps">
        <li><strong>Copia estas instrucciones.</strong> Llevan tu plan de cuentas, así Claude usa tus categorías.
          <textarea readonly rows="6" class="ix-prompt" id="cprompt">${esc(prompt)}</textarea>
          <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary" id="ccopy">Copiar instrucciones</button><a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener">Abrir Claude ↗</a></div></li>
        <li><strong>En Claude, pega las instrucciones y adjunta tus archivos:</strong> capturas, Excel o CSV. Si está en Google Sheets, descárgalo como Excel (Archivo → Descargar) o conecta Google Drive en Claude.</li>
        <li><strong>Pega aquí la respuesta de Claude</strong> (entera, no hace falta limpiarla) o sube el .json:
          <textarea rows="5" id="cjson" placeholder="Pega aquí lo que te ha devuelto Claude…">${esc(s.text || '')}</textarea>
          <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary" id="crev">Revisar antes de importar</button><label class="btn" for="cfile">Subir .json</label><input type="file" id="cfile" accept=".json,application/json,.txt" hidden></div>
          <div id="cerr"></div></li>
      </ol></div>`;
  C.$('#ccopy').onclick = async () => { try { await navigator.clipboard.writeText(prompt); C.toast('Instrucciones copiadas'); } catch { C.$('#cprompt').select(); document.execCommand('copy'); C.toast('Instrucciones copiadas'); } };
  const revisar = (text) => {
    s.text = text;
    try { s.plan = planImport(L, extraerJSON(text)); s.step = 'revisar'; viewImportar(); } catch (e) { C.$('#cerr').innerHTML = `<div class="banner warn" style="margin-top:10px">${esc(e.message)}</div>`; }
  };
  C.$('#crev').onclick = () => revisar(C.$('#cjson').value);
  C.$('#cfile').onchange = async (e) => { const f = e.target.files[0]; if (f) revisar(await f.text()); e.target.value = ''; };
  if (s.autoText) { const t = s.autoText; s.autoText = null; revisar(t); }
}

function revisarJSON(box, esc) {
  const s = st(); const L = C.S.libro; const p = s.plan;
  const nombre = (code) => L.byCode[code]?.nombre || p.cuentas.find((c) => c.codigo === code)?.nombre || code;
  const partes = [p.diario.length && `${p.diario.length} movimiento${p.diario.length > 1 ? 's' : ''}`, p.cuentas.length && `${p.cuentas.length} cuenta${p.cuentas.length > 1 ? 's' : ''} nueva${p.cuentas.length > 1 ? 's' : ''}`, p.activos.length && `${p.activos.length} bien${p.activos.length > 1 ? 'es' : ''}`,
    (p.recUpd.length + p.recNew.length) && `${p.recUpd.length + p.recNew.length} automatizaci${p.recUpd.length + p.recNew.length > 1 ? 'ones' : 'ón'}`, p.inversiones.length && `${p.inversiones.length} inversi${p.inversiones.length > 1 ? 'ones' : 'ón'}`, p.config.length && 'ajustes'].filter(Boolean);
  const years = {}; p.diario.forEach((r) => { years[r.fecha.slice(0, 4)] = (years[r.fecha.slice(0, 4)] || 0) + 1; });
  box.innerHTML = `<div class="card"><h2 style="margin-top:0">Revisa antes de importar</h2>
      <p style="margin:0 0 6px">${partes.length ? `Se importará: <strong>${esc(partes.join(', '))}</strong>.` : 'No hay nada nuevo que importar.'}</p>
      ${Object.keys(years).length ? `<p class="small muted" style="margin:0">Movimientos por año: ${Object.entries(years).sort().map(([y, k]) => `${y}: ${k}`).join(' · ')}</p>` : ''}
      ${p.repes.length ? `<p class="small muted" style="margin:6px 0 0">${p.repes.length} ya estaban en tu libro (misma fecha, cuentas e importe): se saltan.</p>` : ''}
      ${p.errores.length ? `<div class="banner warn" style="margin-top:10px"><strong>${p.errores.length} con problemas, no se importan:</strong><ul class="small" style="margin:4px 0 0;padding-left:18px">${p.errores.slice(0, 8).map((e) => `<li>Fila ${e.n} (${esc(e.r.concepto || '')}): ${esc(e.why)}</li>`).join('')}${p.errores.length > 8 ? `<li>… y ${p.errores.length - 8} más</li>` : ''}</ul></div>` : ''}
    </div>
    ${p.cuentas.length ? `<div class="card" style="margin-top:12px"><h3 style="margin-top:0">Cuentas nuevas</h3><ul class="list">${p.cuentas.map((c) => `<li><div class="grow"><div class="t">${esc(c.nombre)}</div><div class="s">${esc(c.codigo)} · ${esc(c.tipo)}${c.grupo ? ` · ${esc(c.grupo)}` : ''}</div></div></li>`).join('')}</ul></div>` : ''}
    ${p.diario.length ? `<div class="card" style="margin-top:12px"><h3 style="margin-top:0">Movimientos${p.diario.length > 150 ? ' (los 150 primeros)' : ''}</h3><div class="tablewrap"><table class="ci-t keep"><thead><tr><th>Fecha</th><th>Concepto</th><th>Va a</th><th>Sale de</th><th class="n">Importe</th></tr></thead><tbody>
      ${p.diario.slice(0, 150).map((r) => `<tr><td style="white-space:nowrap">${esc(C.shortDate(r.fecha))}</td><td>${esc(r.concepto)}${r.clase === 'imprevisto' ? ' <span class="chip imprevisto">imprevisto</span>' : ''}</td><td>${esc(nombre(r.debe))}</td><td>${esc(nombre(r.haber))}</td><td class="n">${eur(r.importe)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
    <div class="row" style="gap:8px;margin-top:12px"><button class="btn" id="rback">Atrás</button><button class="btn primary grow" id="rgo" ${partes.length ? '' : 'disabled'}>Importar</button></div>`;
  C.$('#rback').onclick = () => { s.step = 'inicio'; viewImportar(); };
  C.$('#rgo').onclick = async () => {
    const btn = C.$('#rgo'); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
    try { await ejecutarPlan(p); await C.reload(); s.hecho = partes.join(', '); s.step = 'hecho'; s.text = ''; viewImportar(); } catch (e) { C.fail(e); btn.disabled = false; btn.textContent = 'Importar'; }
  };
}
