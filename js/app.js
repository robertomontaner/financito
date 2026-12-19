import { dictar } from './voz.js';
import { CONFIG } from './config.js';
import { auth, AuthError, ConflictError, SheetsStore, LocalStore, PruebaStore, OfflineStore, cacheDb, cola } from './store.js';
import { revisar, NIVEL } from './revision.js';
import { initCalc, viewCalc } from './calc.js';
import { initAyuda, viewAyuda } from './ayuda.js';
import { initIA, viewIA, interpretarApunte, iaClave, iaModelo, configIA, costeTxt, preverGastos } from './ia.js';
import {
  Libro, TABLES, AJ_REV, CLASES, uid, round2, num, truthy, todayISO, ym, addMonths, eur, fmt, MESES, mesLargo, normDate, cuadroPrestamo, participacion, pad, kindOf, KIND_LABEL, CTA, CTA_DEF, displayGroup, nextCode, lastDay, monthsBetween,
} from './model.js';
import { initImport, viewImportar, abrirImportar, loadXLSX, reglasImp, reglasTxt, aprendido, readFile, parseCSV } from './importar.js';
import { operacionesDeTabla, posiciones, cruzar, filaInversion, BROKERS } from './invext.js';

// ---------------- estado y utilidades de UI ----------------
const S = { store: null, libro: null, loading: false, mes: ym(todayISO()), year: Number(todayISO().slice(0, 4)), informe: 'pyg', periodo: 'mes', apuntar: 'gasto', diario: { q: '', mes: '', cuenta: '', n: 80 } };
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } } };
const view = () => $('#view');

function toast(msg, ms = 2400) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('act'); t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on', 'act'), ms);
}
// aviso con botón «Deshacer» durante unos segundos
function toastUndo(msg, undo, ms = 8000) {
  if (S.store?.kind === 'offline') { toast(`${msg} · sin conexión: se enviará al volver la red`, 4000); return; } // sin red no se puede deshacer
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span><button type="button">Deshacer</button>`; t.classList.add('on', 'act');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on', 'act'), ms);
  $('button', t).onclick = async () => { clearTimeout(toast._t); t.classList.remove('on', 'act'); try { await undo(); await reload(); render(); toast('Deshecho'); } catch (e) { fail(e); } };
}
function fail(e) {
  console.error(e);
  if (e instanceof AuthError) { renderReconnect(); return; }
  if (e instanceof ConflictError) { // no se ha guardado nada: se recarga para ver la versión buena
    reload().then(() => { closeModal(); render(); toast('Ese dato cambió en otro dispositivo. He recargado: revisa y repite el cambio.', 7000); }).catch((x) => toast(`Error: ${x.message || x}`, 5000));
    return;
  }
  toast(`Error: ${e.message || e}`, 5000);
}
const cls = (n) => (n < -0.004 ? 'neg' : n > 0.004 ? 'pos' : '');
const amountCls = (r, L) => {
  const td = L.tipo(r.debe); const th = L.tipo(r.haber);
  if (td === 'gasto') return 'neg';
  if (th === 'ingreso') return 'pos';
  return '';
};
const dayLabel = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

// opciones de cuentas para <select>, agrupadas
function accountOptions(filter = () => true, selected = '') {
  const L = S.libro; const groups = {};
  for (const c of L.cuentas) {
    if (!filter(c) || (c.activa === 0 || c.activa === '0') && c.codigo !== String(selected)) continue;
    (groups[displayGroup(c) || 'Otras'] ??= []).push(c);
  }
  return Object.entries(groups).map(([g, list]) => `<optgroup label="${esc(g)}">${list.map((c) => `<option value="${esc(c.codigo)}" ${String(selected) === c.codigo ? 'selected' : ''}>${esc(c.nombre)}${S.verCodigos ? ` · ${esc(c.codigo)}` : ''}</option>`).join('')}</optgroup>`).join('');
}

// ---------------- selector de cuentas amigable ----------------
const norm = (s) => String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const EMOJI_RULES = [
  [/s[uú]per|mercadona|lidl|casa|hogar/i, '🛒'], [/coche|transporte|gasolina|veh[ií]culo/i, '🚗'], [/salud|cuidado|fisio|farmacia/i, '💊'],
  [/ocio|social|cena|bar/i, '🎉'], [/compras|proyecto/i, '🛍️'], [/viaje/i, '✈️'], [/mam[aá]|familia/i, '👪'], [/seguro/i, '🛡️'],
  [/suscrip/i, '📺'], [/gimnasio|gym/i, '🏋️'], [/n[oó]mina|trabajo/i, '💼'], [/comisi/i, '🤝'], [/amazon|cheque|regalo/i, '🎁'],
  [/piso|vivienda/i, '🏠'], [/mobiliario|mueble/i, '🛋️'], [/equipo|inform/i, '💻'], [/hipoteca|pr[eé]stamo/i, '🏛️'],
  [/inter[eé]s/i, '％'], [/amortiz/i, '⏳'], [/patrimonio|hist[oó]rico/i, '⚖️'], [/descuadre/i, '🧮'], [/inversi|ganancia|p[eé]rdida/i, '📈'],
];
const KIND_EMOJI = { dinero: '🏦', bien: '📦', deuda: '📉', gasto: '🧾', ingreso: '💶', contable: '⚙️' };
function emojiFor(c) {
  if (!c) return '•';
  const k = kindOf(c);
  if (k === 'dinero') return /efectivo/i.test(c.nombre) ? '💵' : /trade|inversi|fondo|broker/i.test(c.nombre) || c.grupo === 'Inversiones' ? '📈' : /extraordinario/i.test(c.nombre) ? '🧰' : '🏦';
  for (const [re, e] of EMOJI_RULES) if (re.test(c.nombre)) return e;
  return KIND_EMOJI[k];
}
const PICKERS = {}; let pickerSeq = 0;
function pickerFace(code, ph = 'Elegir…') {
  const c = S.libro.byCode[String(code)];
  if (!c) return `<span class="pk-ic">＋</span><span class="pk-txt"><span class="pk-ph">${esc(ph)}</span></span><span class="pk-caret">›</span>`;
  return `<span class="pk-ic">${emojiFor(c)}</span><span class="pk-txt"><span class="pk-name">${esc(c.nombre)}</span><span class="pk-sub">${esc(displayGroup(c))}${S.verCodigos ? ` · ${esc(c.codigo)}` : ''}</span></span><span class="pk-caret">›</span>`;
}
// filter(c, root) puede depender de lo que haya en el formulario
function pickerField(name, label, filter, selected = '', opts = {}) {
  const id = `pk${++pickerSeq}`; PICKERS[id] = { filter, label, ...opts };
  return `<div class="field"><label class="lbl">${esc(label)}</label><input type="hidden" name="${name}" value="${esc(selected || '')}" data-pk-input="${id}">
    <button type="button" class="picker" data-pk="${id}" aria-label="${esc(label)}">${pickerFace(selected, opts.placeholder)}</button>${opts.hint ? `<div class="hint">${esc(opts.hint)}</div>` : ''}</div>`;
}
function setPicker(root, name, code) {
  const input = $(`input[type=hidden][name="${name}"]`, root); if (!input) return;
  input.value = code; const btn = $(`[data-pk="${input.dataset.pkInput}"]`, root); if (btn) btn.innerHTML = pickerFace(code);
}
function bindPickers(root) {
  $$('[data-pk]', root).forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.pk; const cfg = PICKERS[id]; const input = $(`[data-pk-input="${id}"]`, root);
      openPicker({
        title: cfg.title || cfg.label, selected: input.value, createKind: cfg.createKind,
        filter: (c) => cfg.filter(c, root),
        onPick: (code) => { input.value = code; btn.innerHTML = pickerFace(code); input.dispatchEvent(new Event('change', { bubbles: true })); },
      });
    };
  });
}
function openPicker({ title, filter, selected, onPick, createKind }) {
  const L = S.libro; const root = $('#picker-root');
  const all = L.cuentas.filter((c) => filter(c) && (!(c.activa === 0 || c.activa === '0') || c.codigo === String(selected)));
  const freq = {}; L.activeRows.slice(-300).forEach((r) => { freq[r.debe] = (freq[r.debe] || 0) + 1; freq[r.haber] = (freq[r.haber] || 0) + 1; });
  const recents = all.length > 7 ? all.filter((c) => freq[c.codigo]).sort((a, b) => freq[b.codigo] - freq[a.codigo]).slice(0, 4) : [];
  const ORDER = ['dinero', 'gasto', 'ingreso', 'bien', 'deuda', 'contable'];
  const item = (c) => {
    const sub = [displayGroup(c), kindOf(c) === 'dinero' && L.inicio ? eur(L.balanceToDate(c.codigo)) : '', S.verCodigos ? c.codigo : ''].filter(Boolean).join(' · ');
    return `<button type="button" class="pk-item ${c.codigo === String(selected) ? 'on' : ''}" data-code="${esc(c.codigo)}"><span class="pk-ic">${emojiFor(c)}</span><span class="pk-txt"><span class="pk-name">${esc(c.nombre)}</span><span class="pk-sub">${esc(sub)}</span></span>${c.codigo === String(selected) ? '<span class="pk-check">✓</span>' : ''}</button>`;
  };
  const close = () => { root.innerHTML = ''; document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  root.innerHTML = `<div class="sheet-back"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="row between"><h2 style="margin:0">${esc(title)}</h2><button type="button" class="iconbtn" data-x aria-label="Cerrar">✕</button></div>
    ${all.length > 7 ? '<input type="search" class="pk-search" placeholder="Buscar…" autocomplete="off">' : ''}
    <div class="pk-list"></div></div></div>`;
  const back = $('.sheet-back', root); const listEl = $('.pk-list', root); const search = $('.pk-search', root);
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  $('[data-x]', root).onclick = close;
  const draw = () => {
    const q = norm(search?.value);
    const showRecents = !q && recents.length;
    const found = all.filter((c) => (!q || norm(`${c.nombre} ${displayGroup(c)} ${c.codigo}`).includes(q)) && !(showRecents && recents.includes(c)));
    const groups = {}; found.forEach((c) => (groups[kindOf(c)] ??= []).push(c));
    let html = '';
    if (showRecents) html += `<h3>Más usadas</h3><div class="pk-grid">${recents.map(item).join('')}</div>`;
    for (const k of ORDER) if (groups[k]) html += `${Object.keys(groups).length > 1 || showRecents ? `<h3>${esc(KIND_LABEL[k])}</h3>` : ''}<div class="pk-grid">${groups[k].map(item).join('')}</div>`;
    if (!found.length && !showRecents) html += `<div class="empty">Nada con «${esc(search?.value || '')}».</div>`;
    if (createKind && q && !all.some((c) => norm(c.nombre) === q)) html += `<button type="button" class="pk-item pk-new" data-create><span class="pk-ic">＋</span><span class="pk-txt"><span class="pk-name">Crear «${esc(search.value.trim())}»</span><span class="pk-sub">${esc((KIND_DEF[createKind]?.titulo || '').replace(/^Nuev[oa] /, ''))}</span></span></button>`;
    listEl.innerHTML = html;
    $$('[data-code]', listEl).forEach((b) => { b.onclick = () => { close(); onPick(b.dataset.code); }; });
    $('[data-create]', listEl)?.addEventListener('click', async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      try {
        const def = KIND_DEF[createKind]; const codigo = nextCode(L.cuentas, createKind); const nombre = search.value.trim().replace(/^./, (x) => x.toUpperCase());
        await S.store.add('Cuentas', [{ codigo, nombre, tipo: def.tipo, grupo: def.grupo, orden: L.cuentas.length + 1, activa: 1 }]);
        await reload(); close(); onPick(codigo); toast(`Creada: ${nombre}`);
      } catch (err) { btn.disabled = false; fail(err); }
    });
  };
  draw();
  if (search) { search.oninput = draw; if (matchMedia('(pointer:fine)').matches) search.focus(); }
  $('.pk-item.on', listEl)?.scrollIntoView({ block: 'center' });
}

const isTes = (c) => c.grupo === 'Tesorería';
const isMoney = (c) => kindOf(c) === 'dinero';
const isPayer = (c) => isMoney(c) || kindOf(c) === 'deuda';
// cuentas que usa Financito internamente (amortización, intereses, descuadres, revalorizaciones): fuera de las listas normales
const SYS = new Set(['659', '662', '663', '681', '759', '763']);
const isGasto = (c) => c.tipo === 'gasto' && !SYS.has(c.codigo);
const isIngreso = (c) => c.tipo === 'ingreso' && !SYS.has(c.codigo);

// ---------------- datos ----------------
// la cola se manda antes de la primera carga, para que los automáticos y los duplicados se calculen ya con ella
async function sincronizarColaAntes() { if (cola.n()) { const n = await cola.enviar(S.store); if (n) S.colaMsg = n; } }
async function reload({ automations = false } = {}) {
  const db = await S.store.load();
  if (S.libro) S.libro.set(db); else S.libro = new Libro(db);
  if (automations) {
    const pend = S.libro.pendientes();
    if (pend.length) {
      const rows = pend.map((r) => ({ id: uid(), notas: '', creado: todayISO(), borrado: '', ...r }));
      await S.store.add('Diario', rows);
      S.libro.set(await S.store.load());
      S.autoMsg = `${rows.length} asiento${rows.length > 1 ? 's' : ''} automático${rows.length > 1 ? 's' : ''} generado${rows.length > 1 ? 's' : ''} (recurrentes, amortizaciones o préstamos).`;
    }
    const dup = S.libro.duplicadosAuto();
    if (dup.length) { await S.store.update('Diario', dup.map((r) => ({ ...r, borrado: 1 }))); S.libro.set(await S.store.load()); }
    await migrar();
  }
  if (S.store.kind === 'google') cacheDb.save(S.libro.db);
  refreshBell(); pintarFranjaPrueba(); pintarFranjaOffline();
}

// crea las cuentas puente (pendiente de cobro / de pago / me deben) la primera vez que hacen falta
async function asegurarCuentas(...codes) {
  const faltan = codes.filter((c) => !S.libro.byCode[c]);
  if (faltan.length) await S.store.add('Cuentas', faltan.map((c) => ({ codigo: c, nombre: CTA_DEF[c].nombre, tipo: CTA_DEF[c].tipo, grupo: 'Pendientes', orden: 900, activa: 1, notas: '' })));
}
async function setConfig(clave, valor) {
  // actualiza todas las filas con esa clave (si alguna vez se duplicó, así no quedan valores viejos)
  const rows = (S.libro.db.Config || []).filter((c) => c.clave === clave);
  if (rows.length) await S.store.update('Config', rows.map((r) => ({ ...r, valor }))); else await S.store.add('Config', [{ clave, valor }]);
}

// Arreglos de datos entre versiones (se ejecutan una sola vez)
async function migrar() {
  const L = S.libro;
  // v2: los gastos importados de Notion pasan a su banco real (antes iban contra la cuenta puente 119)
  const byName = Object.fromEntries(L.cuentas.map((c) => [c.nombre.toLowerCase(), c.codigo]));
  const fixes = [];
  for (const r of L.rows) {
    if (r.haber !== '119') continue;
    const m = String(r.notas || '').match(/^Pagado con (.+?)(?: · (.*))?$/);
    const code = m && byName[m[1].trim().toLowerCase()];
    if (code) fixes.push({ ...r, haber: code, notas: m[2] || '' });
  }
  const c119 = L.byCode['119'];
  const rename = c119 && c119.nombre === 'Contrapartida histórico';
  if (!fixes.length && !rename && num(L.config.version || 1) >= 2) return;
  for (let i = 0; i < fixes.length; i += 200) await S.store.update('Diario', fixes.slice(i, i + 200));
  if (rename) await S.store.update('Cuentas', [{ ...c119, nombre: 'Histórico sin cuenta' }]);
  if (num(L.config.version || 1) < 2) await setConfig('version', '2');
  S.libro.set(await S.store.load());
  if (fixes.length) S.autoMsg = `He reorganizado ${fixes.length} movimientos importados para que salgan con su banco real (Revolut Ana → Súper…).`;
}
async function addRows(table, rows) { await S.store.add(table, rows); await reload(); }
async function updateRows(table, rows) { await S.store.update(table, rows); await reload(); }

function newEntry(fields) {
  return { id: uid(), asiento: fields.asiento || uid(), origen: 'manual', notas: '', creado: todayISO(), borrado: '', ...fields, importe: round2(num(fields.importe)) };
}

// ---------------- modal genérico ----------------
function openModal(html, onMount) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  const back = $('.modal-back', root);
  back.addEventListener('click', (e) => { if (e.target === back) closeModal(); });
  document.addEventListener('keydown', escClose);
  onMount?.($('.modal', root));
}
function escClose(e) { if (e.key === 'Escape') closeModal(); }
function closeModal() { $('#modal-root').innerHTML = ''; document.removeEventListener('keydown', escClose); }

// fields: {key,label,type,options,hint,step,required}
function fieldHtml(f, v) {
  const id = `f_${f.key}`; const val = v ?? '';
  if (f.type === 'account') return pickerField(f.key, f.label, f.filter, val, { createKind: f.createKind, hint: f.hint });
  if (f.type === 'checkbox') return `<div class="field"><label class="check"><input type="checkbox" id="${id}" name="${f.key}" ${truthy(val) ? 'checked' : ''}> <span>${esc(f.label)}</span></label>${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
  let input;
  if (f.type === 'select') {
    const opts = typeof f.options === 'function' ? f.options(val) : f.options.map(([k, l]) => `<option value="${esc(k)}" ${String(val) === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('');
    input = `<select id="${id}" name="${f.key}" ${f.required ? 'required' : ''}>${f.placeholder ? `<option value="">${esc(f.placeholder)}</option>` : ''}${opts}</select>`;
  } else if (f.type === 'textarea') input = `<textarea id="${id}" name="${f.key}">${esc(val)}</textarea>`;
  else if (f.type === 'number') input = `<input type="text" inputmode="decimal" id="${id}" name="${f.key}" value="${esc(val === '' ? '' : String(val).replace('.', ','))}" ${f.required ? 'required' : ''} autocomplete="off">`;
  else input = `<input type="${f.type || 'text'}" id="${id}" name="${f.key}" value="${esc(val)}" ${f.required ? 'required' : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} autocomplete="off">`;
  return `<div class="field"><label class="lbl" for="${id}">${esc(f.label)}</label>${input}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
}
function readForm(form, fields) {
  const o = {};
  for (const f of fields) {
    const el = form.elements[f.key]; if (!el) continue;
    o[f.key] = f.type === 'checkbox' ? (el.checked ? 1 : 0) : f.type === 'number' ? (el.value.trim() === '' ? '' : num(el.value)) : el.value.trim();
  }
  return o;
}
function formModal({ title, fields, values = {}, onSave, onDelete, saveLabel = 'Guardar', extra = '' }) {
  openModal(`<h2>${esc(title)}</h2><form novalidate>${fields.map((f) => fieldHtml(f, values[f.key])).join('')}${extra}
    <div class="actions">${onDelete ? '<button type="button" class="btn danger" data-del>Borrar</button>' : ''}<button type="button" class="btn" data-cancel>Cancelar</button><button class="btn primary" type="submit">${esc(saveLabel)}</button></div></form>`, (m) => {
    const form = $('form', m);
    bindPickers(m);
    $('[data-cancel]', m).onclick = closeModal;
    if (onDelete) $('[data-del]', m).onclick = async () => { if (!confirm('¿Seguro?')) return; try { await onDelete(); closeModal(); render(); } catch (e) { fail(e); } };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const data = readForm(form, fields);
      const miss = fields.find((f) => f.required && (data[f.key] === '' || data[f.key] === undefined));
      if (miss) { toast(`Falta: ${miss.label}`); return; }
      const btn = $('button[type=submit]', form); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
      try { await onSave(data); closeModal(); render(); } catch (err) { btn.disabled = false; btn.textContent = saveLabel; fail(err); }
    };
  });
}

// ---------------- arranque ----------------
async function boot() {
  const red = auth.handleRedirect();
  if (red?.error && red.error !== 'state') LS.set('silent_fail', String(Date.now()));
  const mode = LS.get('mode');
  if (mode && PruebaStore.activo()) { S.store = new PruebaStore(); return start(); }
  if (mode === 'demo') { S.store = new LocalStore(); return start(); }
  if (mode === 'google' || red?.ok) {
    LS.set('mode', 'google');
    if (!navigator.onLine && cacheDb.has()) return startOffline();
    if (!auth.token()) {
      const recentFail = Date.now() - Number(LS.get('silent_fail') || 0) < 60000;
      if (auth.wasLogged() && CONFIG.GOOGLE_CLIENT_ID && !recentFail) { auth.login('none'); return; }
      return renderLogin();
    }
    S.store = new SheetsStore();
    try {
      const id = await S.store.findSheet();
      if (!id) return renderCreate();
      return start();
    } catch (e) { if (sinRed(e) && cacheDb.has()) return startOffline(); return fail(e); }
  }
  renderLogin();
}

// ---------- sin conexión ----------
const sinRed = (e) => e instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(String(e?.message || e));
function startOffline() { S.store = new OfflineStore(); return start(); }
function pintarFranjaOffline() {
  let bar = $('#offline-bar');
  if (S.store?.kind !== 'offline') { bar?.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'offline-bar'; view().before(bar); }
  const n = cola.n(); const t = cacheDb.cuando();
  bar.innerHTML = `<div class="pb-in off"><span class="grow">📴 <strong>Sin conexión</strong> · puedes apuntar; se enviará al volver la red${n ? ` · <strong>${n}</strong> en cola` : ''}${t ? ` · datos del ${new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}` : ''}</span><button class="btn sm" id="offretry">Reintentar</button></div>`;
  $('#offretry').onclick = () => location.reload();
}
window.addEventListener('online', () => { if (S.store?.kind === 'offline') location.reload(); });
async function start() {
  try {
    view().innerHTML = '<div class="center muted pad"><span class="spin"></span> Cargando tu libro…</div>';
    if (S.store.kind === 'google') { try { await sincronizarColaAntes(); } catch (e) { if (sinRed(e) && cacheDb.has()) { S.store = new OfflineStore(); } else throw e; } }
    try { await reload({ automations: S.store.kind !== 'offline' }); } catch (e) { if (S.store.kind === 'google' && sinRed(e) && cacheDb.has()) { S.store = new OfflineStore(); await reload(); } else throw e; }
    $('#nav').hidden = false;
    window.addEventListener('hashchange', render);
    if (S.store.kind === 'google') keepSession();
    if (S.colaMsg) { const n = S.colaMsg; S.colaMsg = 0; setTimeout(() => toast(`✓ Enviado${n > 1 ? 's' : ''} ${n} apunte${n > 1 ? 's' : ''} que hiciste sin conexión`, 5000), 600); }
    if (!location.hash || location.hash === '#') location.hash = '#/inicio'; else render();
  } catch (e) { fail(e); }
}

// ---- sesión recordada ----
// Google da tokens de 1 hora. Mientras tu cuenta de Google siga abierta en el navegador,
// Financito pide uno nuevo sin preguntarte (prompt=none): un parpadeo de un segundo y sigues en la misma pantalla.
function keepSession() {
  // recuerda con qué cuenta entras, para que la renovación silenciosa no dude entre varias cuentas de Google
  if (!LS.get('login_hint')) S.store.api('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)').then((r) => r?.user?.emailAddress && LS.set('login_hint', r.user.emailAddress)).catch(() => {});
  const busy = () => $('#modal-root')?.children.length || $('#picker-root')?.children.length || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || location.hash.startsWith('#/apuntar');
  const check = () => {
    if (LS.get('mode') !== 'google') return;
    const left = auth.expiresIn();
    // renueva al volver a la app con el token caducado, o justo antes de caducar si no estás escribiendo nada
    if (left < 5 * 60e3 && !busy()) auth.login('none');
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  setInterval(() => { if (!document.hidden) check(); }, 60e3);
}

function renderLogin() {
  $('#nav').hidden = true;
  const noClient = !CONFIG.GOOGLE_CLIENT_ID;
  view().innerHTML = `<div class="login">
    <div class="logo-big">◧</div>
    <h1>Financito</h1>
    <p>Contabilidad personal de doble partida. Tus datos viven en una hoja de Google Sheets privada en tu Drive.</p>
    ${noClient ? `<div class="banner warn">Falta configurar el <strong>ID de cliente de Google</strong> en <code>js/config.js</code>. Mientras tanto puedes probar el modo demo.</div>` : ''}
    <div class="stack" style="margin-top:18px">
      <button class="btn primary block" id="login" ${noClient ? 'disabled' : ''}>Entrar con Google</button>
      <button class="btn block" id="demo">Probar con datos de ejemplo</button>
    </div>
    <p class="small" style="margin-top:22px">Solo pide permiso para los archivos que crea esta app (<code>drive.file</code>): no puede ver el resto de tu Drive.</p>
  </div>`;
  $('#login').onclick = () => { LS.set('mode', 'google'); LS.set('silent_fail', '0'); auth.login('select_account'); };
  $('#demo').onclick = () => { LS.set('mode', 'demo'); S.store = new LocalStore(); start(); };
}

function renderCreate() {
  $('#nav').hidden = true;
  view().innerHTML = `<div class="login">
    <div class="logo-big">◧</div>
    <h1>Crear tu libro</h1>
    <p>Voy a crear en tu Google Drive una hoja llamada <strong>«Financito · libro contable»</strong> donde se guardarán tus datos. Solo tú puedes verla.</p>
    <p class="small muted">Empiezas con unos bancos y categorías básicos (súper, transporte, ocio, vivienda, suministros, nómina…). Luego los cambias por los tuyos en Ajustes; en Ajustes → Datos tienes la guía «Empezar desde cero».</p>
    <button class="btn primary block" id="create">Crear hoja</button>
    <button class="btn block" id="out" style="margin-top:10px">Usar otra cuenta</button>
  </div>`;
  $('#create').onclick = async (e) => {
    e.target.disabled = true; e.target.innerHTML = '<span class="spin"></span> Creando…';
    try { await S.store.createSheet(); start(); } catch (err) { e.target.disabled = false; e.target.textContent = 'Crear hoja'; fail(err); }
  };
  $('#out').onclick = () => { auth.logout(); renderLogin(); };
}

function renderReconnect() {
  openModal(`<h2>Sesión caducada</h2><p class="muted">Google renueva el acceso cada hora por seguridad. Pulsa para renovarlo (normalmente no te pide nada) y vuelves a esta misma pantalla. Lo ya guardado no se pierde.</p>
    <div class="actions"><button class="btn primary" id="re">Volver a entrar</button></div>`, (m) => {
    $('#re', m).onclick = () => auth.login('none');
  });
}

// ---------------- campanita: confirmar lo automático ----------------
// cierre de saldos mensual: se pide cada mes por el mes anterior (hasta que lo hagas, se queda en la campanita)
function cierrePendiente() {
  const L = S.libro; if (!L.inicio) return null;
  const d = new Date(); d.setDate(0); const fin = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; // último día del mes anterior (hora local)
  if (L.inicio > fin) return null;
  const ultimo = (L.db.Saldos || []).map((x) => normDate(x.fecha)).sort().pop() || '';
  return ultimo >= fin ? null : { fin, mes: MESES_LARGOS_[Number(fin.slice(5, 7)) - 1] };
}
// ---------- recordatorios ----------
const REPETIR = { '': 'una vez', semanal: 'cada semana', mensual: 'cada mes', anual: 'cada año' };
function siguienteFecha(f, rep) {
  const hoy = todayISO(); let d = f;
  const paso = (x) => (rep === 'semanal' ? addDays(x, 7) : rep === 'anual' ? `${Number(x.slice(0, 4)) + 1}${x.slice(4)}` : (() => { const m = addMonths(ym(x), 1); const dd = Math.min(Number(f.slice(8, 10)), Number(endOfMonth(m).slice(8, 10))); return `${m}-${String(dd).padStart(2, '0')}`; })());
  do d = paso(d); while (d <= hoy);
  return d;
}
// enlace a Google Calendar con el aviso (así suena en el móvil aunque Financito esté cerrado)
function calendarUrl(r) {
  const d = normDate(r.fecha).replace(/-/g, ''); const next = addDays(normDate(r.fecha), 1).replace(/-/g, '');
  const rr = { semanal: 'WEEKLY', mensual: 'MONTHLY', anual: 'YEARLY' }[r.repetir];
  const q = new URLSearchParams({ action: 'TEMPLATE', text: `💶 ${r.texto}`, dates: `${d}/${next}`, details: `${r.notas ? `${r.notas}\n\n` : ''}Recordatorio de Financito: ${location.origin}${location.pathname}` });
  if (rr) q.set('recur', `RRULE:FREQ=${rr}`);
  return `https://calendar.google.com/calendar/render?${q}`;
}
function editRecordatorio(id) {
  const r = id ? (S.libro.db.Recordatorios || []).find((x) => String(x.id) === String(id)) : null;
  formModal({
    title: r ? 'Recordatorio' : 'Nuevo recordatorio',
    fields: [
      { key: 'texto', label: '¿Qué te recuerdo?', required: true, placeholder: 'Ej.: Pasar el extracto de Revolut' },
      { key: 'fecha', label: 'Cuándo', type: 'date', required: true },
      { key: 'repetir', label: 'Repetir', type: 'select', options: Object.entries(REPETIR) },
      { key: 'notas', label: 'Nota (opcional)', type: 'textarea' },
    ],
    values: r ? { ...r, fecha: normDate(r.fecha) } : { fecha: todayISO(), repetir: '' },
    extra: r ? `<a class="btn block" href="${esc(calendarUrl(r))}" target="_blank" rel="noopener" style="margin-bottom:10px">📅 Añadir a Google Calendar (para que te avise el móvil)</a>` : '',
    onSave: async (d) => {
      if (r) await S.store.update('Recordatorios', [{ ...r, ...d, hecho: '' }]);
      else await S.store.add('Recordatorios', [{ id: uid(), ...d, hecho: '', borrado: '' }]);
      await reload();
    },
    onDelete: r ? async () => { await S.store.update('Recordatorios', [{ ...r, borrado: 1 }]); await reload(); } : null,
  });
}
// avisos del sistema: al abrir o volver a la app, una notificación por recordatorio vencido y día
async function notificarRecordatorios() {
  try {
    if (!S.libro || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const hoy = todayISO(); const reg = await navigator.serviceWorker?.getRegistration();
    for (const r of S.libro.recordatoriosPendientes()) {
      const k = `notif:${r.id}:${hoy}`; let ya = false; try { ya = !!localStorage.getItem(k); } catch { /* sin almacenamiento */ }
      if (ya) continue;
      const opts = { body: r.notas || `Pendiente desde el ${shortDate(r.fecha)}`, tag: `rec-${r.id}`, icon: 'icons/icon-192.png' };
      if (reg?.showNotification) await reg.showNotification(`⏰ ${r.texto}`, opts); else new Notification(`⏰ ${r.texto}`, opts);
      try { localStorage.setItem(k, '1'); } catch { /* sin almacenamiento */ }
    }
  } catch { /* las notificaciones son un extra */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') notificarRecordatorios(); });
// al volver a la app tras un rato, se recargan los datos (por si apuntaste algo desde otro dispositivo), salvo que estés a medias de algo
let _oculto = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { _oculto = Date.now(); return; }
  if (!_oculto || Date.now() - _oculto < 60e3 || !S.libro || S.store?.kind !== 'google' || !auth.token()) return;
  const r = (location.hash.replace(/^#\/?/, '').split('/')[0]) || 'inicio';
  if (!['inicio', 'mes', 'diario', 'graficos'].includes(r) || $('#modal-root').children.length || $('#picker-root').children.length || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
  try { await reload(); render(); } catch (e) { console.warn(e); }
});

// el informe del mes anterior «llega» el día 1 y se queda en la campanita hasta que lo abres
function reportePendiente() {
  const L = S.libro; const prev = addMonths(ym(todayISO()), -1);
  if (L.config.reporte_visto >= prev || !L.activeRows.some((r) => ym(r.fecha) === prev && r.clase !== 'apertura')) return null;
  return prev;
}
const avisos = () => S.libro.porConfirmar().length + (cierrePendiente() ? 1 : 0) + S.libro.recordatoriosPendientes().length + (reportePendiente() ? 1 : 0);
function refreshBell() { const b = $('#bell'); if (!b || !S.libro) return; notificarRecordatorios(); const n = avisos(); b.querySelector('.badge')?.remove(); if (n) b.insertAdjacentHTML('beforeend', `<span class="badge">${n}</span>`); }
function abrirConfirmar() {
  const L = S.libro; const list = L.porConfirmar(); const fut = L.pendientesFuturos(); const cierre = cierrePendiente();
  const li = (r) => `<li data-c="${esc(r.id)}"><span class="pk-ic">${emojiFor(L.byCode[L.tipo(r.debe) === 'gasto' ? r.debe : L.tipo(r.haber) === 'ingreso' ? r.haber : r.debe])}</span>
    <div class="grow"><div class="t">${esc(r.concepto)}</div><div class="s">${/^pdte:/.test(r.origen) ? `vence el ${esc(shortDate(r.origen.split(':')[1]))} · al confirmar ${r.haber === CTA.pagar ? 'sale de' : 'entra en'} ${esc(L.nombre(r.origen.split(':')[2]))}` : `${esc(shortDate(r.fecha))} · ${r.haber === CTA.pagar ? 'pendiente de pago: al confirmar sale del banco' : r.debe === CTA.cobrar ? 'pendiente de cobro: al confirmar entra en el banco' : esc(L.nombre(L.tipo(r.haber) === 'ingreso' ? r.debe : r.haber))}`}</div></div>
    <div class="amount ${amountCls(r, L)}">${eur(r.importe)}</div>
    <div class="cf-btns"><button class="btn sm primary" data-ok="${esc(r.id)}" title="Sí, pasó así">✓</button><button class="btn sm" data-ed="${esc(r.id)}" title="Cambiar importe o fecha">✎</button><button class="btn sm" data-no="${esc(r.id)}" title="No pasó">✕</button></div></li>`;
  const cierreHtml = cierre ? `<div class="banner" style="display:flex;gap:10px;align-items:center;justify-content:space-between"><span>🏦 <strong>Cierre de saldos de ${esc(cierre.mes)}</strong><br><span class="small">Pon lo que dice cada banco a fin de mes y se corrige lo que se te olvidó apuntar.</span></span><button class="btn sm primary" id="gocierre2">Hacer</button></div>` : '';
  const recs = L.recordatoriosPendientes();
  const recHtml = recs.length ? `<h3 style="margin:4px 0 6px">⏰ Recordatorios</h3><ul class="list cf-list">${recs.map((r) => `<li><span class="pk-ic">⏰</span><div class="grow"><div class="t">${esc(r.texto)}</div><div class="s">${esc(shortDate(r.fecha))}${r.repetir ? ` · ${esc(REPETIR[r.repetir] || r.repetir)}` : ''}${r.notas ? ` · ${esc(r.notas)}` : ''}</div></div>
    <div class="cf-btns"><button class="btn sm primary" data-rok="${esc(r.id)}" title="Hecho">✓</button><button class="btn sm" data-rpos="${esc(r.id)}" title="Recordármelo mañana">+1 día</button></div></li>`).join('')}</ul>` : '';
  const rep = reportePendiente();
  const repHtml = rep ? `<div class="banner" style="display:flex;gap:10px;align-items:center;justify-content:space-between"><span>📊 <strong>Tu informe de ${esc(MESES_LARGOS_MES(rep))} está listo</strong><br><span class="small">Ingresos, gastos, ahorro y lo más llamativo del mes, en 2 páginas.</span></span><button class="btn sm primary" id="verrep">Ver</button></div>` : '';
  openModal(`${recHtml}${repHtml}<h2>Por confirmar</h2>${cierreHtml}
    <p class="small muted" style="margin-top:-4px">Lo que Financito apuntó solo (nóminas, recibos, cuotas). Confírmalo cuando lo veas en el banco: ✓ si fue así, ✎ si cambió el importe o el día, ✕ si no pasó. Mientras tanto se queda aquí.</p>
    ${list.length ? `<ul class="list cf-list">${list.map(li).join('')}</ul>` : `<div class="empty">${cierre ? 'Nada automático por confirmar.' : 'Todo confirmado 🎉'}</div>`}
    ${fut.length ? `<h3 style="margin:14px 0 6px">Aún no vencen</h3><ul class="list cf-list">${fut.map(li).join('')}</ul>` : ''}
    <div class="actions"><button class="btn" data-cancel>Cerrar</button>${list.length ? `<button class="btn primary" id="cfall">Confirmar todo (${list.length})</button>` : ''}</div>`, (m) => {
    $('[data-cancel]', m).onclick = closeModal;
    $('#verrep', m)?.addEventListener('click', async () => { try { await setConfig('reporte_visto', rep); await reload(); } catch (e) { console.warn(e); } closeModal(); S.informe = 'reporte'; S.mes = rep; S.year = Number(rep.slice(0, 4)); S.periodo = 'mes'; if (location.hash.startsWith('#/informes')) render(); else location.hash = '#/informes'; });
    const rowOf = (id) => L.rows.find((x) => String(x.id) === String(id));
    const save = async (rows) => { try { await S.store.update('Diario', rows); await reload(); closeModal(); render(); if (S.libro.porConfirmar().length) abrirConfirmar(); } catch (e) { fail(e); } };
    const liquidar = async (rs) => { const liq = rs.map((r) => L.liquidacion(r)).filter(Boolean).map((q) => ({ ...newEntry(q), origen: q.origen, confirmado: 1 })); if (liq.length) { await asegurarCuentas(CTA.cobrar, CTA.pagar); await S.store.add('Diario', liq); } };
    $$('[data-ok]', m).forEach((b) => { b.onclick = async () => { const r = rowOf(b.dataset.ok); try { await liquidar([r]); } catch (e) { fail(e); return; } save([{ ...r, confirmado: 1 }]); }; });
    $$('[data-no]', m).forEach((b) => { b.onclick = () => save([{ ...rowOf(b.dataset.no), borrado: 1 }]); });
    $$('[data-ed]', m).forEach((b) => { b.onclick = () => { const r = rowOf(b.dataset.ed);
      // pendiente de pago o de cobro: ✎ cambia el importe y dice qué día pasó por el banco; el gasto o ingreso se queda en su fecha y se liquida con la del pago
      const pdte = r.haber === CTA.pagar || r.debe === CTA.cobrar;
      formModal({ title: r.concepto, fields: [{ key: 'importe', label: 'Importe real €', type: 'number', required: true }, { key: 'fecha', label: pdte ? (r.haber === CTA.pagar ? 'Día en que lo pagaste' : 'Día en que lo cobraste') : 'Fecha real', type: 'date', required: true }],
        values: { importe: r.importe, fecha: pdte ? todayISO() : r.fecha }, saveLabel: pdte ? (r.haber === CTA.pagar ? 'Guardar y dar por pagado' : 'Guardar y dar por cobrado') : 'Guardar y confirmar',
        onSave: async (d) => {
          const imp = round2(num(d.importe));
          if (pdte) { const nr = { ...r, importe: imp, confirmado: 1 }; const q = L.liquidacion(nr, d.fecha);
            if (q) { await asegurarCuentas(CTA.cobrar, CTA.pagar); await S.store.add('Diario', [{ ...newEntry(q), origen: q.origen, confirmado: 1 }]); }
            await S.store.update('Diario', [nr]); } else await S.store.update('Diario', [{ ...r, ...d, importe: imp, confirmado: 1 }]);
          await reload(); } }); }; });
    $('#cfall', m)?.addEventListener('click', async () => { try { await liquidar(list.map((r) => rowOf(r.id))); } catch (e) { fail(e); return; } save(list.map((r) => ({ ...rowOf(r.id), confirmado: 1 }))); });
    const recRow = (id) => (L.db.Recordatorios || []).find((x) => String(x.id) === String(id));
    const saveRec = async (row) => { try { await S.store.update('Recordatorios', [row]); await reload(); closeModal(); render(); if (avisos()) abrirConfirmar(); } catch (e) { fail(e); } };
    $$('[data-rok]', m).forEach((b) => { b.onclick = () => { const r = recRow(b.dataset.rok); saveRec(r.repetir ? { ...r, fecha: siguienteFecha(normDate(r.fecha), r.repetir) } : { ...r, hecho: 1 }); }; });
    $$('[data-rpos]', m).forEach((b) => { b.onclick = () => { const r = recRow(b.dataset.rpos); saveRec({ ...r, fecha: addDays(todayISO(), 1) }); }; });
    $('#gocierre2', m)?.addEventListener('click', () => { closeModal(); S.movTab = 'cuadre'; S.cuadreFecha = cierre.fin; location.hash = '#/diario'; render(); });
  });
}

// ---------------- escritorio: dos columnas ----------------
// En pantallas anchas, Inicio, Mes y Ajustes reparten sus tarjetas en dos columnas (en el móvil no se toca nada).
// Arriba se queda a todo el ancho lo que es de cabecera; cada título h2 viaja junto a su tarjeta.
const DESK = matchMedia('(min-width: 1000px)');
const COL_HEAD = '.periodbar, .banner, .mes-estado, .kpis, h1, .seg';
function colsLayout() {
  const v = view();
  if (!DESK.matches || !v.classList.contains('cols')) { v.classList.remove('split'); return; }
  if (v.querySelector(':scope > .cols2')) return;
  const kids = [...v.children]; let i = 0; let j = kids.length;
  while (i < j && kids[i].matches(COL_HEAD)) i++;
  while (j > i && kids[j - 1].matches('p.small')) j--;
  const body = kids.slice(i, j);
  if (body.length < 2) { v.classList.remove('split'); return; }
  const wrap = document.createElement('div'); wrap.className = 'cols2';
  for (let k = 0; k < body.length; k++) {
    const el = body[k];
    if (/^H[23]$/.test(el.tagName) && body[k + 1]) { const sec = document.createElement('section'); sec.className = 'sec'; sec.append(el, body[k + 1]); wrap.append(sec); k++; } else wrap.append(el);
  }
  v.insertBefore(wrap, kids[j] || null);
  v.classList.add('split');
}
new MutationObserver(colsLayout).observe(document.getElementById('view'), { childList: true });
DESK.addEventListener('change', () => render());

// ---------------- router ----------------
const ROUTES = { inicio: viewInicio, mes: viewMes, apuntar: viewApuntar, diario: viewDiario, informes: viewInformes, ajustes: viewAjustes, graficos: viewGraficos, inversiones: viewInversiones, importar: viewImportar, calc: viewCalc, revision: viewRevision, ia: viewIA, ayuda: viewAyuda };
function render() {
  if (!S.libro) return;
  const r = (location.hash.replace(/^#\/?/, '').split('/')[0]) || 'inicio';
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.r === r));
  $('#title').textContent = { inicio: 'Financito', mes: 'Mes', apuntar: 'Apuntar', diario: 'Movimientos', informes: 'Informes', ajustes: 'Ajustes', graficos: 'Gráficos', inversiones: 'Inversiones', importar: 'Importar', calc: 'Calculadoras', ia: 'Asistente', ayuda: 'Guía', revision: 'Revisión' }[r] || 'Financito';
  pintarFranjaPrueba();
  $('#topbar-actions').innerHTML = `${S.store.kind === 'demo' ? '<span class="chip">demo</span>' : ''}${S.store.kind === 'prueba' ? '<span class="chip warn">pruebas</span>' : ''}<a href="#/inversiones" class="iconbtn ${r === 'inversiones' ? 'on' : ''}" aria-label="Inversiones" title="Inversiones"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg></a><a href="#/calc" class="iconbtn ${r === 'calc' ? 'on' : ''}" aria-label="Calculadoras" title="Calculadoras"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M8.5 7h7"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/></svg></a><a href="#/graficos" class="iconbtn ${r === 'graficos' ? 'on' : ''}" aria-label="Gráficos" title="Gráficos"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg></a><button class="iconbtn bell" id="bell" aria-label="Por confirmar" title="Automáticos por confirmar"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>${(() => { const n = avisos(); return n ? `<span class="badge">${n}</span>` : ''; })()}</button><a href="#/ajustes" class="iconbtn ${r === 'ajustes' ? 'on' : ''}" aria-label="Ajustes" title="Ajustes"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="14" cy="6" r="2"/><path d="M4 6h8M16 6h4"/><circle cx="8" cy="12" r="2"/><path d="M4 12h2M10 12h10"/><circle cx="17" cy="18" r="2"/><path d="M4 18h11M19 18h1"/></svg></a>`;
  $('#bell').onclick = abrirConfirmar;
  view().classList.toggle('wide', ['graficos', 'informes', 'inversiones', 'importar', 'calc'].includes(r));
  view().classList.toggle('cols', ['inicio', 'mes', 'ajustes'].includes(r));
  if (r !== 'ia') S.iaVolver = location.hash || '#/inicio'; // a dónde vuelve «‹ Salir» del asistente
  document.body.classList.toggle('ia-full', r === 'ia'); // el asistente va a pantalla completa, sin cabecera ni barra
  (ROUTES[r] || viewInicio)();
  // botón flotante del asistente: solo con la IA activada (hay clave), pequeño, encima de la barra de abajo; no sale dentro del propio asistente
  let fab = $('#ia-fab'); const conIA = !!iaClave() && r !== 'ia' && r !== 'apuntar'; // en Apuntar ya está «Dímelo» y taparía el botón Guardar
  if (conIA && !fab) { fab = document.createElement('a'); fab.id = 'ia-fab'; fab.href = '#/ia'; fab.setAttribute('aria-label', 'Asistente'); fab.title = 'Asistente'; fab.textContent = '✨'; document.body.appendChild(fab); }
  if (fab) fab.hidden = !conIA;
  // en Mes, botón flotante para abrir el simulador de mes (pedido del usuario); vive en Calculadoras
  let sf = $('#simu-fab');
  if (r === 'mes' && !sf) { sf = document.createElement('a'); sf.id = 'simu-fab'; sf.href = '#/calc'; sf.textContent = '🧮 Simular'; sf.title = 'Simulador de mes'; sf.onclick = () => { S.calc = 'simulador'; }; document.body.appendChild(sf); }
  if (sf) sf.hidden = r !== 'mes';
  view().focus({ preventScroll: true });
}

// ---------------- MODO PRUEBAS ----------------
// Copia de tus datos en este navegador: importa, borra o cambia lo que quieras sin tocar tu hoja.
// Al final, «Pasar a mi hoja» lleva los cambios (sin pisar lo que haya cambiado allí mientras tanto) o «Salir» los descarta.
function entrarPrueba() {
  if (!confirm('Modo pruebas: trabajarás sobre una copia de tus datos guardada solo en este navegador.\n\nPuedes importar extractos, borrar o cambiar lo que quieras. Nada llega a tu hoja hasta que pulses «Pasar a mi hoja»; si sales sin pasarlo, se descarta.\n\n¿Entrar?')) return;
  PruebaStore.empezar(S.libro.db); S.store = new PruebaStore(); S.cambiosVistos = 0;
  reload().then(() => { render(); toast('🧪 Estás en modo pruebas'); }).catch(fail);
}
function resumenCambios() {
  const ch = PruebaStore.cambios(); let n = 0; for (const t of Object.values(ch)) n += t.upd.length + t.add.length;
  return { ch, n };
}
function pintarFranjaPrueba() {
  let bar = $('#prueba-bar');
  if (S.store?.kind !== 'prueba') { bar?.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'prueba-bar'; view().before(bar); }
  const { n } = resumenCambios();
  bar.innerHTML = `<div class="pb-in"><span class="grow">🧪 <strong>Modo pruebas</strong> · tu hoja no se toca${n ? ` · ${n} cambio${n > 1 ? 's' : ''}` : ''}</span>
    ${n ? '<button class="btn sm" id="pbver">Ver</button><button class="btn sm primary" id="pbok">Pasar a mi hoja</button>' : ''}<button class="btn sm" id="pbout">Salir</button></div>`;
  $('#pbver')?.addEventListener('click', verCambiosPrueba);
  $('#pbok')?.addEventListener('click', aplicarPrueba);
  $('#pbout').onclick = () => {
    const { n: k } = resumenCambios();
    if (!confirm(k ? `¿Salir del modo pruebas y descartar ${k} cambio${k > 1 ? 's' : ''}? Tu hoja se queda como estaba.` : '¿Salir del modo pruebas?')) return;
    PruebaStore.salir(); S.libro = null; location.reload();
  };
}
function verCambiosPrueba() {
  const { ch } = resumenCambios(); const L = S.libro;
  const nom = { Diario: 'Movimientos', Cuentas: 'Cuentas', Recurrentes: 'Automatizaciones', RepartoMes: 'Plan del mes', Config: 'Ajustes', Saldos: 'Cierres de saldos' };
  const mov = (r, extra = '') => `<li><div class="grow"><div class="t">${esc(r.concepto || '')}${extra}</div><div class="s">${esc(String(r.fecha || '').slice(0, 10))} · ${esc(L.nombre(String(r.haber)))} → ${esc(L.nombre(String(r.debe)))}</div></div><span class="amount">${eur(num(r.importe))}</span></li>`;
  const html = Object.entries(ch).map(([t, { upd, add }]) => {
    if (t !== 'Diario') return `<p class="small"><strong>${esc(nom[t] || t)}</strong>: ${add.length ? `${add.length} nuevo${add.length > 1 ? 's' : ''}` : ''}${add.length && upd.length ? ' y ' : ''}${upd.length ? `${upd.length} cambiado${upd.length > 1 ? 's' : ''}` : ''}</p>`;
    const borr = upd.filter((u) => truthy(u.ahora.borrado) && !truthy(u.antes.borrado)); const cam = upd.filter((u) => !borr.includes(u));
    return `${add.length ? `<h3>Movimientos nuevos (${add.length})</h3><ul class="list">${add.slice(0, 60).map((r) => mov(r)).join('')}</ul>${add.length > 60 ? `<p class="small muted">…y ${add.length - 60} más</p>` : ''}` : ''}
      ${cam.length ? `<h3>Movimientos cambiados (${cam.length})</h3><ul class="list">${cam.slice(0, 60).map((u) => mov(u.ahora, num(u.antes.importe) !== num(u.ahora.importe) ? ` <span class="chip">antes ${eur(num(u.antes.importe))}</span>` : String(u.antes.fecha).slice(0, 10) !== String(u.ahora.fecha).slice(0, 10) ? ` <span class="chip">antes ${esc(String(u.antes.fecha).slice(0, 10))}</span>` : '')).join('')}</ul>` : ''}
      ${borr.length ? `<h3>Movimientos borrados (${borr.length})</h3><ul class="list">${borr.slice(0, 60).map((u) => mov(u.antes)).join('')}</ul>` : ''}`;
  }).join('') || '<p class="muted">Aún no has cambiado nada.</p>';
  openModal(`<h2>Cambios en modo pruebas</h2><p class="small muted">Esto es lo que pasaría a tu hoja con «Pasar a mi hoja».</p>${html}<button class="btn block" data-close style="margin-top:12px">Cerrar</button>`);
}
async function aplicarPrueba() {
  const { n } = resumenCambios(); if (!n) return;
  if (!confirm(`¿Pasar ${n} cambio${n > 1 ? 's' : ''} a tu hoja?\n\nSi alguna fila ha cambiado en tu hoja mientras probabas (por ejemplo desde el móvil), esa no se pisa y te lo digo.`)) return;
  const modo = LS.get('mode');
  if (modo === 'google' && !auth.token()) { toast('Tu sesión de Google ha caducado: la renuevo y vuelve a pulsar «Pasar a mi hoja»'); setTimeout(() => auth.login('none'), 1200); return; }
  try {
    const real = modo === 'demo' ? new LocalStore() : new SheetsStore();
    if (modo !== 'demo' && !(await real.findSheet())) throw new Error('No encuentro tu hoja de Financito');
    toast('Pasando los cambios…');
    const { n: hechos, conflictos } = await PruebaStore.aplicar(real);
    PruebaStore.salir(); S.store = real; await reload(); render();
    if (conflictos.length) alert(`Pasados ${hechos} cambios. ${conflictos.length} no se pasaron porque esa fila había cambiado en tu hoja mientras probabas (o ya no existe). Revísalos a mano:\n\n${conflictos.slice(0, 15).map((c) => `· ${c.t}: ${c.fila.concepto || c.fila.nombre || c.fila.clave || c.fila.id}`).join('\n')}`);
    else toast(`✓ ${hechos} cambio${hechos === 1 ? '' : 's'} pasado${hechos === 1 ? '' : 's'} a tu hoja`);
  } catch (e) { fail(e); }
}

// ---------------- REVISIÓN (Informes → Revisión) ----------------
const revOk = () => new Set(String(S.libro.config.revision_ok || '').split('\n').filter(Boolean));
function hallazgos() { const ok = revOk(); const all = revisar(S.libro); return { all, vivos: all.filter((h) => !ok.has(h.key)), ok: all.filter((h) => ok.has(h.key)) }; }
function viewRevision() {
  view().innerHTML = `<div class="aj-back"><a class="btn sm" href="#/ajustes" id="revback">‹ Ajustes</a></div><h1>Revisión de errores</h1>
    <p class="small muted" style="margin-top:-6px">Busco cosas que suelen ser errores: duplicados, movimientos a mano que ya genera una automatización, automatizaciones repetidas o con cuentas cerradas, cuentas que no existen, bancos en negativo, importes o fechas imposibles y descuadres grandes. Lo que esté bien, márcalo como «no es un error» y no vuelve a salir.</p><div id="inf"></div>`;
  $('#revback').onclick = () => { S.ajTab = 'datos'; LS.set('aj_tab', 'datos'); };
  infRevision();
}
function infRevision() {
  const L = S.libro; const box = $('#inf'); const { vivos, ok } = hallazgos();
  const f = S.revFiltro || 'todo';
  const n = (lv) => vivos.filter((h) => h.nivel === lv).length;
  const lista = vivos.filter((h) => f === 'todo' || h.nivel === f);
  const byId = new Map(L.rows.map((r) => [String(r.id), r]));
  const origenTxt = (r) => (/^rec:/.test(r.origen) ? 'automático' : /^pres:/.test(r.origen) ? 'préstamo' : /^ext:/.test(r.origen || '') ? 'importado' : r.origen === 'cuadre' ? 'cierre' : /^rep:/.test(r.origen) ? 'reparto' : 'a mano');
  const movLi = (id, borrable) => { const r = byId.get(String(id)); if (!r) return ''; return `<li><div class="grow"><div class="t">${esc(r.concepto || '(sin concepto)')} <span class="chip">${origenTxt(r)}</span>${r.conciliado ? ' <span class="chip ok">conciliado</span>' : ''}</div><div class="s">${esc(r.fecha || 'sin fecha')} · ${esc(L.nombre(r.haber))} → ${esc(L.nombre(r.debe))}</div></div><span class="amount">${eur(r.importe)}</span><button class="btn sm" data-ed="${esc(r.id)}">Editar</button>${borrable ? `<button class="btn sm danger" data-del="${esc(r.id)}">Borrar</button>` : ''}</li>`; };
  const card = (h, i, dim) => `<div class="card rev ${dim ? 'dim' : ''}"><div class="row" style="gap:8px;align-items:flex-start"><span class="chip ${NIVEL[h.nivel][1]}">${NIVEL[h.nivel][0]}</span><strong class="grow">${esc(h.titulo)}</strong></div>
    <p class="small" style="margin:6px 0">${esc(h.texto)}</p>
    ${h.ids.length ? `<ul class="list">${h.ids.slice(0, 12).map((id) => movLi(id, h.borrables)).join('')}</ul>${h.ids.length > 12 ? `<p class="small muted">…y ${h.ids.length - 12} más</p>` : ''}` : ''}
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">${h.rec ? `<button class="btn sm" data-rec="${esc(h.rec)}">Abrir automatización</button>` : ''}${h.rec2 ? `<button class="btn sm" data-rec="${esc(h.rec2)}">Abrir la otra</button>` : ''}${h.confirmar ? '<button class="btn sm primary" data-conf>Confirmar ahora</button>' : ''}${h.tipo === 'negativo' || h.tipo === 'descuadre' || h.tipo === 'cerradasaldo' ? '<button class="btn sm" data-cz>Ir al cierre de saldos</button>' : ''}<span class="grow"></span>
    ${dim ? `<button class="btn sm" data-unok="${i}">Volver a mostrar</button>` : `<button class="btn sm" data-ok="${i}">No es un error</button>`}</div></div>`;
  box.innerHTML = `<div class="kpis g3"><div class="kpi"><div class="l">Errores</div><div class="v ${n('error') ? 'neg' : 'pos'}">${n('error')}</div></div><div class="kpi"><div class="l">Para revisar</div><div class="v">${n('aviso')}</div></div><div class="kpi"><div class="l">Para saber</div><div class="v">${n('info')}</div></div></div>
    <div class="seg mini" style="margin:12px 0">${[['todo', 'Todo'], ['error', 'Errores'], ['aviso', 'Revisa'], ['info', 'Para saber']].map(([k, l]) => `<button data-rf="${k}" class="${f === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${lista.length ? lista.map((h) => card(h, vivos.indexOf(h), false)).join('') : `<div class="card center"><div style="font-size:32px">✨</div><strong>${vivos.length ? 'Nada en este filtro' : 'No encuentro nada raro'}</strong><p class="small muted" style="margin-bottom:0">Busco duplicados, automáticos que se pisan con lo apuntado a mano, cuentas que no existen o cerradas, bancos en negativo, importes o fechas imposibles y descuadres grandes.</p></div>`}
    ${ok.length ? `<details class="card" style="margin-top:12px"><summary>Marcados como «no es un error» (${ok.length})</summary>${ok.map((h, i) => card(h, i, true)).join('')}</details>` : ''}`;
  const guardarOk = async (set) => { try { await setConfig('revision_ok', [...set].join('\n')); await reload(); infRevision(); } catch (e) { fail(e); } };
  $$('[data-rf]', box).forEach((b) => { b.onclick = () => { S.revFiltro = b.dataset.rf; infRevision(); }; });
  $$('[data-ok]', box).forEach((b) => { b.onclick = () => { const set = revOk(); set.add(vivos[Number(b.dataset.ok)].key); guardarOk(set); }; });
  $$('[data-unok]', box).forEach((b) => { b.onclick = () => { const set = revOk(); set.delete(ok[Number(b.dataset.unok)].key); guardarOk(set); }; });
  $$('[data-ed]', box).forEach((b) => { b.onclick = () => editEntry(b.dataset.ed); });
  $$('[data-del]', box).forEach((b) => { b.onclick = async () => { const r = byId.get(b.dataset.del); if (!r || !confirm(`¿Borrar «${r.concepto}» (${eur(r.importe)}, ${r.fecha})?`)) return; try { await updateRows('Diario', [{ ...r, borrado: 1 }]); infRevision(); toastUndo(`Borrado: ${r.concepto || 'movimiento'}`, () => S.store.update('Diario', [r])); } catch (e) { fail(e); } }; });
  $$('[data-rec]', box).forEach((b) => { b.onclick = () => editRecurrente(b.dataset.rec); });
  $$('[data-conf]', box).forEach((b) => { b.onclick = abrirConfirmar; });
  $$('[data-cz]', box).forEach((b) => { b.onclick = () => { S.movTab = 'cuadre'; location.hash = '#/diario'; }; });
}

// ---------------- PREVISIÓN DE CAJA (en Mes, solo el mes en curso) ----------------
function previsionHtml(m) {
  const L = S.libro; if (m !== ym(todayISO())) return '';
  const p = L.prevision(); if (!p) return '';
  return `<details class="card prev"><summary><span class="grow">A fin de mes, <strong>${esc(p.nombre)}</strong> tendrá unos</span><strong class="${p.fin < 0 ? 'neg' : ''}">${eur(p.fin, 0)}</strong></summary>
    <ul class="list" style="margin-top:8px"><li><div class="grow">Saldo hoy</div><strong>${eur(p.saldo)}</strong></li>
      ${p.items.map((x) => `<li><div class="grow"><div class="t">${esc(x.label)}</div>${x.cuando ? `<div class="s">${esc(x.cuando)}</div>` : ''}</div><span class="amount ${x.v < 0 ? 'neg' : 'pos'}">${x.v > 0 ? '+' : ''}${eur(x.v)}</span></li>`).join('') || '<li class="muted">No queda nada previsto este mes.</li>'}</ul>
    <p class="small muted" style="margin-bottom:0">Solo cuenta lo que ya está decidido: automáticos que faltan por pasar, pendientes de pago o cobro que vencen este mes, traspasos del reparto sin hacer y lo que tu plan espera ingresar. No adivina gastos del día a día: los que hagas desde esta cuenta bajarán la cifra.</p></details>`;
}

// ---------------- REGLAS DE IMPORTACIÓN (Ajustes → Automático) ----------------
function reglasHtml() {
  const L = S.libro; const rs = reglasImp(L); const ap = aprendido(L).filter((a) => !rs.some((r) => a.clave.includes(r.txt.toLowerCase()))).slice(0, 40);
  return `<h2>Reglas de importación</h2><div class="card">
    <ul class="list">${rs.map((r, i) => `<li class="tap" data-regla="${i}"><div class="grow"><div class="t">«${esc(r.txt)}»</div><div class="s">→ ${emojiFor(L.byCode[r.cuenta])} ${esc(L.nombre(r.cuenta))}</div></div><span>›</span></li>`).join('') || '<li class="muted">Aún no tienes reglas propias.</li>'}</ul>
    <button class="btn block" id="addregla" style="margin-top:8px">Añadir regla</button>
    <details style="margin-top:10px"><summary class="small muted">Lo que ha aprendido solo de tus movimientos (${ap.length})</summary>
      <ul class="list">${ap.map((a, i) => `<li><div class="grow"><div class="t">«${esc(a.clave)}»</div><div class="s">→ ${esc(L.nombre(a.cuenta))} · ${a.veces} veces${a.dudas ? ' · a veces otra' : ''}</div></div><button class="btn sm" data-fijar="${i}">Fijar o cambiar</button></li>`).join('') || '<li class="muted">Nada todavía.</li>'}</ul></details>
    <p class="small muted" style="margin-bottom:0">Al importar un extracto, si el concepto del banco contiene el texto de una regla, se propone esa cuenta. Tus reglas mandan sobre lo aprendido. Siempre puedes cambiarlo movimiento a movimiento.</p></div>`;
}
function editRegla(i, base) {
  const L = S.libro; const rs = reglasImp(L); const r = i !== null ? rs[i] : (base || { txt: '', cuenta: '' });
  formModal({
    title: i !== null ? 'Editar regla' : 'Nueva regla de importación',
    fields: [{ key: 'txt', label: 'Si el concepto del banco contiene…', required: true, placeholder: 'Ej.: plenergy' }, { key: 'cuenta', label: 'Proponer', type: 'account', filter: (c) => isGasto(c) || isIngreso(c) || isPayer(c), required: true }],
    values: r,
    onSave: async (d) => { const list = rs.slice(); const nueva = { txt: String(d.txt).trim(), cuenta: d.cuenta }; if (i !== null) list[i] = nueva; else list.unshift(nueva); await setConfig('reglas_imp', reglasTxt(list)); await reload(); },
    onDelete: i !== null ? async () => { await setConfig('reglas_imp', reglasTxt(rs.filter((_, k) => k !== i))); await reload(); } : undefined,
  });
}

// ---------------- PENDIENTES (tarjeta de Inicio): te deben, pendiente de cobro y de pago ----------------
function pendientesHtml() {
  const L = S.libro; if (!L.inicio) return '';
  const md = round2(L.balanceToDate(CTA.meDeben)); const co = round2(L.balanceToDate(CTA.cobrar)); const pa = Math.abs(round2(L.balanceToDate(CTA.pagar)));
  const li = [
    Math.abs(md) >= 0.01 && `<li><span class="pk-ic">🤝</span><div class="grow"><div class="t">Te deben</div><div class="s">de gastos que pagaste tú y compartes</div></div><span class="amount">${eur(md)}</span><button class="btn sm primary" id="cobromd">Me lo han devuelto</button></li>`,
    Math.abs(co) >= 0.01 && `<li class="tap" data-bell><span class="pk-ic">⏳</span><div class="grow"><div class="t">Pendiente de cobro</div><div class="s">ya cuenta como ingreso; entra en el banco al confirmarlo</div></div><span class="amount pos">${eur(co)}</span></li>`,
    Math.abs(pa) >= 0.01 && `<li class="tap" data-bell><span class="pk-ic">⏳</span><div class="grow"><div class="t">Pendiente de pago</div><div class="s">ya cuenta como gasto; sale del banco al confirmarlo</div></div><span class="amount">${eur(pa)}</span></li>`,
  ].filter(Boolean);
  return li.length ? `<h2>Pendiente</h2><div class="card"><ul class="list">${li.join('')}</ul></div>` : '';
}
function cobrarMeDeben() {
  const L = S.libro; const md = round2(L.balanceToDate(CTA.meDeben));
  const movs = L.activeRows.filter((r) => r.debe === CTA.meDeben).sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 5);
  formModal({
    title: 'Me lo han devuelto', saveLabel: 'Apuntar cobro',
    extra: `<p class="small muted" style="margin-top:-4px">Te deben ${eur(md)} en total. Lo último: ${movs.map((r) => `${esc(r.concepto.replace(' (parte que me deben)', ''))} ${eur(r.importe)}`).join(' · ') || '—'}. No es un ingreso: es dinero tuyo que vuelve.</p>`,
    fields: [{ key: 'importe', label: 'Importe €', type: 'number', required: true }, { key: 'debe', label: 'Entra en', type: 'account', filter: isMoney, required: true }, { key: 'concepto', label: 'Concepto' }, { key: 'fecha', label: 'Fecha', type: 'date', required: true }],
    values: { importe: md, debe: L.principal, concepto: 'Me devuelven su parte', fecha: todayISO() },
    onSave: async (d) => { await S.store.add('Diario', [newEntry({ fecha: d.fecha, concepto: d.concepto || 'Me devuelven su parte', debe: d.debe, haber: CTA.meDeben, importe: round2(d.importe), clase: 'traspaso' })]); await reload(); },
  });
}

// ---------------- SALUD FINANCIERA (tarjeta de Inicio) ----------------
// Cada ratio con su semáforo y, al tocarlo, de dónde sale. Los umbrales son orientativos, no una norma.
function saludHtml() {
  const L = S.libro; const s = L.salud(); if (s.meses < 2) return '';
  const pc = (v) => `${fmt(v * 100, 0)} %`; const sem = (v, bien, regular, alreves = false) => (v === null ? '' : (alreves ? v <= bien : v >= bien) ? 'ok' : (alreves ? v <= regular : v >= regular) ? 'warn' : 'neg');
  const items = [
    s.tasaAhorro !== null && ['Tasa de ahorro', pc(s.tasaAhorro), sem(s.tasaAhorro, 0.2, 0.1), `De cada 100 € que entran, guardas ${fmt(s.tasaAhorro * 100, 0)}. Media de tus últimos ${s.meses} meses completos: ingresas ${eur(s.ingresoMes, 0)} y gastas ${eur(s.gastoMes, 0)} al mes (con imprevistos; sin revalorizaciones ni descuadres). Orientativo: 20 % o más es muy buen ritmo; menos del 10 %, justo.`],
    s.colchon !== null && ['Colchón', `${fmt(s.colchon, 1)} meses`, sem(s.colchon, 6, 3), `Con los ${eur(s.liquido, 0)} que tienes en bancos y efectivo (sin contar inversiones) cubrirías ${fmt(s.colchon, 1)} meses de tu gasto medio (${eur(s.gastoMes, 0)} al mes). Orientativo: de 3 a 6 meses.`],
    s.fijos !== null && ['Gastos fijos', pc(s.fijos), sem(s.fijos, 0.35, 0.5, true), `Tus gastos fijos se llevan ${pc(s.fijos)} de lo que ingresas. Cuanto más bajo, más margen tienes si un mes entra menos. Orientativo: por debajo del 35 %, cómodo; por encima del 50 %, apretado.`],
    s.deuda !== null && ['Deuda', pc(s.deuda), sem(s.deuda, 0.3, 0.6, true), `Debes ${pc(s.deuda)} de lo que tienes (deudas ÷ todo tu activo, incluidos piso y coche).`],
    s.libertad !== null && s.invertido > 0 && ['Libertad financiera', pc(s.libertad), '', `Si sacaras cada año un 4 % de los ${eur(s.invertido, 0)} que tienes invertidos, cubrirías ${pc(s.libertad)} de tu gasto anual (${eur(s.gastoMes * 12, 0)}). El 4 % es una regla orientativa muy usada, no una garantía.`],
    s.patrimonioVar !== null && ['Patrimonio', `${s.patrimonioVar >= 0 ? '+' : ''}${eur(s.patrimonioVar, 0)}`, s.patrimonioVar >= 0 ? 'ok' : 'neg', `Tu patrimonio neto es ${eur(s.patrimonio, 0)}. Ha variado ${eur(s.patrimonioVar, 0)} desde el cierre de ${MESES_LARGOS_MES(s.desde)}, contando ahorro, revalorizaciones y amortizaciones.`],
  ].filter(Boolean);
  if (!items.length) return '';
  return `<h2>Salud financiera</h2><div class="card salud">${items.map(([l, v, c, ayuda]) => `<details><summary><span class="dot ${c}"></span><span class="grow">${l}</span><strong>${v}</strong></summary><p class="small muted">${esc(ayuda)}</p></details>`).join('')}</div>`;
}

const VERSION = 92; // la misma que CACHE en sw.js

// ---------------- INICIO ----------------
function viewInicio() {
  const L = S.libro; const mes = ym(todayISO()); const prev = addMonths(mes, -1);
  const g = L.gastoMes(mes); const gp = L.gastoMes(prev);
  const ingresos = L.ingresoMes(mes);
  const bal = L.balance(mes);
  const tes = L.inicio ? L.cuentas.filter((c) => (isMoney(c) || kindOf(c) === 'deuda') && Math.abs(L.balanceToDate(c.codigo)) > 0.004) : [];
  const sob = L.presupuesto(mes).filter((p) => L.kind(p.code) === 'gasto');
  const last = [...L.activeRows].sort((a, b) => (b.fecha + b.creado).localeCompare(a.fecha + a.creado)).slice(0, 6);
  const diff = g.total - gp.total;
  const top = Object.entries(g.porCuenta).sort((a, b) => b[1] - a[1]).slice(0, 6);

  view().innerHTML = `
    ${S.autoMsg ? `<div class="banner">⚙ ${esc(S.autoMsg)}</div>` : ''}
    ${S.store.kind === 'demo' ? '<div class="banner warn">Estás en modo demo: los datos son de ejemplo y solo se guardan en este navegador.</div>' : ''}
    ${(() => { const v = hallazgos().vivos.filter((h) => h.nivel !== 'info'); const e = v.filter((h) => h.nivel === 'error').length; return v.length ? `<a class="banner ${e ? 'warn' : ''}" href="#/revision" style="display:block;text-decoration:none">🩺 La revisión ha encontrado ${e ? `${e} error${e > 1 ? 'es' : ''}${v.length > e ? ` y ${v.length - e} cosa${v.length - e > 1 ? 's' : ''} para revisar` : ''}` : `${v.length} cosa${v.length > 1 ? 's' : ''} para revisar`} →</a>` : ''; })()}
    ${(() => { const u = L.config.ultima_copia; const d = u ? Math.round((Date.parse(todayISO()) - Date.parse(u)) / 864e5) : null; if (S.store.kind === 'demo' || L.activeRows.length < 30 || (d !== null && d <= 30)) return ''; return `<a class="banner" href="#/ajustes" data-ajgo="datos" style="display:block;text-decoration:none">💾 ${d === null ? 'Aún no has hecho ninguna copia de seguridad' : `Hace ${d} días de tu última copia de seguridad`}: hazla en un toque →</a>`; })()}
    <h1 style="text-transform:capitalize">${esc(mesLargo(mes))}</h1>
    ${(() => { const P = L.planMes(mes); if (P.previo) return ''; if (!P.hasPlan && L.fuentePlan(mes)) return `<a class="banner" href="#/mes" style="display:block;text-decoration:none">📝 Prepara el plan de ${esc(MESES_LARGOS_MES(mes))}: copia el del mes anterior y ajústalo →</a>`; return P.pendientes.length ? `<a class="banner" href="#/mes" style="display:block;text-decoration:none">📬 Reparto de ${esc(MESES_LARGOS_MES(mes))} pendiente: ${P.pendientes.length} traspaso${P.pendientes.length > 1 ? 's' : ''} por ${eur(P.pendientes.reduce((s2, l) => s2 + l.plan, 0), 0)} →</a>` : ''; })()}
    <div class="kpis g4">
      <div class="kpi"><div class="lbl">Gasto corriente del mes</div><div class="val">${eur(g.total)}</div><div class="sub">${gp.total ? `${diff >= 0 ? '+' : ''}${eur(diff, 0)} vs ${MESES[Number(prev.slice(5)) - 1].toLowerCase()} (${eur(gp.total, 0)})` : 'sin imprevistos ni amortizaciones'}</div></div>
      <div class="kpi"><div class="lbl">Ingresos del mes</div><div class="val">${eur(ingresos, 0)}</div>${(() => { const res = round2(L.pyg(mes.slice(0, 4)).resultado[Number(mes.slice(5)) - 1]); return `<div class="sub">Resultado: <span class="${cls(res)}">${eur(res, 0)}</span></div>`; })()}</div>
      <div class="kpi"><div class="lbl">Invertido este mes</div><div class="val">${eur(L.invertido(`${mes}-01`, `${mes}-31`), 0)}</div><div class="sub">${ingresos > 0 ? `${fmt((L.invertido(`${mes}-01`, `${mes}-31`) / ingresos) * 100, 0)} % de lo que entra` : 'a tus cuentas de inversión'}</div></div>
      <div class="kpi"><div class="lbl">Patrimonio neto</div><div class="val">${L.inicio ? eur(bal.patrimonioNeto, 0) : '—'}</div><div class="sub">${L.inicio ? 'lo que tienes − lo que debes' : 'falta meter saldos iniciales'}</div></div>
    </div>

    ${sob.length ? `<h2>Límites de ${esc(MESES[Number(mes.slice(5)) - 1].toLowerCase())}</h2><div class="card">${sobresHtml(sob.slice(0, 6))}<div style="margin-top:8px"><a href="#/mes" class="small">Ver el mes completo →</a></div></div>` : ''}

    ${top.length ? `<h2>En qué se va este mes</h2><div class="card"><ul class="list">${top.map(([c, v]) => `<li><div class="grow"><div class="t">${esc(L.nombre(c))}</div><div class="bar"><span style="width:${Math.min(100, (v / (top[0][1] || 1)) * 100)}%"></span></div></div><div class="amount">${eur(v)}</div></li>`).join('')}</ul></div>` : ''}

    ${pendientesHtml()}
    ${saludHtml()}
    <a class="card tap calc-link" href="#/calc"><span class="pk-ic">🧮</span><div class="grow"><div class="t">Calculadoras</div><div class="s">¿Me lo puedo permitir? · anti-impulso · hipoteca · interés compuesto · libertad financiera</div></div><span>›</span></a>
    <a class="card tap calc-link" href="#/ia"><span class="pk-ic">✨</span><div class="grow"><div class="t">Asistente</div><div class="s">Pregunta por tus números: comparar periodos, en qué se va, ¿me lo puedo permitir?</div></div><span class="muted">›</span></a>
    <a class="card tap calc-link" href="#/ayuda"><span class="pk-ic">📖</span><div class="grow"><div class="t">Guía</div><div class="s">Cómo se usa cada parte de Financito</div></div><span class="muted">›</span></a>

    <h2>Tus cuentas</h2>
    ${L.inicio ? `<div class="card"><ul class="list">${tes.map((c) => { const s = L.balanceToDate(c.codigo); return `<li class="tap" data-cta="${esc(c.codigo)}"><div class="grow"><div class="t">${esc(c.nombre)}</div><div class="s">${esc(displayGroup(c))}</div>${c.notas ? `<div class="cta-nota">📝 ${esc(c.notas)}</div>` : ''}</div><div class="amount ${s < 0 ? 'neg' : ''}">${eur(s)}</div></li>`; }).join('') || '<li class="muted">Sin saldo en ninguna cuenta</li>'}</ul></div>`
    : '<div class="card"><p style="margin:0 0 10px">Para ver cuánto tienes en cada banco, mete los saldos que tienes hoy (o el día que empieces a usar Financito).</p><button class="btn primary block" id="goap">Introducir saldos iniciales</button></div>'}

    <h2>Últimos movimientos</h2>
    <div class="card">${last.length ? `<ul class="list">${last.map((r) => rowItem(r)).join('')}</ul>` : '<div class="empty">Aún no hay movimientos. Pulsa <strong>+</strong> para apuntar el primero.</div>'}</div>
  `;
  $$('[data-inf]').forEach((a) => a.addEventListener('click', () => { S.informe = a.dataset.inf; }));
  $('#cobromd')?.addEventListener('click', cobrarMeDeben);
  $$('[data-bell]').forEach((x) => { x.onclick = () => { S.apuntar = 'pendientes'; location.hash = '#/apuntar'; }; }); // «Pendiente de pago/cobro» lleva a Apuntar → Pendientes
  $$('[data-ajgo]').forEach((a) => a.addEventListener('click', () => { S.ajTab = a.dataset.ajgo; S.ajSec = null; LS.set('aj_tab', S.ajTab); }));
  $$('[data-cta]').forEach((li) => { li.onclick = () => { S.diario = { ...S.diario, cuenta: li.dataset.cta, mes: '', q: '' }; location.hash = '#/diario'; }; });
  $('#goap')?.addEventListener('click', apertura);
  bindRowItems();
  S.autoMsg = '';
}

function sobresHtml(list) {
  return `<ul class="list">${list.map((p) => {
    const pct = Math.max(0, p.pct); const state = pct > 1 ? 'over' : pct > 0.85 ? 'near' : '';
    return `<li class="tap" data-sobre="${esc(p.id)}"><div class="grow"><div class="row between"><span class="t">${esc(p.nombre)}${p.general ? '' : ' <span class="chip">solo este mes</span>'}</span><span class="small ${p.resto < 0 ? 'neg' : 'muted'}">${p.resto < 0 ? `te pasas ${eur(-p.resto)}` : `quedan ${eur(p.resto)}`}</span></div>
      <div class="bar ${state}"><span style="width:${Math.min(100, pct * 100)}%"></span></div><div class="s">${eur(p.real)} de ${eur(p.asignado)}</div></div></li>`;
  }).join('')}</ul>`;
}

function rowItem(r) {
  const L = S.libro;
  const chip = ['imprevisto', 'patrimonial', 'amortizacion', 'apertura', 'ajuste', 'traspaso', 'historico'].includes(r.clase) ? `<span class="chip ${esc(r.clase)}">${esc(CLASES[r.clase] || r.clase)}</span>` : '';
  return `<li class="tap" data-id="${esc(r.id)}"><div class="grow"><div class="t">${esc(r.concepto || '(sin concepto)')}</div>
    <div class="s">${esc(L.nombre(r.haber))} → ${esc(L.nombre(r.debe))} · ${esc(r.fecha.slice(8, 10))}/${esc(r.fecha.slice(5, 7))} ${chip}</div></div>
    <div class="amount ${amountCls(r, L)}">${eur(r.importe)}</div></li>`;
}
function bindRowItems(root = view()) {
  $$('li[data-id]', root).forEach((li) => { li.onclick = () => editEntry(li.dataset.id); });
  $$('li[data-sobre]', root).forEach((li) => { li.onclick = () => editSobre(li.dataset.sobre); });
}

// ---------------- APUNTAR ----------------
// id, nombre y nombre corto (el del móvil: las seis caben en dos filas, sin deslizar)
const PLANTILLAS = [
  ['gasto', 'Gasto', 'Gasto'], ['ingreso', 'Ingreso', 'Ingreso'], ['traspaso', 'Traspaso', 'Traspaso'], ['pendientes', 'Pendientes', 'Pendientes'], ['activo', 'Compra de activo', 'Activo'], ['libre', 'Asiento libre', 'Libre'],
];
// lo que está apuntado como gasto o ingreso pero aún no ha pasado por el banco (411 por pagar, 431 por cobrar), venza cuando venza
const pendientesAbiertos = (L) => L.activeRows.filter((r) => !truthy(r.confirmado) && (r.haber === CTA.pagar || r.debe === CTA.cobrar))
  .sort((a, b) => (/^pdte:/.test(a.origen || '') ? a.origen.split(':')[1] : a.fecha).localeCompare(/^pdte:/.test(b.origen || '') ? b.origen.split(':')[1] : b.fecha));
const apTabsHtml = (t, L) => { const n = pendientesAbiertos(L).length + (Math.abs(round2(L.balanceToDate(CTA.meDeben))) >= 0.01 ? 1 : 0);
  return `<div class="calc-tabs" role="tablist">${PLANTILLAS.map(([k, l, c]) => `<button role="tab" data-t="${k}" class="${k === t ? 'on' : ''}" aria-label="${esc(l)}"><span class="largo">${esc(l)}</span><span class="corto">${esc(c)}</span>${k === 'pendientes' && n ? ` <span class="tab-n">${n}</span>` : ''}</button>`).join('')}</div>`; };
const bindApTabs = () => $$('.calc-tabs [data-t]').forEach((b) => { b.onclick = () => { S.apuntar = b.dataset.t; viewApuntar(); }; });

// Apuntar → Pendientes: todo lo que queda por pagar, por cobrar y lo que te deben, en un sitio, para liquidarlo cuando se quiera (también antes de que venza).
function viewPendientes() {
  const L = S.libro; const rows = pendientesAbiertos(L); const pagar = rows.filter((r) => r.haber === CTA.pagar); const cobrar = rows.filter((r) => r.debe === CTA.cobrar);
  const md = round2(L.balanceToDate(CTA.meDeben)); const suma = (rs) => round2(rs.reduce((t, r) => t + Number(r.importe || 0), 0));
  const bancoDe = (r) => { const q = L.liquidacion(r); return q ? (r.haber === CTA.pagar ? q.haber : q.debe) : L.principal; };
  const vence = (r) => (/^pdte:/.test(r.origen || '') ? r.origen.split(':')[1] : '');
  const li = (r) => { const v = vence(r); const tarde = v && v < todayISO(); const esPago = r.haber === CTA.pagar;
    return `<li><span class="pk-ic">${emojiFor(L.byCode[esPago ? r.debe : r.haber])}</span>
      <div class="grow"><div class="t">${esc(r.concepto)}</div><div class="s">${v ? `<span class="${tarde ? 'neg' : ''}">${tarde ? 'venció' : 'vence'} el ${esc(shortDate(v))}</span>` : `apuntado el ${esc(shortDate(r.fecha))}`} · ${esPago ? 'sale de' : 'entra en'} ${esc(L.nombre(bancoDe(r)))}</div></div>
      <div class="amount ${esPago ? '' : 'pos'}">${eur(r.importe)}</div>
      <div class="cf-btns"><button class="btn sm primary" data-liq="${esc(r.id)}" title="${esPago ? 'Pagado hoy, tal cual' : 'Cobrado hoy, tal cual'}">✓</button><button class="btn sm" data-liqed="${esc(r.id)}" title="Otro importe, otro día u otro banco">✎</button></div></li>`; };
  // saldo de las cuentas puente que no corresponde a ninguna fila abierta (p. ej. pendientes confirmados sin liquidar en versiones anteriores)
  const sueltoP = round2(Math.abs(round2(L.balanceToDate(CTA.pagar))) - suma(pagar)); const sueltoC = round2(round2(L.balanceToDate(CTA.cobrar)) - suma(cobrar));
  const bloque = (titulo, rs, vacio) => `<h2>${titulo}${rs.length ? ` <span class="small muted" style="font-weight:400">· ${eur(suma(rs))}</span>` : ''}</h2><div class="card">${rs.length ? `<ul class="list cf-list">${rs.map(li).join('')}</ul>` : `<div class="empty small">${vacio}</div>`}</div>`;
  view().innerHTML = `${apTabsHtml('pendientes', L)}
    <div class="flow" style="margin-top:12px">ℹ Lo que ya cuenta como gasto o ingreso pero aún no ha pasado por el banco. ✓ lo liquida hoy tal cual; ✎ si fue otro importe, otro día u otro banco. No hace falta esperar al vencimiento.</div>
    ${bloque('Por pagar', pagar, 'Nada pendiente de pago.')}
    ${Math.abs(sueltoP) >= 0.01 ? `<p class="small muted" style="margin:6px 2px 0">Además, «Pendiente de pago» tiene ${eur(sueltoP)} que no corresponden a ninguna de estas filas. <a href="#/diario" id="pdmayorp">Ver sus movimientos</a></p>` : ''}
    ${bloque('Por cobrar', cobrar, 'Nada pendiente de cobro.')}
    ${Math.abs(sueltoC) >= 0.01 ? `<p class="small muted" style="margin:6px 2px 0">Además, «Pendiente de cobro» tiene ${eur(sueltoC)} que no corresponden a ninguna de estas filas. <a href="#/diario" id="pdmayorc">Ver sus movimientos</a></p>` : ''}
    ${Math.abs(md) >= 0.01 ? `<h2>Te deben</h2><div class="card"><ul class="list"><li><span class="pk-ic">🤝</span><div class="grow"><div class="t">De gastos compartidos</div><div class="s">lo que pagaste tú por otros</div></div><span class="amount">${eur(md)}</span><button class="btn sm primary" id="cobromd">Me lo han devuelto</button></li></ul></div>` : ''}
    <p class="small muted" style="margin-top:12px">Para apuntar algo como pendiente: en Gasto o Ingreso, «¿Aún no lo has pagado/cobrado?».</p>`;
  bindApTabs();
  const rowOf = (id) => L.rows.find((x) => String(x.id) === String(id));
  // liquida una fila: crea el pago o cobro (fecha y banco dados) y marca la fila como confirmada, con el importe real si cambió
  const liquidar = async (r, { importe = r.importe, fecha = todayISO(), banco } = {}) => {
    const nr = { ...r, importe: round2(num(importe)), confirmado: 1 }; const q = L.liquidacion(nr, fecha);
    if (q) { if (banco) { if (nr.haber === CTA.pagar) q.haber = banco; else q.debe = banco; } await asegurarCuentas(CTA.cobrar, CTA.pagar); await S.store.add('Diario', [{ ...newEntry(q), origen: q.origen, confirmado: 1 }]); }
    await S.store.update('Diario', [nr]); await reload();
  };
  $$('[data-liq]').forEach((b) => { b.onclick = async () => { const r = rowOf(b.dataset.liq); b.disabled = true; try { await liquidar(r); toast(r.haber === CTA.pagar ? 'Pagado' : 'Cobrado'); if (location.hash === '#/apuntar') viewApuntar(); } catch (e) { b.disabled = false; fail(e); } }; });
  $$('[data-liqed]').forEach((b) => { b.onclick = () => { const r = rowOf(b.dataset.liqed); const esPago = r.haber === CTA.pagar;
    formModal({ title: r.concepto, saveLabel: esPago ? 'Dar por pagado' : 'Dar por cobrado',
      extra: `<p class="small muted" style="margin-top:-4px">El ${esPago ? 'gasto' : 'ingreso'} se queda en su fecha (${esc(shortDate(r.fecha))}); aquí pones cómo pasó por el banco.</p>`,
      fields: [{ key: 'importe', label: 'Importe real €', type: 'number', required: true }, { key: 'fecha', label: esPago ? 'Día en que lo pagas' : 'Día en que lo cobras', type: 'date', required: true }, { key: 'banco', label: esPago ? 'Sale de' : 'Entra en', type: 'account', filter: isMoney, required: true }],
      values: { importe: r.importe, fecha: todayISO(), banco: bancoDe(r) },
      onSave: async (d) => { await liquidar(r, d); } }); }; });
  $('#cobromd')?.addEventListener('click', cobrarMeDeben);
  const alMayor = (code) => (e) => { e.preventDefault(); S.movTab = 'mayor'; S.mayorCuenta = code; location.hash = '#/diario'; };
  $('#pdmayorp')?.addEventListener('click', alMayor(CTA.pagar)); $('#pdmayorc')?.addEventListener('click', alMayor(CTA.cobrar));
}
function viewApuntar() {
  const t = S.apuntar; const L = S.libro; S.verCodigos = t === 'libre';
  if (t === 'pendientes') { viewPendientes(); return; }
  const last = (k, def) => LS.get(`last_${t}_${k}`) || def;
  // cuenta de pago más usada en los últimos movimientos (si no, Mediolanum o la primera de tesorería)
  const freq = {}; L.activeRows.slice(-200).forEach((r) => { if (L.byCode[r.haber] && isTes(L.byCode[r.haber])) freq[r.haber] = (freq[r.haber] || 0) + 1; });
  const firstTes = Object.entries(freq).sort((a, b) => b[1] - a[1])[0]?.[0] || (L.byCode['5721'] ? '5721' : L.cuentas.find(isTes)?.codigo || '');
  const flows = {
    gasto: 'Pagas algo desde uno de tus bancos.',
    ingreso: 'Te entra dinero en uno de tus bancos (nómina, venta…).',
    traspaso: 'Mueves dinero entre tus cuentas (reparto, ahorro a Trade Republic…). No es gasto ni ingreso.',
    activo: 'Compras algo que conserva valor (piso, coche, patinete…). No cuenta como gasto; si lo amortizas, se reparte en meses.',
    libre: 'Modo contable: eliges tú la cuenta de debe y la de haber.',
  };
  let body = '';
  const fecha = `<div class="field"><label class="lbl" for="f_fecha">Fecha</label><input type="date" id="f_fecha" name="fecha" value="${todayISO()}" required></div>`;
  // formulario recogido (pedido del usuario: que quepa sin deslizar en el móvil): importe y concepto en una fila, las dos cuentas en dos columnas,
  // y lo opcional (compartir, pagar luego, notas) como pastillas que se despliegan
  const importe = `<div class="ap-top"><div class="field"><label class="lbl" for="f_importe">Importe</label><input class="bigamount" type="text" inputmode="decimal" id="f_importe" name="importe" placeholder="0,00 €" autocomplete="off" required></div>`;
  const concepto = (ph) => `<div class="field"><label class="lbl" for="f_concepto">Concepto</label><input type="text" id="f_concepto" name="concepto" placeholder="${esc(ph)}" autocomplete="off"></div></div>`;
  const dos = (a, b) => `<div class="ap-two">${a}${b}</div>`;
  const sel = (name, label, filter, def, createKind) => pickerField(name, label, filter, def, { createKind });
  const notasD = '<details><summary>📝 Notas</summary><textarea name="notas" style="margin-top:8px"></textarea></details>';
  const extras = (...ds) => `<div class="ap-extras">${ds.join('')}</div>`; const notas = extras(notasD);

  if (t === 'gasto') {
    const gastosCorr = L.cuentas.filter((c) => c.grupo === 'Gastos variables' && c.activa !== 0);
    if (!gastosCorr.length) gastosCorr.push(...L.cuentas.filter((c) => c.tipo === 'gasto' && c.activa !== 0).slice(0, 6));
    const defCat = last('debe', gastosCorr[0]?.codigo || '');
    body = `${importe}${concepto('Lidl, gasolina, cena…')}
      ${dos(sel('debe', 'Categoría', isGasto, defCat, 'gasto'), sel('haber', 'Pagado con', isMoney, last('haber', firstTes)))}
      <div class="ap-two">${fecha}<div class="field"><label class="lbl">&nbsp;</label><label class="check"><input type="checkbox" name="imprevisto"> Imprevisto</label></div></div>
      ${extras(`<details id="compbox"><summary>🤝 Compartir</summary><p class="small muted" style="margin:8px 0 0">Te devolverán una parte.</p>
        <div class="row" style="gap:8px;margin-top:8px;align-items:flex-end"><div class="field grow" style="margin:0"><label class="lbl" for="f_dev">Me devolverán €</label><input type="text" inputmode="decimal" id="f_dev" name="devuelven" placeholder="0,00" autocomplete="off"></div><button type="button" class="btn sm" id="devmitad">La mitad</button><button type="button" class="btn sm" id="devtodo">Todo</button></div>
        <div class="hint" id="devhint">Como gasto cuenta solo tu parte. El resto queda en «Te deben» hasta que te lo devuelvan. Si te lo devuelven todo, no cuenta como gasto.</div></details>`,
      `<details id="pdtebox"><summary>⏳ Pagar luego</summary><p class="small muted" style="margin:8px 0 0">Lo debes y lo pagarás más adelante.</p>
        <div class="field" style="margin:8px 0 0"><label class="lbl" for="f_venc">Lo pagaré el</label><input type="date" id="f_venc" name="vence"></div>
        <div class="hint">Cuenta ya como gasto, pero queda en «Pendiente de pago» y no baja el banco. Ese día sale en la campanita: al darle al ✓ se paga desde la cuenta que has elegido arriba. También puedes pagarlo antes en Pendientes.</div></details>`, notasD)}`;
  } else if (t === 'ingreso') {
    body = `${importe}${concepto('Nómina, comisión, venta…')}
      ${dos(sel('haber', 'Tipo de ingreso', isIngreso, last('haber', L.accountsOf('ingreso')[0]?.codigo), 'ingreso'), sel('debe', 'Cobrado en', isMoney, last('debe', firstTes)))}${fecha}${extras(`<details id="pdtebox"><summary>⏳ Cobrar luego</summary><p class="small muted" style="margin:8px 0 0">Te lo deben y llegará más adelante.</p>
        <div class="field" style="margin:8px 0 0"><label class="lbl" for="f_venc">Lo cobraré el</label><input type="date" id="f_venc" name="vence"></div>
        <div class="hint">Cuenta ya como ingreso, pero queda en «Pendiente de cobro» y no sube el banco. Ese día sale en la campanita: al darle al ✓ entra en la cuenta que has elegido arriba. También puedes cobrarlo antes en Pendientes.</div></details>`, notasD)}`;
  } else if (t === 'traspaso') {
    const pay = isPayer;
    body = `${importe}${concepto('Reparto, ahorro, aportación…')}
      ${dos(sel('haber', 'Desde', pay, last('haber', firstTes)), sel('debe', 'Hacia', pay, last('debe', L.cuentas.find((c) => c.codigo === '540')?.codigo || firstTes)))}${fecha}${notas}`;
  } else if (t === 'activo') {
    const act = (c) => kindOf(c) === 'bien';
    body = `${importe}${concepto('Patinete, impresora, entrada piso…')}
      ${dos(sel('debe', 'Tipo de bien', act, last('debe', '218'), 'bien'), sel('haber', 'Pagado con', isMoney, last('haber', firstTes)))}${fecha}
      <div class="field"><label class="check"><input type="checkbox" name="amortizar" id="f_amortizar"> Amortizar (repartir el gasto en el tiempo)</label></div>
      <div id="amortbox" hidden class="two"><div class="field"><label class="lbl">Vida útil (años)</label><input type="text" inputmode="decimal" name="vida" value="3"></div><div class="field"><label class="lbl">Valor residual €</label><input type="text" inputmode="decimal" name="residual" value="0"></div></div>${notas}`;
  } else {
    body = `${importe}${concepto('Concepto')}
      ${dos(sel('debe', 'Debe (recibe)', () => true, last('debe', '')), sel('haber', 'Haber (entrega)', () => true, last('haber', '')))}
      <div class="two">${fecha}<div class="field"><label class="lbl" for="f_clase">Clase</label><select id="f_clase" name="clase">${Object.entries(CLASES).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div></div>${notas}`;
  }

  const conIA = ['gasto', 'ingreso', 'traspaso'].includes(t) && S.store.kind !== 'offline'; const conHab = t === 'gasto' || t === 'ingreso';
  if (S.apDim || S.apPre) S.apVer = 'dim'; // viene de «Dímelo»: su panel abierto para ver la nota
  view().innerHTML = `${apTabsHtml(t, L)}
    <div class="ap-bar"><span class="ap-que">${esc(flows[t])}</span>${conIA ? `<button type="button" class="ap-pill ${S.apVer === 'dim' ? 'on' : ''}" data-ver="dim" aria-expanded="${S.apVer === 'dim'}">✨ Dímelo</button>` : ''}${conHab ? `<button type="button" class="ap-pill ${S.apVer === 'hab' ? 'on' : ''}" data-ver="hab" aria-expanded="${S.apVer === 'hab'}" aria-label="Tus habituales">★ Habituales</button>` : ''}</div>
    ${conIA ? `<div id="dimbox" ${S.apVer === 'dim' ? '' : 'hidden'}><form class="dimelo" id="dimelo"><input id="dimtxt" placeholder="«ayer 23 € de cena con la Revolut»" autocomplete="off" aria-label="Apuntar con una frase">${window.SpeechRecognition || window.webkitSpeechRecognition ? '<button type="button" class="btn sm" id="dimmic" aria-label="Dictar">🎤</button>' : ''}<button class="btn sm">Rellenar</button></form></div><div class="small muted" id="dimnota" style="margin:0 2px 8px" hidden></div>` : ''}
    ${conHab ? '<div id="habit"></div>' : ''}
    <form id="apunte" novalidate>${body}<div class="ap-save"><button class="btn primary block" type="submit">Guardar</button></div></form>`;

  bindApTabs();
  const form = $('#apunte');
  bindPickers(form);
  // pastillas de atajos: abren o cierran su panel (solo uno a la vez)
  let pintaHab = null;
  $$('.ap-bar [data-ver]').forEach((b) => { b.onclick = () => {
    S.apVer = S.apVer === b.dataset.ver ? null : b.dataset.ver;
    $$('.ap-bar [data-ver]').forEach((x) => { const on = S.apVer === x.dataset.ver; x.classList.toggle('on', on); x.setAttribute('aria-expanded', on); });
    const db = $('#dimbox'); if (db) { db.hidden = S.apVer !== 'dim'; if (!db.hidden) $('#dimtxt').focus(); }
    pintaHab?.(form.elements.concepto?.value || '');
  }; });
  $('#devtodo')?.addEventListener('click', () => { const v = round2(num(form.elements.importe.value)); if (v) form.elements.devuelven.value = String(v).replace('.', ','); });
  $('#devmitad')?.addEventListener('click', () => { const v = round2(num(form.elements.importe.value) / 2); if (v) form.elements.devuelven.value = String(v).replace('.', ','); });
  // habituales: un toque rellena concepto, categoría, banco y el último importe (que queda seleccionado para cambiarlo)
  if (t === 'gasto' || t === 'ingreso') {
    const todos = habituales(t).filter((h) => !h.oculto); const hb = $('#habit');
    const pintar = (q = '') => {
      // los habituales salen al tocar ★; los «parecidos», solos, mientras se escribe el concepto
      const nq = norm(q).trim(); const abierto = S.apVer === 'hab'; const lista = !nq && !abierto ? [] : (nq ? todos.filter((h) => norm(h.concepto).includes(nq)) : todos).slice(0, nq ? 4 : 8);
      hb.innerHTML = !lista.length && abierto && !nq ? '<p class="small muted" style="margin:0 2px 8px">Aún no hay habituales: salen solos cuando repites un apunte un par de veces.</p>' : lista.length ? `<div class="habit-h"><span class="small muted">${nq ? 'Parecidos' : 'Tus habituales'}</span>${nq ? '' : '<button type="button" class="linkbtn small" id="habcfg">Gestionar</button>'}</div>
        <div class="habit">${lista.map((h) => `<button type="button" data-h="${todos.indexOf(h)}"><span class="pk-ic">${emojiFor(L.byCode[t === 'gasto' ? h.debe : h.haber])}</span><span class="hb-t">${h.fijo ? '★ ' : ''}${esc(h.concepto)}</span><span class="hb-s">${eur(h.importe)}</span></button>`).join('')}</div>` : '';
      $('#habcfg')?.addEventListener('click', () => gestionarHabituales(t));
      $$('[data-h]', hb).forEach((b) => { b.onclick = () => {
        const h = todos[Number(b.dataset.h)]; const f = form.elements;
        f.concepto.value = h.concepto; setPicker(form, 'debe', h.debe); setPicker(form, 'haber', h.haber);
        if (f.imprevisto) f.imprevisto.checked = h.imprevisto;
        $$('#quick button').forEach((x) => x.classList.toggle('on', x.dataset.v === h.debe));
        f.importe.value = String(h.importe).replace('.', ','); f.importe.focus(); f.importe.select();
        pintar('');
      }; });
    };
    pintaHab = pintar; pintar(); form.elements.concepto.addEventListener('input', (e) => pintar(e.target.value));
  }
  $$('#quick button').forEach((b) => { b.onclick = () => { $$('#quick button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); setPicker(form, 'debe', b.dataset.v); }; });
  if (form.elements.debe && $('#quick')) form.elements.debe.onchange = () => $$('#quick button').forEach((x) => x.classList.toggle('on', x.dataset.v === form.elements.debe.value));
  // «Dímelo»: una frase → la IA devuelve la ficha y se rellena el formulario; no se guarda nada hasta pulsar Guardar
  const rellenar = (a) => {
    const f = form.elements; if (a.concepto) f.concepto.value = a.concepto; if (a.fecha) f.fecha.value = a.fecha;
    if (a.importe) f.importe.value = String(a.importe).replace('.', ',');
    const [debe, haber] = a.tipo === 'gasto' ? [a.categoria, a.banco] : a.tipo === 'ingreso' ? [a.banco, a.categoria] : [a.destino, a.banco];
    if (debe) setPicker(form, 'debe', debe); if (haber) setPicker(form, 'haber', haber);
    if (f.imprevisto) f.imprevisto.checked = !!a.imprevisto;
    $$('#quick button').forEach((x) => x.classList.toggle('on', x.dataset.v === f.debe.value));
    const faltan = [!a.importe && 'el importe', !debe && (a.tipo === 'gasto' ? 'la categoría' : a.tipo === 'ingreso' ? 'el banco' : 'la cuenta de destino'), !haber && (a.tipo === 'ingreso' ? 'el tipo de ingreso' : 'el banco')].filter(Boolean);
    const nota = $('#dimnota'); if (nota) { nota.hidden = false; nota.textContent = `${faltan.length ? `No he sacado ${faltan.join(' ni ')}: revísalo. ` : 'Revísalo y pulsa Guardar. '}${a.costeTxt || ''}`; }
    if (!a.importe) f.importe.focus();
  };
  if (S.apPre) { const a = S.apPre; S.apPre = null; if (a.tipo === t) rellenar(a); }
  const dim = $('#dimelo');
  if (dim) {
    const entender = async () => {
      const txt = $('#dimtxt').value.trim(); if (!txt) return;
      if (!iaClave()) { configIA(() => { S.apDim = txt; viewApuntar(); }); return; }
      const bt = $('button:not([type=button])', dim); bt.disabled = true; bt.textContent = '…';
      try {
        const r = await interpretarApunte(L, txt, { clave: iaClave(), modelo: iaModelo(), bancoHabitual: firstTes ? `${firstTes} ${L.nombre(firstTes)}` : '' });
        const a = { ...r.apunte, costeTxt: `(${fmt(r.uso.entrada + r.uso.salida, 0)} tokens${costeTxt(iaModelo(), r.uso)})` };
        if (a.tipo !== t || !form.isConnected) { S.apuntar = a.tipo; S.apPre = a; if (location.hash === '#/apuntar') viewApuntar(); } else rellenar(a); // si la pantalla se repintó mientras tanto, se rellena la nueva
      } catch (e) { toast(e.status ? e.message : 'No he podido conectar con la IA. Apúntalo a mano.', 4000); }
      if (bt.isConnected) { bt.disabled = false; bt.textContent = 'Rellenar'; }
    };
    dim.onsubmit = (e) => { e.preventDefault(); entender(); };
    if (S.apDim) { $('#dimtxt').value = S.apDim; S.apDim = null; entender(); }
    const mic = $('#dimmic');
    if (mic) mic.onclick = () => dictar({ mic, campo: $('#dimtxt'), toast, alTerminar: () => entender() });
  }
  const am = $('#f_amortizar'); if (am) am.onchange = () => { $('#amortbox').hidden = !am.checked; };
  if (!$('#dimnota') || $('#dimnota').hidden) setTimeout(() => form.elements.importe?.focus(), 50);

  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = form.elements; const importeV = round2(num(f.importe.value));
    if (!importeV) { toast('Pon un importe'); f.importe.focus(); return; }
    if (f.debe.value === f.haber.value) { toast('Las dos cuentas no pueden ser la misma'); return; }
    const clase = t === 'gasto' ? (f.imprevisto.checked ? 'imprevisto' : 'corriente') : t === 'ingreso' ? 'ingreso' : t === 'traspaso' ? 'traspaso' : t === 'activo' ? 'patrimonial' : f.clase.value;
    const dev = t === 'gasto' ? round2(num(f.devuelven?.value || 0)) : 0;
    if (dev < 0 || dev > importeV) { toast('No te pueden devolver más de lo que pagaste'); return; }
    const todo = dev > 0 && dev === importeV; const cat = f.debe.value; // te lo devuelven entero: no es gasto tuyo, solo dinero que te deben
    const row = newEntry({ fecha: f.fecha.value || todayISO(), concepto: f.concepto.value.trim(), debe: f.debe.value, haber: f.haber.value, importe: round2(importeV - dev), clase, notas: f.notas?.value.trim() || '' });
    const vence = (t === 'gasto' || t === 'ingreso') ? (f.vence?.value || '') : '';
    if (vence && dev) { toast('O lo compartes o lo dejas pendiente de pago: las dos cosas a la vez no'); return; }
    if (vence) { // se devenga contra la cuenta puente; el banco se guarda en el origen para el día que lo confirmes
      const banco = t === 'gasto' ? row.haber : row.debe;
      if (t === 'gasto') row.haber = CTA.pagar; else row.debe = CTA.cobrar;
      row.origen = `pdte:${vence}:${banco}`;
    }
    if (todo) { row.concepto = `${row.concepto || L.nombre(cat)} (me lo devuelven)`; row.debe = CTA.meDeben; row.importe = importeV; row.clase = 'traspaso'; row.notas = [row.notas, `Pagado por otros: no cuenta como gasto (${L.nombre(cat)})`].filter(Boolean).join(' · '); }
    const parte = dev && !todo ? { ...newEntry({ fecha: row.fecha, concepto: `${row.concepto || L.nombre(row.debe)} (parte que me deben)`, debe: CTA.meDeben, haber: row.haber, importe: dev, clase: 'traspaso', notas: `Pagué ${eur(importeV)} en total` }), asiento: row.asiento } : null;
    const btn = $('button[type=submit]', form); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
    try {
      if (S.store.kind === 'google' && !navigator.onLine && cacheDb.has()) { S.store = new OfflineStore(); await reload(); }
      if (parte || todo) await asegurarCuentas(CTA.meDeben);
      if (vence) await asegurarCuentas(CTA.cobrar, CTA.pagar);
      try { await S.store.add('Diario', parte ? [row, parte] : [row]); } catch (e1) {
        // se cayó la red justo al guardar: a la cola de este dispositivo, y seguimos sin conexión
        if (S.store.kind !== 'google' || !sinRed(e1) || !cacheDb.has()) throw e1;
        S.store = new OfflineStore(); await S.store.add('Diario', parte ? [row, parte] : [row]);
      }
      if (t === 'activo' && f.amortizar.checked) {
        const vida = Math.round(num(f.vida.value) * 12);
        if (vida > 0) await S.store.add('Activos', [{ id: uid(), nombre: row.concepto || L.nombre(row.debe), cuenta: row.debe, fecha_alta: row.fecha, valor: importeV, vida_meses: vida, residual: num(f.residual.value), activo: 1 }]);
      }
      LS.set(`last_${t}_debe`, todo ? cat : row.debe); LS.set(`last_${t}_haber`, row.haber);
      await reload({ automations: t === 'activo' });
      toastUndo(`Apuntado: ${row.concepto || L.nombre(row.debe)} · ${eur(importeV)}${todo ? ' (te lo devuelven todo: no cuenta como gasto)' : dev ? ` (tu parte ${eur(importeV - dev)})` : ''}`, async () => { const xs = S.libro.rows.filter((o) => String(o.asiento) === String(row.asiento)); if (xs.length) await S.store.update('Diario', xs.map((x) => ({ ...x, borrado: 1 }))); }, 6000);
      viewApuntar();
    } catch (err) { btn.disabled = false; btn.textContent = 'Guardar'; fail(err); }
  };
}

// Habituales: lo que más apuntas a mano (concepto + categoría + banco), aprendido del historial. Sin configurar nada.
// Puntúa por frecuencia, por lo reciente y por coincidir con el día de la semana de hoy. Se pueden fijar (★) u ocultar.
const favSet = (k) => new Set(String(S.libro.config[k] || '').split('\n').filter(Boolean));
function habituales(tipo = 'gasto') {
  const L = S.libro; const hoy = todayISO(); const dow = new Date(`${hoy}T12:00:00`).getDay(); const g = {};
  const desde = addMonths(ym(hoy), -6);
  for (const r of L.activeRows) {
    if (r.fecha < `${desde}-01` || r.fecha > hoy || !(r.origen === 'manual' || !r.origen) || !r.concepto) continue;
    const esG = L.tipo(r.debe) === 'gasto' && isMoney(L.byCode[r.haber] || {}); const esI = L.tipo(r.haber) === 'ingreso' && isMoney(L.byCode[r.debe] || {});
    if (tipo === 'gasto' ? !esG : !esI) continue;
    const key = `${conceptoKey(r.concepto)}|${r.debe}|${r.haber}`; if (key.startsWith('|')) continue;
    const dias = Math.max(0, (Date.parse(hoy) - Date.parse(r.fecha)) / 864e5);
    const x = (g[key] ??= { key, n: 0, score: 0, ult: null, names: {} });
    x.n++; x.score += Math.exp(-dias / 45) * (new Date(`${r.fecha}T12:00:00`).getDay() === dow ? 1.5 : 1);
    x.names[r.concepto.trim()] = (x.names[r.concepto.trim()] || 0) + 1;
    if (!x.ult || (r.fecha + r.creado) > (x.ult.fecha + x.ult.creado)) x.ult = r;
  }
  const fijos = favSet('fav_fijos'); const ocultos = favSet('fav_ocultos');
  return Object.values(g).filter((x) => x.n >= 2 || fijos.has(x.key))
    .map((x) => ({ ...x, fijo: fijos.has(x.key), oculto: ocultos.has(x.key), concepto: Object.entries(x.names).sort((a, b) => b[1] - a[1])[0][0], debe: x.ult.debe, haber: x.ult.haber, importe: x.ult.importe, imprevisto: x.ult.clase === 'imprevisto' }))
    .sort((a, b) => (b.fijo - a.fijo) || (b.score - a.score));
}
function gestionarHabituales(tipo) {
  const L = S.libro; const list = habituales(tipo).slice(0, 30);
  openModal(`<h2>Tus habituales</h2><p class="small muted" style="margin-top:-4px">Salen solos de lo que apuntas a mano. ★ para que uno esté siempre el primero; 🚫 para que no salga.</p>
    <ul class="list">${list.map((h, i) => `<li><div class="grow"><div class="t">${esc(h.concepto)}</div><div class="s">${esc(L.nombre(tipo === 'gasto' ? h.debe : h.haber))} · ${esc(L.nombre(tipo === 'gasto' ? h.haber : h.debe))} · ${h.n} veces · último ${eur(h.importe)}</div></div>
      <button class="btn sm ${h.fijo ? 'primary' : ''}" data-fj="${i}" title="Fijar">★</button><button class="btn sm ${h.oculto ? 'danger' : ''}" data-oc="${i}" title="Ocultar">🚫</button></li>`).join('') || '<li class="muted">Aún no hay nada repetido.</li>'}</ul>
    <div class="actions"><button class="btn primary" data-cancel>Listo</button></div>`, (m) => {
    $('[data-cancel]', m).onclick = () => { closeModal(); viewApuntar(); };
    const flip = async (clave, key) => { const set = favSet(clave); if (set.has(key)) set.delete(key); else set.add(key); try { await setConfig(clave, [...set].join('\n')); await reload(); gestionarHabituales(tipo); } catch (e) { fail(e); } };
    $$('[data-fj]', m).forEach((b) => { b.onclick = () => flip('fav_fijos', list[Number(b.dataset.fj)].key); });
    $$('[data-oc]', m).forEach((b) => { b.onclick = () => flip('fav_ocultos', list[Number(b.dataset.oc)].key); });
  });
}

// editar asiento existente
function editEntry(id) {
  const L = S.libro; const r = L.rows.find((x) => String(x.id) === String(id)); if (!r) return;
  const all = () => true;
  const fields = [
    { key: 'fecha', label: 'Fecha', type: 'date', required: true },
    { key: 'concepto', label: 'Concepto' },
    { key: 'importe', label: 'Importe €', type: 'number', required: true },
    { key: 'haber', label: 'Sale de', type: 'account', filter: all, required: true },
    { key: 'debe', label: 'Va a', type: 'account', filter: all, required: true },
    { key: 'clase', label: 'Clase', type: 'select', options: Object.entries(CLASES) },
    { key: 'notas', label: 'Notas', type: 'textarea' },
  ];
  const auto = r.origen && r.origen !== 'manual' && r.origen !== 'importado' && r.origen !== 'demo' ? `<div class="hint" style="margin-bottom:10px">Generado automáticamente (${esc(r.origen.split(':')[0])}). Si lo borras no se vuelve a generar.</div>` : '';
  formModal({
    title: 'Editar movimiento', fields, values: r, extra: auto,
    onSave: async (d) => { await updateRows('Diario', [{ ...r, ...d, importe: round2(d.importe) }]); setTimeout(() => toastUndo('Cambio guardado', () => S.store.update('Diario', [r]))); },
    onDelete: async () => { await updateRows('Diario', [{ ...r, borrado: 1 }]); setTimeout(() => toastUndo(`Borrado: ${r.concepto || 'movimiento'}`, () => S.store.update('Diario', [r]))); },
  });
}

// ---------------- MES (plan y reparto, criterio de caja) ----------------
// Cada mes tiene su propio plan. Un mes nuevo se empieza copiando el anterior; los cambios solo afectan a ese mes.
const GRUPO_REP = { sobre: ['Sobres para gastar', 'Dinero que mandas a una cuenta para gastar desde ella.'], fondo: ['Imprevistos', 'Lo que apartas para lo que no se puede prever.'], ahorro: ['Ahorro e inversión', 'Lo que mandas a largo plazo.'] };
const MESES_LARGOS_MES = (m) => mesLargo(m).split(' ')[0];

function viewMes() {
  const L = S.libro; const m = S.mes; const P = L.planMes(m);
  const principal = L.principal; const nPrin = principal ? L.nombre(principal) : 'tu cuenta principal';
  const money = (v) => `<span class="amount">${eur(v, Math.abs(v) % 1 ? 2 : 0)}</span>`;
  const tick = (ok, plan) => (ok ? '<span class="chip ok">✓ hecho</span>' : plan > 0 ? '<span class="chip">pendiente</span>' : '');

  const fechaCorta = (d) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
  const pendTotal = round2(P.pendientes.reduce((s2, l) => s2 + l.plan, 0));
  const estadoHtml = {
    previo: `<div class="mes-estado ok"><span class="me-ic">✓</span><div><strong>Traspasos de ${esc(MESES_LARGOS_MES(m))} hechos</strong><div class="small">Es anterior a la apertura del ${esc(fechaCorta(L.inicio))}: los hiciste en el banco y no hace falta apuntarlos.</div></div></div>`,
    hecho: `<div class="mes-estado ok"><span class="me-ic">✓</span><div><strong>Traspasos de ${esc(MESES_LARGOS_MES(m))} hechos</strong>${P.fechaReparto ? `<div class="small">Apuntados el ${esc(fechaCorta(P.fechaReparto))}.</div>` : ''}</div><button class="btn sm" id="undo">Deshacer</button></div>`,
    pendiente: `<div class="mes-estado pend"><span class="me-ic">⏳</span><div><strong>Traspasos de ${esc(MESES_LARGOS_MES(m))} pendientes</strong><div class="small">${P.pendientes.length} traspaso${P.pendientes.length > 1 ? 's' : ''} · ${eur(pendTotal, 0)}. Cuando los hagas en el banco, pulsa «Hacer reparto» abajo.</div></div></div>`,
    sin: '',
  }[P.estado];

  if (!P.hasPlan) {
    const src = L.fuentePlan(m);
    view().innerHTML = `${periodBar(viewMes, { allowYear: false })}${P.previo ? estadoHtml : ''}${previsionHtml(m)}
      <div class="card"><h2 style="margin-top:0">Plan de ${esc(mesLargo(m))}</h2>
        <p class="muted">Aquí decides qué ingresos esperas este mes y a qué cuentas mandas el dinero. Cada mes tiene su propio plan.</p>
        <div class="stack">
          ${src ? `<button class="btn primary block" id="copy">${src.mes ? `Copiar el plan de ${esc(mesLargo(src.mes))}` : 'Copiar mi reparto anterior'}</button>
            ${(() => { const nl = new Set(src.rows.lines.map((l) => l.code)).size; const ni = new Set(src.rows.ingresos.filter((i) => !i.extra).map((i) => i.code)).size; const rep = src.rows.lines.length - nl; return `<p class="small muted" style="margin:0">${nl} cuenta${nl === 1 ? '' : 's'} de reparto${ni ? ` y ${ni} fuente${ni === 1 ? '' : 's'} de ingreso` : ''}${rep ? ` (había ${rep} repetidas: se quedan una vez)` : ''}. Luego lo cambias a tu gusto.</p>`; })()}` : ''}
          <button class="btn block ${src ? '' : 'primary'}" id="blank">Empezar en blanco</button>
        </div></div>
      ${P.fijos.length || P.ingresosReal ? `<p class="small muted">Este mes ya hay ${eur(P.ingresosReal, 0)} de ingresos y ${P.fijos.length} gasto${P.fijos.length === 1 ? '' : 's'} fijo${P.fijos.length === 1 ? '' : 's'} automático${P.fijos.length === 1 ? '' : 's'}.</p>` : ''}`;
    $('#copy')?.addEventListener('click', (e) => copiarPlan(m, src, e.currentTarget));
    $('#blank').onclick = async (e) => { e.currentTarget.disabled = true; try { await S.store.add('RepartoMes', [{ id: uid(), mes: m, linea: 'inicio', hacia: '', importe: 0, borrado: '' }]); await reload(); viewMes(); } catch (err) { fail(err); } };
    return;
  }

  const ingHtml = P.ingresos.length ? `<ul class="list">${P.ingresos.map((i) => `<li class="${i.extra ? '' : 'tap'}" ${i.extra ? '' : i.auto ? `data-fijo="${esc(i.id)}"` : `data-ing="${esc(i.linea)}"`}><span class="pk-ic">${emojiFor(L.byCode[i.code])}</span><div class="grow"><div class="t">${esc(i.resto ? `Otros de ${i.nombre}` : i.nombre)}${i.extra ? ' <span class="chip">fuera del plan</span>' : ''}${i.auto ? ` ${i.real > 0 ? '<span class="chip ok">✓ cobrado</span>' : i.override === 0 ? '' : '<span class="chip">pendiente</span>'}${i.override !== null && !i.gen ? `<span class="chip">${i.override ? 'importe especial' : 'saltado'}</span>` : ''}` : ''}</div><div class="s">${i.auto ? `día ${esc(i.dia)} · se apunta solo${i.real || i.override === 0 ? '' : ' · aún no ha llegado'}` : `${i.extra ? '' : `previsto ${eur(i.plan, 0)} · `}entrado ${eur(i.real)}`}</div>${i.plan ? `<div class="bar"><span style="width:${Math.min(100, (i.real / i.plan) * 100)}%"></span></div>` : ''}</div>${money(i.plan || i.real)}</li>`).join('')}</ul>` : '<div class="empty">Añade tus fuentes de ingreso previstas (nómina, cuenta propia…).</div>';
  const linesHtml = ['sobre', 'fondo', 'ahorro'].map((g) => {
    const list = P.lines.filter((l) => l.grupo === g); if (!list.length) return '';
    return `<h3>${GRUPO_REP[g][0]}</h3>${g === 'sobre' ? '<p class="small muted" style="margin:-4px 0 6px">«Te quedan» es tu presupuesto del mes: lo que le pasas a esa cuenta este mes menos lo que llevas gastado con ella este mes (no cuentan los imprevistos ni las correcciones del cierre de saldos). El saldo es lo que hay de verdad en la cuenta, incluido lo que sobró de otros meses.</p>' : ''}<ul class="list">${list.map((l) => {
      let sub = '';
      if (g === 'sobre') {
        // «te quedan» = lo que le pasas este mes − lo que llevas gastado con esa cuenta este mes (sin imprevistos ni correcciones del cierre); el saldo es aparte
        const base = l.done ? l.real : l.plan; const q = round2(base - l.gastado);
        sub = `de los ${eur(base, 0)} de este mes llevas ${eur(l.gastado)} gastados · <span class="${q < 0 ? 'neg' : 'pos'}">${q < 0 ? `te pasas ${eur(-q)}` : `te quedan ${eur(q)}`}</span>${L.inicio ? ` · saldo en la cuenta: ${eur(L.balanceToDate(l.code))}` : ''}`;
      }
      if (g !== 'sobre' && L.inicio) sub = `saldo: ${eur(L.balanceToDate(l.code))}`;
      return `<li class="tap" data-line="${esc(l.linea)}"><span class="pk-ic">${emojiFor(L.byCode[l.code])}</span><div class="grow"><div class="t">${esc(l.nombre)} ${tick(l.hecho, l.plan)}</div><div class="s">${sub}</div></div>${money(l.done ? l.real : l.plan)}</li>`;
    }).join('')}</ul>`;
  }).join('');
  const fijosHtml = P.fijos.length ? `<ul class="list">${P.fijos.map((f) => `<li class="tap" ${f.prestamo ? `data-pre="${esc(f.prestamo.id)}"` : `data-fijo="${esc(f.id)}"`}><span class="pk-ic">${emojiFor(L.byCode[f.code])}</span><div class="grow"><div class="t">${esc(f.nombre)} ${f.activo ? tick(f.real > 0, f.plan) : '<span class="chip">pausada</span>'}${f.override !== null && !f.gen ? `<span class="chip">${f.override ? 'importe especial' : 'saltado'}</span>` : ''}</div><div class="s">${f.activo ? `día ${esc(f.dia || f.rec?.dia)} · se apunta solo` : 'tócala para activarla'}</div></div>${money(f.real || f.plan || num(f.rec?.importe))}</li>`).join('')}</ul>` : (() => {
    // si las automatizaciones empiezan más adelante, se dice cuándo y se puede saltar a ese mes
    const prox = (L.db.Recurrentes || []).filter((r) => truthy(r.activo) && !String(r.nombre).endsWith('(borrada)') && (r.clase || 'corriente') === 'corriente' && L.tipo(String(r.debe)) === 'gasto' && String(r.desde).slice(0, 7) > m)
      .map((r) => String(r.desde).slice(0, 7)).sort()[0];
    return prox ? `<div class="empty">Tus gastos fijos automáticos empiezan en ${esc(mesLargo(prox))}.<br><button class="btn sm" id="goFijos" data-mes="${esc(prox)}" style="margin-top:8px">Ver ${esc(MESES_LARGOS_MES(prox))} ›</button></div>` : '<div class="empty">Sin gastos fijos. Se crean como automatizaciones.</div>';
  })();
  const limites = L.presupuesto(m).filter((p) => L.kind(p.code) === 'gasto');

  view().innerHTML = `${periodBar(viewMes, { allowYear: false })}
    ${estadoHtml}
    ${previsionHtml(m)}
    ${P.dupes ? `<div class="banner warn">Hay ${P.dupes} línea${P.dupes > 1 ? 's' : ''} repetida${P.dupes > 1 ? 's' : ''} en este mes. <button class="btn sm" id="dedupe" style="margin-left:6px">Juntarlas</button></div>` : ''}
    <div class="card"><div class="row between"><h3 style="margin:0">Ingresos</h3><span class="num"><strong>${eur(P.ingresosReal, 0)}</strong> <span class="muted small">de ${eur(P.ingresosPlan, 0)}</span></span></div>
      ${ingHtml}<button class="btn sm" id="addIng" style="margin-top:8px">+ Fuente de ingreso</button></div>

    <div class="card"><div class="row between"><h3 style="margin:0">Gastos fijos</h3><span class="num"><strong>${eur(P.fijosPlan, 0)}</strong></span></div>${fijosHtml}
      <button class="btn sm" id="addFijo" style="margin-top:8px">+ Gasto fijo</button></div>

    <div class="card"><div class="row between"><h3 style="margin:0">Reparto a cuentas</h3><span class="num"><strong>${eur(P.repartoPlan, 0)}</strong></span></div>
      ${linesHtml || '<div class="empty">Sin líneas de reparto.</div>'}
      <button class="btn sm" id="addLine" style="margin-top:8px">+ Añadir cuenta al reparto</button></div>

    <div class="card">
      <div class="row between"><div><h3 style="margin:0">Se queda en ${esc(nPrin)}</h3><div class="small muted">lo que sobra tras fijos y reparto</div></div><button class="iconbtn" id="cfgMes" aria-label="Cambiar cuenta principal">⚙</button></div>
      <div class="two" style="margin-top:8px">
        <div><div class="small muted">Previsto</div><div class="kpiv ${cls(P.sobrantePlan)}">${eur(P.sobrantePlan, 0)}</div>
          <div class="calc">${eur(P.ingresosPlan, 0)} ingresos previstos<br>− ${eur(P.fijosPlan, 0)} fijos previstos<br>− ${eur(P.repartoPlan, 0)} reparto previsto</div></div>
        <div><div class="small muted">Con lo real</div><div class="kpiv ${cls(P.sobranteReal)}">${eur(P.sobranteReal, 0)}</div>
          <div class="calc">${eur(P.ingresosReal, 0)} ingresos entrados<br>− ${eur(P.fijosReal, 0)} fijos ya apuntados<br>− ${eur(P.repartoReal, 0)} traspasos ya hechos</div></div></div>
      ${P.sobrantePlan < 0 ? `<p class="small neg" style="margin:8px 0 0">Tu plan reparte ${eur(-P.sobrantePlan, 0)} más de lo que esperas cobrar.</p>` : ''}
      ${L.inicio && principal ? `<div class="small muted" style="margin-top:6px">Saldo actual de ${esc(nPrin)}: <strong>${eur(L.balanceToDate(principal))}</strong></div>` : ''}
    </div>

    ${P.estado === 'pendiente' ? `<button class="btn primary block" id="doRep" style="margin:12px 0">Hacer reparto de ${esc(MESES_LARGOS_MES(m))} · ${P.pendientes.length} traspaso${P.pendientes.length > 1 ? 's' : ''} · ${eur(pendTotal, 0)}</button>` : ''}

    <details class="card"${limites.length ? ' open' : ''}><summary>Límites por categoría${limites.length ? ` (${limites.length})` : ''}</summary>
      <p class="small muted">Cuánto quieres gastar como máximo en cada cosa, la pagues desde donde la pagues.</p>
      ${limites.length ? sobresHtml(limites) : ''}
      <button class="btn sm" id="addcat" style="margin-top:8px">+ Límite de categoría</button></details>
    ${L.inicio ? `<a class="card row between" href="#/diario" id="gocierre" style="text-decoration:none;color:inherit;margin-top:12px"><div><strong>Cierre de saldos</strong><div class="small muted">Pon lo que dice cada banco y corrige los descuadres</div></div><span class="pk-caret">›</span></a>` : ''}
    <p class="small muted">Los cambios solo afectan a ${esc(mesLargo(m))}. El mes que viene empezarás copiando este plan.</p>`;

  $('#dedupe')?.addEventListener('click', () => juntarRepetidas(m));
  $('#gocierre')?.addEventListener('click', () => { S.movTab = 'cuadre'; });
  $('#addIng').onclick = () => editLinea(null, 'ingreso');
  $('#addLine').onclick = () => editLinea(null, 'reparto');
  $('#addFijo').onclick = () => editRecurrente(null);
  $('#cfgMes').onclick = cfgMes;
  $('#goFijos')?.addEventListener('click', (e) => { S.mes = e.currentTarget.dataset.mes; S.year = Number(S.mes.slice(0, 4)); viewMes(); });
  $('#doRep')?.addEventListener('click', hacerReparto);
  $('#undo')?.addEventListener('click', deshacerReparto);
  $('#addcat').onclick = () => editSobre(null, 'gasto');
  $$('[data-line]').forEach((li) => { li.onclick = () => editLinea(li.dataset.line, 'reparto'); });
  $$('[data-ing]').forEach((li) => { li.onclick = () => editLinea(li.dataset.ing, 'ingreso'); });
  $$('[data-fijo]').forEach((li) => { li.onclick = () => fijoMes(li.dataset.fijo); });
  $$('[data-pre]').forEach((li) => { li.onclick = () => editPrestamo(li.dataset.pre); });
  bindRowItems();
}

// tocar un gasto fijo en Mes: cambiar solo este mes o la automatización
function fijoMes(id) {
  const L = S.libro; const m = S.mes; const P = L.planMes(m); const f = [...P.fijos, ...P.ingresos.filter((x) => x.auto)].find((x) => String(x.id) === String(id)); if (!f) return;
  if (!f.activo) { editRecurrente(id); return; }
  const base = num(f.rec.importe);
  openModal(`<h2>${esc(f.nombre)}</h2>
    <p class="muted small">Normalmente ${eur(base)} el día ${esc(f.rec.dia)}.${f.gen ? ` En ${esc(mesLargo(m))} ya está apuntado (${eur(f.real)}).` : f.override !== null ? ` Este mes tiene un importe especial: ${eur(f.override)}.` : ''}</p>
    <form novalidate><div class="field"><label class="lbl" for="fm_imp">Importe solo en ${esc(mesLargo(m))} €</label><input type="text" inputmode="decimal" id="fm_imp" value="${esc(String(f.gen ? f.real : (f.override ?? base)).replace('.', ','))}"><div class="hint">Pon 0 para saltártelo este mes. Los demás meses no cambian.</div></div>
    <div class="actions"><button type="button" class="btn" data-all>Cambiar la automatización</button><button class="btn primary" type="submit">Guardar este mes</button></div>
    ${f.override !== null && !f.gen ? '<button type="button" class="btn block" data-reset style="margin-top:8px">Volver al importe normal</button>' : ''}</form>`, (mm) => {
    $('[data-all]', mm).onclick = () => { closeModal(); editRecurrente(id); };
    $('[data-reset]', mm)?.addEventListener('click', async () => { try { const rows = (L.db.RepartoMes || []).filter((x) => x.mes === m && x.linea === `rec:${id}` && !truthy(x.borrado)); await S.store.update('RepartoMes', rows.map((x) => ({ ...x, borrado: 1 }))); await reload(); closeModal(); render(); } catch (e) { fail(e); } });
    $('form', mm).onsubmit = async (e) => {
      e.preventDefault(); const v = round2(num($('#fm_imp', mm).value));
      try {
        if (f.gen) { // ya apuntado: se corrige el movimiento
          await S.store.update('Diario', [v ? { ...f.gen, importe: v } : { ...f.gen, borrado: 1 }]);
        } else {
          const old = (L.db.RepartoMes || []).filter((x) => x.mes === m && x.linea === `rec:${id}` && !truthy(x.borrado));
          if (old.length) await S.store.update('RepartoMes', old.map((x) => ({ ...x, borrado: 1 })));
          await S.store.add('RepartoMes', [{ id: uid(), mes: m, linea: `rec:${id}`, hacia: String(f.rec.debe), importe: v, borrado: '' }]);
        }
        await reload({ automations: true }); closeModal(); toast(v ? `${f.nombre}: ${eur(v)} en ${mesLargo(m)}` : `${f.nombre}: sin cargo en ${mesLargo(m)}`); render();
      } catch (err) { fail(err); }
    };
  });
}

async function copiarPlan(m, src, btn) {
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span>'; }
  try {
    const seen = new Map();
    for (const l of [...src.rows.ingresos.filter((i) => !i.extra), ...src.rows.lines]) {
      const k = String(l.code); if (!k) continue;
      if (!seen.has(k)) seen.set(k, l.plan); // repetidas: se queda la primera
    }
    const rows = [...seen].map(([hacia, importe]) => { const id = uid(); return { id, mes: m, linea: id, hacia, importe, borrado: '' }; });
    if (src.tpl && src.rows.ingresosPlan && !src.rows.ingresos.length && S.libro.byCode['700']) { const id = uid(); rows.unshift({ id, mes: m, linea: id, hacia: '700', importe: src.rows.ingresosPlan, borrado: '' }); }
    if (!rows.length) rows.push({ id: uid(), mes: m, linea: 'inicio', hacia: '', importe: 0, borrado: '' });
    await S.store.add('RepartoMes', rows);
    if (!S.libro.config.cuenta_principal && S.libro.principal) await setConfig('cuenta_principal', S.libro.principal);
    await reload(); toast('Plan copiado: cámbialo a tu gusto'); viewMes();
  } catch (e) { fail(e); viewMes(); }
}

async function juntarRepetidas(m) {
  const L = S.libro; const P = L.planMes(m); const seen = new Set(); const kill = []; const killMov = [];
  for (const l of [...P.ingresos.filter((i) => !i.extra), ...P.lines]) {
    if (seen.has(l.code)) { kill.push({ ...l.row, borrado: 1 }); if (l.done) killMov.push({ ...l.done, borrado: 1 }); } else seen.add(l.code);
  }
  if (!kill.length) return;
  try {
    await S.store.update('RepartoMes', kill); if (killMov.length) await S.store.update('Diario', killMov);
    await reload(); toast(`${kill.length} línea${kill.length > 1 ? 's' : ''} repetida${kill.length > 1 ? 's' : ''} quitada${kill.length > 1 ? 's' : ''}`); viewMes();
  } catch (e) { fail(e); }
}

// tipo: 'reparto' (a una cuenta tuya) o 'ingreso' (fuente de ingreso)
function editLinea(linea, tipo) {
  const L = S.libro; const m = S.mes; const P = L.planMes(m);
  const l = linea ? [...P.lines, ...P.ingresos].find((x) => x.linea === String(linea)) : null;
  const ing = tipo === 'ingreso';
  const fields = [
    ing ? { key: 'hacia', label: 'Fuente de ingreso', type: 'account', filter: (c) => isIngreso(c), createKind: 'ingreso', required: true }
      : { key: 'hacia', label: 'Cuenta', type: 'account', filter: (c) => kindOf(c) === 'dinero' && c.codigo !== L.principal, createKind: 'dinero', required: true },
    { key: 'importe', label: ing ? 'Previsto este mes €' : 'Importe este mes €', type: 'number', required: true },
  ];
  const extra = l?.done ? `<div class="banner" style="margin-bottom:10px">Este traspaso ya está hecho (${eur(l.real)}). Si cambias el importe, se corrige también el movimiento.</div>` : '';
  formModal({
    title: l ? l.nombre : (ing ? 'Nueva fuente de ingreso' : 'Añadir cuenta al reparto'), fields, extra,
    values: l ? { hacia: l.code, importe: l.plan } : {},
    onSave: async (d) => {
      if (!l) { const id = uid(); await S.store.add('RepartoMes', [{ id, mes: m, linea: id, hacia: d.hacia, importe: d.importe, borrado: '' }]); await reload(); return; }
      await S.store.update('RepartoMes', [{ ...l.row, hacia: d.hacia, importe: d.importe }]);
      if (l.done) await S.store.update('Diario', [{ ...l.done, debe: d.hacia, importe: round2(d.importe) }]);
      await reload();
    },
    onDelete: l ? async () => {
      await S.store.update('RepartoMes', [{ ...l.row, borrado: 1 }]);
      if (l.done) await S.store.update('Diario', [{ ...l.done, borrado: 1 }]);
      await reload();
    } : null,
  });
}

function cfgMes() {
  const L = S.libro;
  formModal({
    title: 'Cuentas del reparto',
    fields: [
      { key: 'principal', label: 'Cuenta principal (donde cobras y se queda lo que sobra)', type: 'account', filter: (c) => kindOf(c) === 'dinero', createKind: 'dinero', required: true },
      { key: 'fondo', label: 'Fondo de imprevistos', type: 'account', filter: (c) => kindOf(c) === 'dinero', createKind: 'dinero' },
    ],
    values: { principal: L.principal, fondo: L.fondo },
    onSave: async (d) => { await setConfig('cuenta_principal', d.principal); if (d.fondo) await setConfig('cuenta_fondo', d.fondo); await reload(); },
  });
}

async function hacerReparto() {
  const L = S.libro; const m = S.mes; const P = L.planMes(m);
  if (!L.principal) { cfgMes(); return; }
  const fecha = m === ym(todayISO()) ? todayISO() : `${m}-01`;
  const rows = P.pendientes.map((l) => newEntry({ fecha, concepto: `Reparto ${MESES_LARGOS_MES(m)}: ${l.nombre}`, debe: l.code, haber: L.principal, importe: l.plan, clase: 'traspaso', origen: `rep:${m}:${l.linea}` }));
  if (!confirm(`Se apuntarán ${rows.length} traspasos desde ${L.nombre(L.principal)} por ${eur(rows.reduce((s2, r) => s2 + r.importe, 0))}. ¿Seguir?`)) return;
  const btn = $('#doRep'); if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span>'; }
  try { await S.store.add('Diario', rows); await reload(); toast('Reparto hecho'); render(); } catch (e) { fail(e); render(); }
}
async function deshacerReparto() {
  const L = S.libro; const m = S.mes;
  const rows = L.activeRows.filter((r) => String(r.origen).startsWith(`rep:${m}:`));
  if (!confirm(`Se borrarán los ${rows.length} traspasos del reparto de ${mesLargo(m)}. El plan se mantiene. ¿Seguir?`)) return;
  try { await S.store.update('Diario', rows.map((r) => ({ ...r, borrado: 1 }))); await reload(); toast('Reparto deshecho'); render(); } catch (e) { fail(e); }
}

// ---------------- DIARIO ----------------
// Movimientos tiene cuatro pestañas (decisión del usuario): la lista de siempre y, antes en Informes, el libro diario, el libro mayor y el cierre de saldos
const MOV_TABS = [['mov', 'Movimientos'], ['libro', 'Diario'], ['mayor', 'Mayor'], ['cuadre', 'Cierres']];
const movTabsHtml = () => `<div class="seg" id="movtabs" style="margin-bottom:12px">${MOV_TABS.map(([k, l]) => `<button data-mt="${k}" class="${S.movTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
const bindMovTabs = () => $$('#movtabs [data-mt]').forEach((b) => { b.onclick = () => { S.movTab = b.dataset.mt; viewDiario(); scrollTo(0, 0); }; });
function viewDiario() {
  if (!MOV_TABS.some(([k]) => k === S.movTab)) S.movTab = 'mov';
  view().classList.toggle('wide', S.movTab !== 'mov');
  if (S.movTab !== 'mov') {
    const [t, d] = INF_HELP[S.movTab];
    view().innerHTML = `${movTabsHtml()}<details class="infohelp"><summary><strong>${esc(t)}</strong> · <span class="muted">${esc(d.split('.')[0])}.</span></summary><p class="small">${esc(d)}</p></details><div id="inf" style="margin-top:12px"></div>`;
    bindMovTabs(); ({ libro: infLibro, mayor: infMayor, cuadre: infCuadre })[S.movTab](); return;
  }
  const L = S.libro; const st = S.diario;
  const months = [...new Set(L.activeRows.map((r) => ym(r.fecha)))].sort().reverse();
  let rows = [...L.activeRows];
  if (st.mes) rows = rows.filter((r) => ym(r.fecha) === st.mes);
  if (st.cuenta) rows = rows.filter((r) => r.debe === st.cuenta || r.haber === st.cuenta);
  if (st.q) { const q = st.q.toLowerCase(); rows = rows.filter((r) => `${r.concepto} ${r.notas} ${L.nombre(r.debe)} ${L.nombre(r.haber)} ${fmt(r.importe)}`.toLowerCase().includes(q)); }
  rows.sort((a, b) => (b.fecha + b.creado).localeCompare(a.fecha + a.creado));
  const shown = rows.slice(0, st.n);
  let lastDay = ''; let html = '';
  for (const r of shown) { if (r.fecha !== lastDay) { if (lastDay) html += '</ul>'; html += `<div class="daysep">${esc(dayLabel(r.fecha))}</div><ul class="list">`; lastDay = r.fecha; } html += rowItem(r); }
  if (lastDay) html += '</ul>';
  const tot = rows.reduce((s, r) => s + (L.tipo(r.debe) === 'gasto' ? r.importe : 0), 0);
  const saldoCuenta = st.cuenta ? L.balanceToDate(st.cuenta) : null;

  view().innerHTML = `${movTabsHtml()}
    <div class="row" style="gap:8px;margin-bottom:12px"><input type="search" id="q" class="grow" placeholder="Buscar concepto, cuenta, importe…" value="${esc(st.q)}"><a class="btn" href="#/importar" id="goimp" title="Importar un extracto del banco">⇪ Importar</a></div>
    <div class="two">
      <select id="fm"><option value="">Todos los meses</option>${months.map((m) => `<option value="${m}" ${st.mes === m ? 'selected' : ''}>${esc(mesLargo(m))}</option>`).join('')}</select>
      <select id="fc"><option value="">Todas las cuentas</option>${accountOptions(() => true, st.cuenta)}</select>
    </div>
    <div class="row between small muted" style="margin:10px 2px 0"><span>${rows.length} movimientos</span><span>${tot ? `Gastos: ${eur(tot)}` : ''}${saldoCuenta !== null ? ` · Saldo cuenta: ${eur(saldoCuenta)}` : ''}</span></div>
    <div class="card" style="margin-top:8px">${html || '<div class="empty">Nada por aquí.</div>'}
    ${rows.length > shown.length ? '<button class="btn block" id="more" style="margin-top:10px">Ver más</button>' : ''}</div>`;
  $('#goimp').onclick = (e) => { e.preventDefault(); abrirImportar('extracto'); };
  bindMovTabs();
  const q = $('#q'); q.oninput = () => { st.q = q.value; clearTimeout(q._t); q._t = setTimeout(() => { viewDiario(); const n = $('#q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  $('#fm').onchange = (e) => { st.mes = e.target.value; st.n = 80; viewDiario(); };
  $('#fc').onchange = (e) => { st.cuenta = e.target.value; st.n = 80; viewDiario(); };
  $('#more')?.addEventListener('click', () => { st.n += 120; viewDiario(); });
  bindRowItems();
}

// ---------------- INFORMES ----------------
const INFORMES = [['pyg', 'PyG'], ['balance', 'Balance'], ['reporte', 'Reporte']];
const INF_HELP = {
  libro: ['Libro diario', 'Todos los asientos en orden de fecha. Cada uno dice qué cuenta recibe (debe) y cuál entrega (haber). Debe y haber siempre suman lo mismo.'],
  mayor: ['Libro mayor', 'Los mismos asientos, pero ordenados por cuenta: cada cuenta es una «T» con el debe a la izquierda y el haber a la derecha. Cada movimiento aparece dos veces: en el debe de una cuenta y en el haber de otra. Toca un apunte para ver sus dos mitades iluminadas.'],
  pyg: ['PyG · ¿cuánto ahorro?', 'Solo cuentas de gasto (6) e ingreso (7). Ingresos − gastos = ahorro. Los traspasos y el reparto no aparecen: solo mueven dinero entre tus cuentas.'],
  balance: ['Balance · ¿cuánto tengo?', 'Lo que tienes (bancos, inversiones, bienes) y lo que debes, a final de mes. Sube cada mes lo que ahorras.'],
  reporte: ['Reporte mensual', 'Un resumen ejecutivo del mes en dos páginas: ahorro, gastos frente a tu media, plan, balance y evolución. Para imprimir o guardar como PDF.'],
  cuadre: ['Cierre de saldos', 'Escribes lo que dice cada banco y Financito apunta una corrección donde no cuadre (céntimos, gastos olvidados).'],
};
function viewInformes() {
  if (!INFORMES.some(([k]) => k === S.informe)) S.informe = 'pyg';
  const [t, d] = INF_HELP[S.informe];
  view().innerHTML = `<div class="seg">${INFORMES.map(([k, l]) => `<button data-i="${k}" class="${S.informe === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <details class="infohelp"><summary><strong>${esc(t)}</strong> · <span class="muted">${esc(d.split('.')[0])}.</span></summary><p class="small">${esc(d)}</p>
      <div class="flowmap small"><span>Apuntar</span>→<span>Libro diario</span>→<span>Libro mayor</span>→<span>PyG (6 y 7)</span>+<span>Balance (1 a 5)</span></div>
      <p class="small muted">La pestaña <strong>Mes</strong> es la de caja: el reparto solo pasa dinero de ${esc(S.libro.principal ? S.libro.nombre(S.libro.principal) : 'tu cuenta principal')} a otras cuentas (traspasos), así que cambia el balance de cada cuenta pero no la PyG.</p></details>
    <div id="inf" style="margin-top:12px"></div>`;
  $$('.seg button[data-i]').forEach((b) => { b.onclick = () => { S.informe = b.dataset.i; viewInformes(); }; });
  ({ pyg: infPyG, balance: infBalance, reporte: infReporte })[INFORMES.some(([k]) => k === S.informe) ? S.informe : (S.informe = 'pyg')]();
}

// rango del periodo elegido
const periodRange = () => (S.periodo === 'año' ? [`${S.year}-01-01`, `${S.year}-12-31`] : [`${S.mes}-01`, `${S.mes}-31`]);
const shortDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
// número de asiento: orden cronológico dentro del año
function asientos(L) {
  const groups = new Map();
  for (const r of [...L.activeRows].sort((a, b) => (a.fecha + (a.creado || '')).localeCompare(b.fecha + (b.creado || '')))) {
    const k = r.asiento || r.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r);
  }
  const list = [...groups.values()].map((rows) => ({ rows, fecha: rows[0].fecha, concepto: rows.length > 1 ? rows[0].concepto.replace(/ · (intereses|capital).*/, '') : rows[0].concepto, clase: rows[0].clase, total: round2(rows.reduce((s, r) => s + r.importe, 0)) }));
  const byYear = {}; list.forEach((a) => { const y = a.fecha.slice(0, 4); byYear[y] = (byYear[y] || 0) + 1; a.n = byYear[y]; });
  return list;
}

function infLibro() {
  const L = S.libro; const [from, to] = periodRange();
  const all = asientos(L).filter((a) => a.fecha >= from && a.fecha <= to).reverse();
  S.libroN ??= 40; const shown = all.slice(0, S.libroN);
  const sideRows = (rows, side) => {
    const acc = {}; rows.forEach((r) => { const c = side === 'd' ? r.debe : r.haber; acc[c] = (acc[c] || 0) + r.importe; });
    return Object.entries(acc).map(([c, v]) => { const kk = L.kind(c); const ar = AREA[kk] || 'Balance';
      return `<div class="dl-acc"><span class="dl-name">${emojiFor(L.byCode[c])} ${esc(L.nombre(c))}<small><span class="chip area-${ar === 'PyG' ? 'pyg' : 'bal'}">${ar}</span> ${esc((MOVE[kk] || MOVE.contable)[side === 'd' ? 0 : 1])}</small></span><span class="dl-amt">${fmt(v)}</span></div>`; }).join('');
  };
  const dd = (iso) => { const d = new Date(`${iso}T12:00:00`); return `<b>${d.getDate()}</b>${MESES[d.getMonth()].toUpperCase()}`; };
  $('#inf').innerHTML = `${periodBar(infLibro)}
    <div class="small muted" style="margin:-4px 2px 8px">${all.length} asientos · ${eur(all.reduce((s, a) => s + a.total, 0), 0)} movidos</div>
    <div class="dl-head"><span></span><span>Debe · recibe</span><span>Haber · entrega</span></div>
    ${shown.map((a) => `<div class="asiento dl tap" data-id="${esc(a.rows[0].id)}">
      <div class="dl-what"><span class="dl-date">${dd(a.fecha)}</span><span class="dl-concept">${esc(a.concepto || '(sin concepto)')}${a.clase && a.clase !== 'corriente' ? `<span class="chip ${esc(a.clase)}">${esc(CLASES[a.clase] || a.clase)}</span>` : ''}</span></div>
      <div class="dl-col l">${sideRows(a.rows, 'd')}</div><div class="dl-col">${sideRows(a.rows, 'h')}</div>
    </div>`).join('') || '<div class="empty">Sin asientos en este periodo.</div>'}
    ${all.length > shown.length ? '<button class="btn block" id="more">Ver más</button>' : ''}`;
  $$('.asiento[data-id]').forEach((el) => { el.onclick = () => editEntry(el.dataset.id); });
  $('#more')?.addEventListener('click', () => { S.libroN += 60; infLibro(); });
}

// ---- tooltip con el asiento completo (las dos mitades: qué se mueve en balance y en PyG) ----
const AREA = { dinero: 'Balance', bien: 'Balance', deuda: 'Balance', contable: 'Balance', gasto: 'PyG', ingreso: 'PyG' };
const MOVE = { // [si va al debe, si va al haber]
  dinero: ['entra dinero', 'sale dinero'], bien: ['sube su valor', 'baja su valor'], deuda: ['debes menos', 'debes más'],
  gasto: ['gasto', 'devolución'], ingreso: ['ingreso que se anula', 'ingreso'], contable: ['debe', 'haber'],
};
const tipBtn = (r) => `<button type="button" class="tip-i" data-tip="${esc(r.asiento || r.id)}" aria-label="Ver asiento completo">i</button>`;
function asientoTip(key) {
  const L = S.libro; const rs = L.activeRows.filter((r) => (r.asiento || r.id) === key); if (!rs.length) return '';
  const part = (code, side, imp) => { const kk = L.kind(code); const ar = AREA[kk] || 'Balance';
    return `<div class="tip-row"><span class="tip-side">${side === 'd' ? 'Debe' : 'Haber'}</span><span class="tip-acc">${emojiFor(L.byCode[code])} ${esc(L.nombre(code))}<small><span class="chip area-${ar === 'PyG' ? 'pyg' : 'bal'}">${ar}</span> ${esc((MOVE[kk] || MOVE.contable)[side === 'd' ? 0 : 1])}</small></span><span class="tip-amt">${fmt(imp)}</span></div>`; };
  return `<div class="tip-head"><strong>${esc(rs[0].concepto || 'Apunte')}</strong><span class="muted">${esc(shortDate(rs[0].fecha))}</span></div>
    ${rs.map((r) => part(r.debe, 'd', r.importe)).join('')}${rs.map((r) => part(r.haber, 'h', r.importe)).join('')}
    <div class="tip-foot">Debe ${fmt(rs.reduce((a, r) => a + r.importe, 0))} = Haber ${fmt(rs.reduce((a, r) => a + r.importe, 0))} ✓</div>`;
}
function bindTips(root) {
  let tip = $('#tip'); if (!tip) { tip = document.createElement('div'); tip.id = 'tip'; tip.className = 'tip'; tip.hidden = true; document.body.appendChild(tip); }
  const show = (btn) => {
    tip.innerHTML = asientoTip(btn.dataset.tip); tip.hidden = false; tip.dataset.for = btn.dataset.tip;
    const b = btn.getBoundingClientRect(); const w = Math.min(320, innerWidth - 24); tip.style.width = `${w}px`;
    const x = Math.max(12, Math.min(b.left + b.width / 2 - w / 2, innerWidth - w - 12));
    const hgt = tip.offsetHeight; const y = b.bottom + 8 + hgt > innerHeight ? b.top - hgt - 8 : b.bottom + 8;
    tip.style.left = `${x}px`; tip.style.top = `${Math.max(8, y)}px`;
  };
  const hide = () => { tip.hidden = true; tip.dataset.for = ''; };
  const fine = matchMedia('(hover: hover)').matches;
  $$('[data-tip]', root).forEach((btn) => {
    if (fine) { btn.addEventListener('mouseenter', () => show(btn)); btn.addEventListener('mouseleave', hide); }
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (!tip.hidden && tip.dataset.for === btn.dataset.tip) hide(); else show(btn); });
  });
  if (!window.__tipDoc) { window.__tipDoc = true; document.addEventListener('click', () => { $('#tip') && ($('#tip').hidden = true); }); addEventListener('scroll', () => { $('#tip') && ($('#tip').hidden = true); }, { passive: true }); addEventListener('hashchange', () => { $('#tip') && ($('#tip').hidden = true); }); }
}

function infMayor() {
  const L = S.libro; const [from, to] = periodRange();
  if (S.mayorCuenta) return mayorCuenta(S.mayorCuenta);
  S.mayorVista ??= 'tabla';
  const rows = L.activeRows.filter((r) => r.fecha >= from && r.fecha <= to).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const sums = {};
  for (const r of rows) { (sums[r.debe] ??= { d: [], h: [] }).d.push(r); (sums[r.haber] ??= { d: [], h: [] }).h.push(r); }
  const codes = Object.keys(sums).sort((a, b) => a.localeCompare(b));
  const KORD = ['dinero', 'gasto', 'ingreso', 'deuda', 'bien', 'contable'];
  const toggle = `<div class="seg mini" style="margin-bottom:10px"><button data-mv="t" class="${S.mayorVista === 't' ? 'on' : ''}">Cuentas en T</button><button data-mv="tabla" class="${S.mayorVista === 'tabla' ? 'on' : ''}">Sumas y saldos</button></div>`;
  let body = '';
  if (S.mayorVista === 't') {
    const key = (r) => esc(r.asiento || r.id);
    const line = (r, side) => `<div class="tl" data-as="${key(r)}"><span class="tl-c">${esc(r.concepto || '')}</span><span class="tl-v">${fmt(r.importe)}${tipBtn(r)}</span><span class="tl-o">${side === 'd' ? '←' : '→'} ${esc(L.nombre(side === 'd' ? r.haber : r.debe))}</span></div>`;
    const MAX = 6;
    const tCard = (c) => {
      const { d, h } = sums[c]; const sd = round2(d.reduce((s, r) => s + r.importe, 0)); const sh = round2(h.reduce((s, r) => s + r.importe, 0));
      const dn = L.debitNormal(c); const mov = round2(dn ? sd - sh : sh - sd); const k = L.kind(c);
      const more = (arr) => (arr.length > MAX ? `<button class="tl-more" data-open="${esc(c)}">+${arr.length - MAX} más</button>` : '');
      return `<div class="tcard k-${k}"><button class="tc-head" data-open="${esc(c)}"><span class="pk-ic sm">${emojiFor(L.byCode[c])}</span><span class="tc-name">${esc(L.nombre(c))}</span><span class="tc-mov ${mov < 0 ? 'neg' : ''}">${mov > 0 ? '+' : ''}${fmt(mov)}</span></button>
        <div class="tc-cols"><div class="tc-col"><div class="tc-h">Debe</div>${d.slice(-MAX).map((r) => line(r, 'd')).join('') || '<div class="tl-empty">—</div>'}${more(d)}<div class="tc-sum">${fmt(sd)}</div></div>
        <div class="tc-col"><div class="tc-h">Haber</div>${h.slice(-MAX).map((r) => line(r, 'h')).join('') || '<div class="tl-empty">—</div>'}${more(h)}<div class="tc-sum">${fmt(sh)}</div></div></div></div>`;
    };
    const KTXT = { dinero: 'Bancos e inversiones · debe = entra, haber = sale', gasto: 'Gastos · casi todo en el debe', ingreso: 'Ingresos · casi todo en el haber', deuda: 'Deudas · haber = debes más, debe = devuelves', bien: 'Bienes', contable: 'Cuentas contables' };
    for (const k of KORD) {
      const cs = codes.filter((c) => L.kind(c) === k); if (!cs.length) continue;
      body += `<h3 class="tgroup">${esc(KTXT[k])}</h3><div class="tgrid">${cs.map(tCard).join('')}</div>`;
    }
    body = `<div id="hlinfo" class="banner" hidden></div>${body || '<div class="empty">Sin movimientos en este periodo.</div>'}`;
  } else {
    const GRP = { 1: 'Financiación y patrimonio', 2: 'Bienes (inmovilizado)', 4: 'Deudores y acreedores', 5: 'Bancos e inversiones', 6: 'Gastos', 7: 'Ingresos' };
    let html = ''; let cur = ''; let td = 0; let th = 0;
    for (const c of codes) {
      const g = c[0]; if (g !== cur) { cur = g; html += `<tr class="sec"><td colspan="4">${esc(g)} · ${esc(GRP[g] || 'Otras')}</td></tr>`; }
      const d = round2(sums[c].d.reduce((s, r) => s + r.importe, 0)); const h = round2(sums[c].h.reduce((s, r) => s + r.importe, 0)); td += d; th += h; const sal = L.debitNormal(c) ? d - h : h - d;
      html += `<tr class="tap" data-acc="${esc(c)}"><td><span class="ss-acc"><span class="pk-ic sm">${emojiFor(L.byCode[c])}</span><span class="ss-name">${esc(L.nombre(c))}</span><span class="ss-code">${esc(c)}</span></span></td><td class="n">${d ? eur(d, 0) : '<span class="muted">—</span>'}</td><td class="n">${h ? eur(h, 0) : '<span class="muted">—</span>'}</td><td class="n ${['gasto', 'ingreso'].includes(L.kind(c)) ? '' : cls(sal)}">${sal > 0 ? '+' : ''}${eur(sal, 0)}</td></tr>`;
    }
    body = `<div class="tablewrap"><table class="rep"><tr><th>Cuenta</th><th>Debe</th><th>Haber</th><th>Movimiento</th></tr>${html || '<tr><td colspan="4" class="muted">Sin movimientos</td></tr>'}
      <tr class="tot"><td>Total</td><td class="n">${eur(td, 0)}</td><td class="n">${eur(th, 0)}</td><td class="n">${Math.abs(td - th) < 0.01 ? '✓' : `<span class="neg">${fmt(td - th)}</span>`}</td></tr></table></div>
      <p class="small muted">En doble partida el total del debe siempre es igual al del haber. Toca una cuenta para ver su mayor.</p>`;
  }
  $('#inf').innerHTML = `${periodBar(infMayor)}
    <div class="row between wrap" style="gap:8px">${toggle}<div style="flex:1;min-width:220px">${pickerField('cuenta', '', () => true, '', { placeholder: 'Abrir el mayor de una cuenta…' })}</div></div>${body}`;
  bindPickers($('#inf'));
  $('#inf input[name=cuenta]').addEventListener('change', (e) => { S.mayorCuenta = e.target.value; infMayor(); });
  $$('#inf [data-mv]').forEach((b) => { b.onclick = () => { S.mayorVista = b.dataset.mv; infMayor(); }; });
  $$('#inf tr[data-acc], #inf [data-open]').forEach((el) => { el.onclick = () => { S.mayorCuenta = el.dataset.acc || el.dataset.open; infMayor(); scrollTo(0, 0); }; });
  bindTips($('#inf'));
  // tocar un apunte ilumina sus dos mitades (debe de una cuenta, haber de otra)
  $$('#inf .tl').forEach((el) => {
    el.onclick = () => {
      const k = el.dataset.as; const on = !el.classList.contains('hl');
      $$('#inf .tl.hl').forEach((x) => x.classList.remove('hl'));
      const info = $('#hlinfo');
      if (!on) { info.hidden = true; return; }
      $$(`#inf .tl[data-as="${CSS.escape(k)}"]`).forEach((x) => x.classList.add('hl'));
      const rs = rows.filter((r) => (r.asiento || r.id) === k);
      info.hidden = false;
      info.innerHTML = `<strong>${esc(rs[0].concepto || 'Apunte')}</strong> · ${esc(shortDate(rs[0].fecha))}<br>${rs.map((r) => `<span class="nowrap">Debe <strong>${esc(L.nombre(r.debe))}</strong> ${fmt(r.importe)} ⇄ Haber <strong>${esc(L.nombre(r.haber))}</strong> ${fmt(r.importe)}</span>`).join('<br>')}<div class="small muted">Las dos mitades están iluminadas en sus cuentas.</div>`;
    };
  });
}

function mayorCuenta(code) {
  const L = S.libro; const [from, to] = periodRange(); const dn = L.debitNormal(code);
  const sign = (r) => (r.debe === code ? 1 : -1) * (dn ? 1 : -1) * r.importe;
  const rowsAll = L.activeRows.filter((r) => r.debe === code || r.haber === code).sort((a, b) => (a.fecha + (a.creado || '')).localeCompare(b.fecha + (b.creado || '')));
  const c = L.byCode[code]; const k = c ? kindOf(c) : (/^[67]/.test(code) ? (code[0] === '6' ? 'gasto' : 'ingreso') : '');
  const pyg = k === 'gasto' || k === 'ingreso'; const yStart = `${from.slice(0, 4)}-01-01`;
  // las cuentas de gasto/ingreso se ponen a cero cada 1 de enero
  const ini = round2(rowsAll.filter((r) => r.fecha < from && (!pyg || r.fecha >= yStart)).reduce((s, r) => s + sign(r), 0));
  const rows = rowsAll.filter((r) => r.fecha >= from && r.fecha <= to);
  let saldo = ini; const d = rows.filter((r) => r.debe === code); const h = rows.filter((r) => r.haber === code);
  const sd = round2(d.reduce((s, r) => s + r.importe, 0)); const sh = round2(h.reduce((s, r) => s + r.importe, 0));
  const fin = round2(ini + (dn ? sd - sh : sh - sd));
  const tLine = (r) => `<div class="t-line tap" data-id="${esc(r.id)}"><span class="t-date">${esc(shortDate(r.fecha))}</span><span class="t-desc">${esc(r.concepto || '')}<small class="t-contra">${r.debe === code ? 'a' : 'de'} ${esc(L.nombre(r.debe === code ? r.haber : r.debe))}</small></span><span class="t-amt">${fmt(r.importe)}</span>${tipBtn(r)}</div>`;
  const area = AREA[k] || 'Balance';
  // T clásica: enfrente de cada columna, la otra mitad de esos movimientos (qué cuentas se movieron al otro lado), sumada por cuenta
  const enfrente = (list, lado) => { const por = {}; for (const r of list) { const o = lado === 'h' ? r.haber : r.debe; por[o] = round2((por[o] || 0) + r.importe); }
    return Object.entries(por).sort((a, b) => b[1] - a[1]).map(([o, v]) => `<div class="t-line"><span class="t-desc"><a href="#" class="t-go" data-go="${esc(o)}">${emojiFor(L.byCode[o])} ${esc(L.nombre(o))}</a></span><span class="t-amt">${fmt(v)}</span></div>`).join(''); };
  // cada movimiento con sus dos cuentas: a la izquierda la que va al debe, a la derecha la que va al haber
  const aCell = (acc, imp, side, r) => { const kk = L.kind(acc); const ar = AREA[kk] || 'Balance'; const me = acc === code;
    return `<div class="a-cell ${side === 'd' ? 'l' : ''} ${me ? 'me' : ''}"><span class="a-acc">${emojiFor(L.byCode[acc])} ${me ? `<strong>${esc(L.nombre(acc))}</strong>` : `<a href="#" class="t-go" data-go="${esc(acc)}">${esc(L.nombre(acc))}</a>`}<small><span class="chip area-${ar === 'PyG' ? 'pyg' : 'bal'}">${ar}</span> ${esc((MOVE[kk] || MOVE.contable)[side === 'd' ? 0 : 1])}</small></span><span class="a-amt">${fmt(imp)}</span></div>`; };
  const other = k === 'gasto' ? 'Solo los movimientos reales de esta cuenta. Pasa el ratón (o toca) por <span class="tip-i">i</span> para ver el asiento completo: de qué banco salió el dinero.'
    : k === 'ingreso' ? 'Solo los movimientos reales de esta cuenta. Pasa el ratón (o toca) por <span class="tip-i">i</span> para ver en qué banco entró el dinero.'
    : k === 'dinero' ? 'En un banco el <strong>debe</strong> es lo que entra y el <strong>haber</strong> lo que sale. Pasa el ratón (o toca) por <span class="tip-i">i</span> para ver a qué gasto, ingreso o cuenta va cada movimiento.' : '';
  $('#inf').innerHTML = `${periodBar(() => mayorCuenta(code))}
    <div class="row between" style="margin-bottom:8px"><button class="btn sm" id="back">‹ Todas las cuentas</button><span class="chip">${esc(c ? KIND_LABEL[kindOf(c)] : L.tipo(code))}</span></div>
    <div class="taccount">
      <div class="t-title"><span class="pk-ic">${emojiFor(c)}</span><div class="grow"><div class="t-name">${esc(L.nombre(code))} <span class="chip area-${area === 'PyG' ? 'pyg' : 'bal'}">${area}</span></div><div class="small muted">Cuenta ${esc(code)} · ${pyg ? 'acumulado del año antes de este periodo' : 'saldo inicial'} ${eur(ini)}</div></div></div>
      ${S.mayorModo === 'clasica' ? `<div class="t-cols">
        <div class="t-col"><div class="t-h">Debe <small>${dn ? 'suma' : 'resta'}</small></div>${d.map(tLine).join('') || '<div class="t-empty">—</div>'}<div class="t-sum">${fmt(sd)}</div></div>
        <div class="t-col"><div class="t-h">Haber <small>${dn ? 'resta' : 'suma'}</small></div>${h.map(tLine).join('') || '<div class="t-empty">—</div>'}<div class="t-sum">${fmt(sh)}</div></div>
      </div>${rows.length ? `<div class="t-otra"><div class="t-otra-h">La otra mitad de estos movimientos, por cuenta</div><div class="t-cols">
        <div class="t-col"><div class="t-h">Debe de otras cuentas <small>pareja de tu haber</small></div>${enfrente(h, 'd') || '<div class="t-empty">—</div>'}<div class="t-sum">${fmt(sh)}</div></div>
        <div class="t-col"><div class="t-h">Haber de otras cuentas <small>pareja de tu debe</small></div>${enfrente(d, 'h') || '<div class="t-empty">—</div>'}<div class="t-sum">${fmt(sd)}</div></div>
      </div></div>` : ''}` : `<div class="a-grid">
        <div class="a-h l">Debe</div><div class="a-h">Haber</div>
        ${rows.map((r) => `<div class="a-row tap" data-id="${esc(r.id)}"><div class="a-concept"><span class="muted">${esc(shortDate(r.fecha))}</span> ${esc(r.concepto || '')}</div>${aCell(r.debe, r.importe, 'd', r)}${aCell(r.haber, r.importe, 'h', r)}</div>`).join('') || '<div class="t-empty" style="grid-column:1/-1">Sin movimientos en este periodo.</div>'}
        <div class="a-sum l">${fmt(sd + sh)}</div><div class="a-sum">${fmt(sd + sh)} <b class="pos">✓</b></div>
      </div>`}
      <div class="row between" style="margin-top:10px;gap:8px;flex-wrap:wrap"><div class="seg mini"><button data-modo="asiento" class="${S.mayorModo !== 'clasica' ? 'on' : ''}">Con su pareja</button><button data-modo="clasica" class="${S.mayorModo === 'clasica' ? 'on' : ''}">T clásica</button></div>
        <span class="small muted">${S.mayorModo === 'clasica' ? 'Solo esta cuenta' : `Resaltado: ${esc(L.nombre(code))} · ${dn ? 'debe sube, haber baja' : 'haber sube, debe baja'}`}</span></div>
      <div class="t-saldo">${pyg ? 'Acumulado' : 'Saldo final'} <strong class="${cls(fin)}">${eur(fin)}</strong></div>
    </div>
    ${S.mayorModo === 'clasica' ? (other ? `<p class="small muted" style="margin:8px 2px">${other}</p>` : '') : `<p class="small muted" style="margin:8px 2px">Cada fila es un movimiento con sus dos cuentas: lo que va al <strong>debe</strong> a la izquierda y lo que va al <strong>haber</strong> a la derecha. ${k === 'dinero' ? `Si ${esc(L.nombre(code))} está en el haber, es que <strong>baja</strong> (sale dinero); si está en el debe, <strong>sube</strong>.` : k === 'gasto' ? 'El gasto sube en el debe y, enfrente, el banco del que salió baja en el haber.' : ''} El saldo solo cuenta la cuenta resaltada.</p>`}
    <h3>Movimiento a movimiento</h3>
    <div class="tablewrap"><table class="rep"><tr><th>Fecha</th><th>Concepto · contrapartida</th><th>Debe</th><th>Haber</th><th>Saldo</th></tr>
      <tr class="dim"><td>${esc(shortDate(from))}</td><td>${pyg ? 'Acumulado del año' : 'Saldo inicial'}</td><td></td><td></td><td class="n">${fmt(ini)}</td></tr>
      ${rows.map((r) => { saldo = round2(saldo + sign(r)); return `<tr class="tap" data-id="${esc(r.id)}"><td>${esc(shortDate(r.fecha))}</td><td>${esc(r.concepto || '')} <span class="muted">· <a href="#" class="t-go" data-go="${esc(r.debe === code ? r.haber : r.debe)}">${esc(L.nombre(r.debe === code ? r.haber : r.debe))}</a></span></td><td class="n">${r.debe === code ? fmt(r.importe) : ''}</td><td class="n">${r.haber === code ? fmt(r.importe) : ''}</td><td class="n">${fmt(saldo)}</td></tr>`; }).join('')}
    </table></div>`;
  $('#back').onclick = () => { S.mayorCuenta = ''; infMayor(); };
  $$('#inf [data-modo]').forEach((b) => { b.onclick = () => { S.mayorModo = b.dataset.modo; mayorCuenta(code); }; });
  $$('#inf [data-id]').forEach((el) => { el.onclick = () => editEntry(el.dataset.id); });
  bindTips($('#inf'));
  $$('#inf [data-go]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); S.mayorCuenta = a.dataset.go; mayorCuenta(a.dataset.go); scrollTo(0, 0); }; });
}

// selector de periodo común: Mes / Año
function periodBar(onChange, { allowYear = true } = {}) {
  if (!allowYear) S.periodo = 'mes';
  const isMes = S.periodo !== 'año';
  const label = isMes ? mesLargo(S.mes) : String(S.year);
  setTimeout(() => {
    $$('[data-per]').forEach((b) => { b.onclick = () => { S.periodo = b.dataset.per; if (S.periodo === 'año') S.year = Number(S.mes.slice(0, 4)); onChange(); }; });
    $$('[data-step]').forEach((b) => { b.onclick = () => { const k = Number(b.dataset.step); if (S.periodo === 'año') { S.year += k; S.mes = `${S.year}-${S.mes.slice(5)}`; } else { S.mes = addMonths(S.mes, k); S.year = Number(S.mes.slice(0, 4)); } onChange(); }; });
    $('[data-hoy]')?.addEventListener('click', () => { S.mes = ym(todayISO()); S.year = Number(S.mes.slice(0, 4)); onChange(); });
  }, 0);
  const hoy = S.periodo === 'año' ? S.year !== Number(todayISO().slice(0, 4)) : S.mes !== ym(todayISO());
  return `<div class="periodbar">
    ${allowYear ? `<div class="seg mini"><button data-per="mes" class="${isMes ? 'on' : ''}">Mes</button><button data-per="año" class="${!isMes ? 'on' : ''}">Año</button></div>` : ''}
    <div class="monthnav grow"><button class="iconbtn" data-step="-1" aria-label="Anterior">‹</button><strong>${esc(label)}</strong><button class="iconbtn" data-step="1" aria-label="Siguiente">›</button></div>
    ${hoy ? '<button class="btn sm" data-hoy>Hoy</button>' : ''}
  </div>`;
}
const cell = (v) => `<td class="n ${Math.abs(v) < 0.005 ? 'z' : ''}">${Math.abs(v) < 0.005 ? '–' : `${fmt(v, 0)}&nbsp;€`}</td>`;
const cellNeg = (v) => `<td class="n ${Math.abs(v) < 0.005 ? 'z' : cls(v)}">${Math.abs(v) < 0.005 ? '–' : `${fmt(v, 0)}&nbsp;€`}</td>`;
const cellDiff = (v, gasto = true) => `<td class="n ${Math.abs(v) < 0.5 ? 'z' : (gasto ? (v > 0 ? 'neg' : 'pos') : (v > 0 ? 'pos' : 'neg'))}">${Math.abs(v) < 0.5 ? '–' : `${v > 0 ? '+' : ''}${fmt(v, 0)}&nbsp;€`}</td>`;
const goAccount = (root) => $$('tr[data-acc]', root).forEach((tr) => { tr.onclick = () => { S.diario = { ...S.diario, cuenta: tr.dataset.acc, mes: S.periodo === 'año' ? '' : S.mes, q: '' }; location.hash = '#/diario'; }; });

// Preferencias de pantalla (pedido del usuario): se guardan en la hoja (Config `pref_<nombre>`, en JSON) para que valgan en todos los dispositivos,
// y también en este navegador por si no se puede escribir (demo, sin conexión). Se guardan un momento después del último cambio.
const PREF_DEF = { pyg: { mesCmp: false, mesAnio: true, anioMeses: true, anioCmp: false, vista: 'mes' } };
function pref(k) {
  S.prefs ??= {}; if (S.prefs[k]) return S.prefs[k];
  let v = null; try { v = JSON.parse(S.libro?.config?.[`pref_${k}`] || 'null'); } catch { v = null; }
  if (!v) { try { v = JSON.parse(LS.get(`pref_${k}`) || 'null'); } catch { v = null; } }
  return (S.prefs[k] = { ...PREF_DEF[k], ...(v && typeof v === 'object' ? v : {}) });
}
let prefReloj = null;
function setPref(k, cambios) {
  const v = { ...pref(k), ...cambios }; S.prefs[k] = v; LS.set(`pref_${k}`, JSON.stringify(v));
  clearTimeout(prefReloj);
  prefReloj = setTimeout(async () => { if (!['google', 'demo', 'prueba'].includes(S.store?.kind)) return; try { await setConfig(`pref_${k}`, JSON.stringify(S.prefs[k])); await reload(); } catch (e) { console.warn('No he podido guardar la preferencia', e); } }, 1500);
}

function infPyG() {
  const L = S.libro; const P = pref('pyg');
  if (!S.pygVistaPuesta) { S.pygVistaPuesta = true; if (P.vista === 'año') { S.periodo = 'año'; S.year = Number(S.mes.slice(0, 4)); } } // la vista con la que se abre, una vez por sesión
  const isMes = S.periodo !== 'año';
  // columnas según lo que se haya elegido en «Personalizar»; `dif` = columna de diferencia: va detrás de la columna `at` y resta values[a] − values[b]
  let cols; let dif = null;
  if (isMes) {
    const m = S.mes; const ant = addMonths(m, -1);
    cols = [{ label: MESES[Number(m.slice(5)) - 1], from: m, to: m }];
    if (P.mesCmp) { cols.push({ label: MESES[Number(ant.slice(5)) - 1], from: ant, to: ant }); dif = { at: 1, a: 0, b: 1 }; }
    if (P.mesAnio) cols.push({ label: 'En el año', from: `${m.slice(0, 4)}-01`, to: m });
  } else {
    const cur = ym(todayISO()); cols = [];
    if (P.anioMeses) {
      const months = Array.from({ length: 12 }, (_, i) => `${S.year}-${pad(i + 1)}`);
      const probe = L.pygCols(months.map((mm) => ({ from: mm, to: mm })));
      const has = (i) => probe.totalGastos[i] || probe.totalIngresos[i];
      const first = months.findIndex((_, i) => has(i));
      const keep = months.filter((mm, i) => (first < 0 || i >= first) && (mm <= cur || has(i)));
      cols = keep.map((mm) => ({ label: MESES[Number(mm.slice(5)) - 1], from: mm, to: mm }));
    }
    cols.push({ label: P.anioMeses ? 'Total' : String(S.year), from: `${S.year}-01`, to: `${S.year}-12`, total: true });
    if (P.anioCmp) { cols.push({ label: String(S.year - 1), from: `${S.year - 1}-01`, to: `${S.year - 1}-12` }); dif = { at: cols.length - 1, a: cols.length - 2, b: cols.length - 1 }; }
  }
  const diffAt = dif ? dif.at : -1;
  const p = L.pygCols(cols);
  const n = cols.length + (diffAt >= 0 ? 1 : 0);
  const head = `<tr><th></th>${cols.map((c, i) => `<th>${esc(c.label)}</th>${i === diffAt ? '<th>Dif.</th>' : ''}`).join('')}</tr>`;
  const cellsOf = (values, render = cell, gasto = true) => values.map((v, i) => `${render(v)}${i === diffAt ? cellDiff(values[dif.a] - values[dif.b], gasto) : ''}`).join('');
  // colores: ingresos en verde y gastos en amarillo, con un tono por bloque (fijos, variables, imprevistos, otros)
  const line = (r, gasto) => `<tr class="tap ${gasto ? `g-${r.bloque}` : 'ing'}" data-acc="${esc(r.code)}"><td>${esc(r.nombre)}</td>${cellsOf(r.values, cell, gasto)}</tr>`;
  const casilla = (k, txt) => `<label class="pers-op"><input type="checkbox" data-pref="${k}" ${P[k] ? 'checked' : ''}> ${txt}</label>`;
  const BLOQUES = [['fijos', 'Gastos fijos'], ['variables', 'Gastos variables'], ['imprevistos', 'Imprevistos'], ['financieros', 'Hipoteca, amortizaciones y otros']];
  const blockTotals = {};
  let gastosHtml = '';
  for (const [k, label] of BLOQUES) {
    const list = p.gastos.filter((r) => r.bloque === k); if (!list.length) continue;
    const tot = cols.map((_, i) => list.reduce((s2, r) => s2 + r.values[i], 0)); blockTotals[k] = tot;
    gastosHtml += `<tr class="sec2 g-${k}"><td>${label}</td>${cellsOf(tot)}</tr>${list.map((r) => line(r, true)).join('')}`;
  }
  const empty = `<tr><td class="muted" colspan="${n + 1}">Nada en este periodo</td></tr>`;
  $('#inf').innerHTML = `${periodBar(infPyG)}
    <details class="pers" ${S.pygPers ? 'open' : ''}><summary>⚙ Personalizar la tabla</summary>
      <div class="pers-g"><div><div class="pers-t">Vista Mes</div>${casilla('mesCmp', 'Comparar con el mes anterior')}${casilla('mesAnio', 'Columna «En el año»')}</div>
        <div><div class="pers-t">Vista Año</div>${casilla('anioMeses', 'Todos los meses, uno por columna')}${casilla('anioCmp', 'Comparar con el año anterior')}</div>
        <div><div class="pers-t">Al abrir la PyG</div><div class="seg mini">${[['mes', 'Mes'], ['año', 'Año']].map(([v, l]) => `<button type="button" data-prefvista="${v}" class="${P.vista === v ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>
      <p class="small muted" style="margin:8px 0 0">Se guarda en tu hoja: vale para todos tus dispositivos.</p></details>
    <div class="tablewrap"><table class="rep xhair pyg">${head}
      <tr class="sec ing"><td colspan="${n + 1}">Ingresos</td></tr>
      ${p.ingresos.map((r) => line(r, false)).join('') || empty}
      <tr class="sub ing"><td>Total ingresos</td>${cellsOf(p.totalIngresos, cell, false)}</tr>
      <tr class="sec gas"><td colspan="${n + 1}">Gastos</td></tr>
      ${gastosHtml || empty}
      <tr class="sub gas"><td>Total gastos</td>${cellsOf(p.totalGastos)}</tr>
      <tr class="tot res"><td>Ahorro (resultado)</td>${cellsOf(p.resultado, cellNeg, false)}</tr>
      <tr class="dim"><td>Ahorro sin imprevistos</td>${cellsOf(p.resultado.map((v, i) => v + p.imprevistos[i]), cellNeg, false)}</tr>
      ${[...p.ajustes.inv, ...p.ajustes.desc].some((v) => Math.abs(v) > 0.004) ? `<tr class="sec"><td colspan="${n + 1}">Aparte: no es cosa tuya</td></tr>
      ${p.ajustes.inv.some((v) => Math.abs(v) > 0.004) ? `<tr class="dim tap" data-acc="663"><td>± Variación de inversiones</td>${cellsOf(p.ajustes.inv, cellNeg, false)}</tr>` : ''}
      ${p.ajustes.desc.some((v) => Math.abs(v) > 0.004) ? `<tr class="dim tap" data-acc="659"><td>± Descuadres del cierre</td>${cellsOf(p.ajustes.desc, cellNeg, false)}</tr>` : ''}
      <tr class="dim"><td>= Cambio total de tu patrimonio</td>${cellsOf(p.resultadoTotal, cellNeg, false)}</tr>` : ''}
    </table></div>
    ${aplicacionHtml(isMes ? `${S.mes}-01` : `${S.year}-01-01`, isMes ? `${S.mes}-31` : `${S.year}-12-31`, isMes ? `en ${mesLargo(S.mes)}` : `en ${S.year}`)}
    ${invEvolHtml(isMes ? `${S.mes}-01` : `${S.year}-01-01`, isMes ? `${S.mes}-31` : `${S.year}-12-31`, isMes ? `en ${mesLargo(S.mes)}` : `en ${S.year}`)}
    ${isMes ? `<div class="kpis" style="margin-top:12px"><div class="kpi"><div class="lbl">Ahorro de ${esc(mesLargo(S.mes))}</div><div class="val ${cls(p.resultado[0])}">${eur(p.resultado[0], 0)}</div><div class="sub">ingresos − gastos</div></div><div class="kpi"><div class="lbl">Ingresos</div><div class="val">${eur(p.totalIngresos[0], 0)}</div></div><div class="kpi"><div class="lbl">Gastos</div><div class="val">${eur(p.totalGastos[0], 0)}</div><div class="sub">${p.imprevistos[0] ? `${eur(p.imprevistos[0], 0)} imprevistos` : 'sin imprevistos'}</div></div></div>` : ''}
    <p class="small muted">Toca una línea para ver sus movimientos. Los traspasos entre tus cuentas y las compras de bienes (piso, coche…) no aparecen aquí porque no son ni ingreso ni gasto. Lo que suben o bajan tus inversiones y los descuadres del cierre van aparte, debajo del ahorro: cambian tu patrimonio, pero no dicen nada de cómo has llevado el mes.</p>`;
  goAccount($('#inf')); crosshair($('#inf'));
  $('.pers', $('#inf')).addEventListener('toggle', (e) => { S.pygPers = e.currentTarget.open; });
  $$('[data-pref]', $('#inf')).forEach((c) => { c.onchange = () => { setPref('pyg', { [c.dataset.pref]: c.checked }); infPyG(); }; });
  $$('[data-prefvista]', $('#inf')).forEach((b) => { b.onclick = () => { setPref('pyg', { vista: b.dataset.prefvista }); infPyG(); }; });
}

// «Qué has hecho con tu ahorro»: el resultado de la PyG repartido entre las cuentas de balance
const APL = [
  ['inversion', '📈', 'Inversiones', 'aportado + revalorización', 'sacado de inversiones'],
  ['fondo', '🧰', 'Fondo de imprevistos', 'apartado', 'usado'],
  ['bancos', '🏦', 'Bancos y efectivo', 'se queda en tus cuentas', 'sale de tus cuentas'],
  ['bienes', '📦', 'Bienes', 'comprados', 'pierden valor (amortización)'],
  ['deudas', '🏛️', 'Deudas', 'capital devuelto', 'deuda nueva'],
  ['otros', '⚙️', 'Sin cuenta de banco', 'ajustes contables', 'gastos sin banco asignado (histórico)'],
];
// «Tus inversiones»: sitio fijo, siempre aparte del ahorro, en PyG, Gráficos y Reporte
function invEvolHtml(from, to, label, { compacto = false } = {}) {
  const L = S.libro; const e = L.invEvol(from, to); if (!e) return '';
  const base = (x) => x.ini + Math.max(0, x.aportado); const pctDe = (x) => (base(x) > 0 ? x.variacion / base(x) : null);
  const pct = pctDe(e);
  const sg = (v) => `${v > 0 ? '+' : ''}${eur(v, 0)}`;
  const paso = (l, v, c = '') => `<div class="ie-paso"><span class="small muted">${l}</span><strong class="${c}">${v}</strong></div>`;
  const flujo = `<div class="ie-flow">${paso('Valían', eur(e.ini, 0))}<span class="ie-op">${e.aportado >= 0 ? '+' : '−'}</span>${paso(e.aportado >= 0 ? 'Has metido' : 'Has sacado', eur(Math.abs(e.aportado), 0))}<span class="ie-op">${e.variacion >= 0 ? '+' : '−'}</span>${paso('El mercado', `${eur(Math.abs(e.variacion), 0)}${pct !== null ? ` <small>(${e.variacion >= 0 ? '+' : '−'}${fmt(Math.abs(pct) * 100, 1)} %)</small>` : ''}`, cls(e.variacion))}<span class="ie-op">=</span>${paso('Valen', eur(e.fin, 0))}</div>`;
  if (compacto) return `<div class="r-box ie"><h2>Tus inversiones ${esc(label)}</h2><p class="small muted" style="margin:0 0 8px">Aparte del ahorro: no es ingreso ni gasto, pero conviene verlo.</p>${flujo}</div>`;
  // En pantalla, con la misma forma que «Qué has hecho con tu ahorro» (pedido del usuario): una fila por inversión con lo que ha subido o bajado,
  // y al tocarla, los cambios de valor apuntados. El total es la «variación de inversiones» que la PyG enseña aparte.
  const movs = (code) => L.balRows.filter((r) => r.fecha >= from && r.fecha <= to && r.clase !== 'apertura' && ((r.debe === code && ['gasto', 'ingreso'].includes(L.tipo(r.haber))) || (r.haber === code && ['gasto', 'ingreso'].includes(L.tipo(r.debe)))))
    .map((r) => ({ fecha: r.fecha, concepto: r.concepto, v: r.debe === code ? r.importe : -r.importe })).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const filas = [...e.cuentas].sort((a, b) => Math.abs(b.variacion) - Math.abs(a.variacion)); const max = Math.max(...filas.map((x) => Math.abs(x.variacion)), 1);
  // lo mismo, sacado de la PyG (663/763), para comprobar que cuadra
  const enPyG = round2(L.activeRows.filter((r) => r.fecha >= from && r.fecha <= to).reduce((t, r) => t + (AJ_REV.has(r.haber) ? r.importe : 0) - (AJ_REV.has(r.debe) ? r.importe : 0), 0));
  const cuadra = Math.abs(enPyG - e.variacion) < 0.01;
  return `<div class="card apl ie"><div class="row between"><h3 style="margin:0;min-width:0">Cómo han ido tus inversiones ${esc(label)}</h3><strong class="${cls(e.variacion)}" style="white-space:nowrap">${sg(e.variacion)}</strong></div>
    <p class="small muted" style="margin:4px 0 10px">Aparte del ahorro: no es ingreso ni gasto tuyo, es lo que ha hecho el mercado con lo que tienes invertido.</p>
    ${flujo}
    <div style="margin-top:10px">${filas.map((x) => { const v = x.variacion; const pc = pctDe(x); const d = movs(x.code);
      return `<details class="apl-row"><summary><span class="apl-name">${emojiFor(L.byCode[x.code])} ${esc(x.nombre)}<small>valían ${eur(x.ini, 0)}${Math.abs(x.aportado) > 0.5 ? ` · ${x.aportado > 0 ? 'metido' : 'sacado'} ${eur(Math.abs(x.aportado), 0)}` : ''} · valen ${eur(x.fin, 0)}</small></span>
        <span class="apl-bar"><span class="apl-fill ${v < 0 ? 'neg' : ''}" style="width:${Math.abs(v) > 0.004 ? Math.max(2, (Math.abs(v) / max) * 100) : 0}%"></span></span>
        <span class="apl-v ${v < 0 ? 'neg' : ''}">${Math.abs(v) > 0.004 ? sg(v) : '—'}</span><span class="apl-pct">${pc !== null && Math.abs(v) > 0.004 ? `${v > 0 ? '+' : '−'}${fmt(Math.abs(pc) * 100, 1)} %` : ''}</span></summary>
        <ul class="apl-det">${d.length ? d.map((m) => `<li><span>${esc(shortDate(m.fecha))} · ${esc(m.concepto)}</span><span class="${m.v < 0 ? 'neg' : ''}">${m.v > 0 ? '+' : ''}${eur(m.v, 0)}</span></li>`).join('') : '<li><span>Sin cambios de valor apuntados en este periodo.</span><span></span></li>'}</ul></details>`; }).join('')}</div>
    <div class="apl-tot"><span>${cuadra ? 'Total = variación de la PyG' : 'Total'}</span><span style="white-space:nowrap">${sg(e.variacion)}${cuadra ? ' <b class="pos">✓</b>' : ''}</span></div>
    <p class="small muted" style="margin:8px 0 0">El valor solo cambia cuando lo actualizas en el cierre de saldos: entre cierre y cierre no se mueve.${cuadra ? '' : ` En la PyG salen ${eur(enPyG, 0)} porque parte se apuntó contra otra categoría.`}</p></div>`;
}
function aplicacionHtml(from, to, label) {
  const L = S.libro; const a = L.aplicacion(from, to); const inv = L.invertido(from, to);
  const lines = APL.filter(([k]) => Math.abs(a[k]) > 0.5);
  if (!lines.length) return '';
  const res = a.total; const max = Math.max(...lines.map(([k]) => Math.abs(a[k])), 1);
  const det = (k) => a.detalle.filter((x) => x.grupo === k).sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
  return `<div class="card apl"><div class="row between"><h3 style="margin:0">Qué has hecho con tu ahorro ${esc(label)}</h3><strong class="${cls(res)}">${eur(res, 0)}</strong></div>
    <p class="small muted" style="margin:4px 0 10px">${res >= 0 ? 'Tu ahorro (ingresos − gastos) no desaparece: está en alguna de tus cuentas. Así se ha repartido:' : 'Has gastado más de lo que ha entrado. La diferencia ha salido de tus cuentas (y aun así puedes haber movido dinero a otras):'}</p>
    ${lines.map(([k, ic, name, pos, neg]) => { const v = a[k]; const d = det(k); return `<details class="apl-row"><summary><span class="apl-name">${ic} ${esc(name)}<small>${esc(v >= 0 ? pos : neg)}${k === 'inversion' && Math.abs(inv) > 0.5 ? ` · aportado ${eur(inv, 0)}` : ''}</small></span>
        <span class="apl-bar"><span class="apl-fill ${v < 0 ? 'neg' : ''}" style="width:${Math.max(2, (Math.abs(v) / max) * 100)}%"></span></span>
        <span class="apl-v ${v < 0 ? 'neg' : ''}">${v > 0 ? '+' : ''}${eur(v, 0)}</span><span class="apl-pct">${res > 0 && v > 0 ? `${fmt((v / res) * 100, 0)} %` : ''}</span></summary>
        ${d.length > 1 || (d[0] && d[0].nombre !== name) ? `<ul class="apl-det">${d.map((x) => `<li><span>${emojiFor(L.byCode[x.code])} ${esc(x.nombre)}</span><span class="${x.v < 0 ? 'neg' : ''}">${x.v > 0 ? '+' : ''}${eur(x.v, 0)}</span></li>`).join('')}</ul>` : ''}</details>`; }).join('')}
    <div class="apl-tot"><span>Total = ahorro de la PyG</span><span>${eur(res, 0)} <b class="pos">✓</b></span></div></div>`;
}

function dondeAhorroHtml(m) {
  const L = S.libro; const list = L.dondeAhorro(m);
  const ahorro = L.pygCols([{ from: m, to: m }]).resultado[0];
  const total = round2(list.reduce((s2, x) => s2 + x.aporta, 0));
  if (!list.length) return '';
  const KL = { dinero: 'en bancos e inversiones', bien: 'en bienes', deuda: 'pagando deudas' };
  const desc = (x) => (x.kind === 'deuda' ? (x.aporta >= 0 ? 'deuda pagada' : 'deuda nueva') : x.kind === 'bien' ? (x.aporta >= 0 ? 'bien comprado' : 'pierde valor (amortización)') : x.aporta >= 0 ? 'ha crecido' : 'ha bajado');
  return `<div class="card" style="margin-bottom:12px"><div class="row between"><h3 style="margin:0">Dónde ha ido tu ahorro</h3><strong class="${cls(ahorro)}">${eur(ahorro, 0)}</strong></div>
    <p class="small muted" style="margin:4px 0 6px">Tu ahorro del mes (ingresos − gastos) es exactamente lo que han cambiado tus cuentas.</p>
    <ul class="list">${list.map((x) => `<li class="tap" data-acc="${esc(x.code)}"><span class="pk-ic">${emojiFor(L.byCode[x.code])}</span><div class="grow"><div class="t">${esc(x.nombre)}</div><div class="s">${desc(x)}</div></div><div class="amount ${cls(x.aporta)}">${x.aporta > 0 ? '+' : ''}${eur(x.aporta)}</div></li>`).join('')}</ul>
    ${Math.abs(total - ahorro) > 0.5 ? `<p class="small neg">No cuadra por ${eur(total - ahorro)}: revisa asientos de apertura o ajustes de este mes.</p>` : `<p class="small muted" style="margin-bottom:0">${Object.entries(list.reduce((a2, x) => { a2[x.kind] = (a2[x.kind] || 0) + x.aporta; return a2; }, {})).map(([k, v]) => `${eur(v, 0)} ${KL[k] || ''}`).join(' · ')}</p>`}</div>`;
}

// balance de situación en dos mitades: activo | pasivo + patrimonio neto
function balanceSheetHtml(b) {
  const L = S.libro; const v = vizMode();
  const grpOf = (x) => (L.isInv(x.code) ? 'Inversiones' : (displayGroup(L.byCode[x.code]) || x.grupo));
  // grupos con su desglose por cuenta: [grupo, total, color, [{code, nombre, saldo}]]
  const build = (list) => { const o = {}; list.filter((x) => Math.abs(x.saldo) > 0.5).forEach((x) => { (o[grpOf(x)] ??= []).push(x); });
    return Object.entries(o).map(([g, l]) => [g, round2(l.reduce((s2, x) => s2 + x.saldo, 0)), l.sort((p1, p2) => p2.saldo - p1.saldo)]).filter(([, t]) => Math.abs(t) > 0.5).sort((p1, p2) => p2[1] - p1[1]); };
  const act = build(b.activo); const pas = build(b.pasivo); const pn = b.patrimonioNeto;
  const COL = { 'Bancos y efectivo': v.s[0], Inversiones: v.s[2], Bienes: v.s[3] };
  const A = act.map(([g, val, l], i) => [g, val, COL[g] || v.s[[4, 6, 7][i % 3]], l]);
  // patrimonio neto: lo que pusiste al empezar + lo que has ahorrado desde entonces
  const pnDet = [...b.pn.filter((x) => Math.abs(x.saldo) > 0.5).map((x) => ({ code: x.code, nombre: x.nombre, saldo: x.saldo })), ...(() => { const aj = L.ajustesAcumulados(b.month); const ah = round2(b.resultado - aj); return [...(Math.abs(ah) > 0.5 ? [{ code: '', nombre: 'Ahorro acumulado (ingresos − gastos)', saldo: ah }] : []), ...(Math.abs(aj) > 0.5 ? [{ code: '', nombre: 'Variación de inversiones y descuadres', saldo: aj }] : [])]; })()];
  const P = [...pas.map(([g, val, l]) => [g, val, v.s[1], l]), ['Patrimonio neto', pn, v.s[6], pnDet]];
  const tot = Math.max(b.totalActivo, b.totalPasivo + Math.max(pn, 0), 1);
  const blocks = (items) => items.filter(([, val]) => val > 0).map(([g, val, col]) => `<div class="bs-blk" style="flex-grow:${val};background:${col}" title="${esc(g)}: ${eur(val, 0)}"><span>${val / tot > 0.12 ? `${esc(g)}<b>${eur(val, 0)}</b>` : ''}</span></div>`).join('');
  const rows = (items) => items.map(([g, val, col, l]) => `<li class="bs-g"><span class="bs-sw" style="background:${col}"></span><span class="grow">${esc(g)}</span><strong class="${val < 0 ? 'neg' : ''}">${eur(val, 0)}</strong></li>
    ${l.map((x) => `<li class="bs-acc ${x.code ? 'tap' : ''}" ${x.code ? `data-acc="${esc(x.code)}"` : ''}><span class="bs-ic">${x.code ? emojiFor(L.byCode[x.code]) : '💶'}</span><span class="grow">${esc(x.nombre)}${x.code ? ` <span class="ss-code">${esc(x.code)}</span>` : ''}</span><span class="${x.saldo < 0 ? 'neg' : ''}">${eur(x.saldo, 0)}</span></li>`).join('')}`).join('');
  return `<div class="card bsheet"><div class="bs-cols">
      <div><div class="bs-h">Lo que tienes <small>activo</small></div><div class="bs-stack" style="height:${Math.max(40, (b.totalActivo / tot) * 200)}px">${blocks(A)}</div><ul class="bs-list">${rows(A)}</ul><div class="bs-tot"><span>Total activo</span><strong>${eur(b.totalActivo, 0)}</strong></div></div>
      <div><div class="bs-h">Cómo se financia <small>pasivo + patrimonio neto</small></div><div class="bs-stack" style="height:${Math.max(40, ((b.totalPasivo + Math.max(pn, 0)) / tot) * 200)}px">${blocks(P)}</div><ul class="bs-list">${rows(P)}</ul><div class="bs-tot"><span>Total pasivo + PN</span><strong>${eur(b.totalPasivo + pn, 0)}</strong></div></div>
    </div><p class="small muted" style="margin:8px 0 0">Las dos mitades suman lo mismo: todo lo que tienes es tuyo (patrimonio neto) o lo debes (pasivo). Toca una cuenta para ver su mayor.</p></div>`;
}

function needsApertura() {
  return `<div class="banner warn">Aún no has metido tus <strong>saldos iniciales</strong>. Sin ellos Financito no sabe cuánto dinero tienes, solo lo que entra y sale. <a href="#/ajustes" id="goap">Introducirlos →</a></div>`;
}

function infBalance() {
  const L = S.libro; const cur = ym(todayISO()); const isMes = S.periodo !== 'año';
  const start = L.inicio ? ym(L.inicio) : null;
  let months;
  if (isMes) months = [addMonths(S.mes, -1), S.mes];
  else months = Array.from({ length: 12 }, (_, i) => `${S.year}-${pad(i + 1)}`).filter((m) => m <= cur);
  if (start) months = months.filter((m) => m >= start);
  const top = `${periodBar(infBalance)}${L.inicio ? '' : needsApertura()}`;
  if (!months.length) { $('#inf').innerHTML = `${top}<div class="empty">Tus saldos empiezan en ${esc(mesLargo(start))}. Antes de esa fecha solo hay estadísticas de gastos.</div>`; return; }
  const bals = months.map((m) => L.balance(m)); const target = bals[bals.length - 1];
  const withDiff = isMes && bals.length === 2;
  const head = `<tr><th></th>${months.map((m) => `<th>${isMes ? `fin ${MESES[Number(m.slice(5)) - 1].toLowerCase()}` : MESES[Number(m.slice(5)) - 1]}</th>`).join('')}${withDiff ? '<th>Variación</th>' : ''}</tr>`;
  const n = months.length + (withDiff ? 1 : 0);
  const codesBy = (key) => { const set = new Map(); bals.forEach((b) => b[key].forEach((x) => set.set(x.code, x))); return [...set.values()].sort((a, b) => a.code.localeCompare(b.code)); };
  const valsOf = (key, code) => bals.map((b) => b[key].find((y) => y.code === code)?.saldo || 0);
  const row = (label, vals, klass = '', acc = '') => `<tr class="${klass}${acc ? ' tap' : ''}" ${acc ? `data-acc="${esc(acc)}"` : ''}><td>${esc(label)}</td>${vals.map(cell).join('')}${withDiff ? cellDiff(vals[1] - vals[0], false) : ''}</tr>`;
  const section = (key, title) => {
    const list = codesBy(key).filter((x) => valsOf(key, x.code).some((v) => Math.abs(v) > 0.004)); const groups = {};
    list.forEach((x) => (groups[displayGroup(L.byCode[x.code]) || x.grupo] ??= []).push(x));
    if (!list.length) return '';
    return `<tr class="sec"><td colspan="${n + 1}">${title}</td></tr>${Object.entries(groups).map(([g, l]) => `${l.map((x) => row(x.nombre, valsOf(key, x.code), '', x.code)).join('')}${l.length > 1 && Object.keys(groups).length > 1 ? row(`Total ${g.toLowerCase()}`, bals.map((b) => b[key].filter((y) => l.some((z) => z.code === y.code)).reduce((s, y) => s + y.saldo, 0)), 'sub dim') : ''}`).join('')}`;
  };
  $('#inf').innerHTML = `${top}
    ${balanceSheetHtml(target)}
    <div class="kpis" style="margin-bottom:12px"><div class="kpi"><div class="lbl">Patrimonio neto · fin de ${esc(MESES[Number(target.month.slice(5)) - 1].toLowerCase())}</div><div class="val">${eur(target.patrimonioNeto, 0)}</div><div class="sub">${withDiff ? `${target.patrimonioNeto - bals[0].patrimonioNeto >= 0 ? '+' : ''}${eur(target.patrimonioNeto - bals[0].patrimonioNeto, 0)} en el mes` : 'lo que tienes − lo que debes'}</div></div>
    <div class="kpi"><div class="lbl">Lo que tienes</div><div class="val">${eur(target.totalActivo, 0)}</div></div><div class="kpi"><div class="lbl">Lo que debes</div><div class="val">${eur(target.totalPasivo, 0)}</div></div></div>
    <div class="tablewrap"><table class="rep xhair">${head}
      ${section('activo', 'Lo que tienes (activo)')}
      ${row('Total activo', bals.map((b) => b.totalActivo), 'sub')}
      ${section('pasivo', 'Lo que debes (pasivo)')}
      ${row('Total deudas', bals.map((b) => b.totalPasivo), 'sub')}
      ${row('Patrimonio neto', bals.map((b) => b.patrimonioNeto), 'tot')}
      <tr class="dim"><td>¿Cuadra la contabilidad?</td>${bals.map((b) => `<td class="n">${Math.abs(b.descuadre) < 0.01 ? '✓' : `<span class="neg">${fmt(b.descuadre)}</span>`}</td>`).join('')}${withDiff ? '<td></td>' : ''}</tr>
    </table></div>
    <p class="small muted">Saldos a final de mes${L.inicio ? `, contando desde tu apertura del ${esc(L.inicio)}` : ''}. La variación del patrimonio debería coincidir con tu ahorro del mes (más revalorizaciones).</p>`;
  $('#goap')?.addEventListener('click', () => { setTimeout(apertura, 50); });
  goAccount($('#inf')); crosshair($('#inf'));
  $$('#inf li.bs-acc[data-acc]').forEach((li) => { li.onclick = () => { S.movTab = 'mayor'; S.mayorCuenta = li.dataset.acc; location.hash = '#/diario'; scrollTo(0, 0); }; });
}

// al pasar el ratón por una celda se sombrean su fila y su columna
function crosshair(root) {
  if (!matchMedia('(hover: hover)').matches) return;
  $$('table.xhair', root).forEach((t) => {
    let col = -1;
    const paint = (i) => { if (i === col) return; $$('.xcol', t).forEach((c) => c.classList.remove('xcol')); col = i; if (i > 0) $$('tr', t).forEach((tr) => tr.cells[i] && tr.cells[i].colSpan === 1 && tr.cells[i].classList.add('xcol')); };
    t.addEventListener('mouseover', (e) => { const c = e.target.closest('td,th'); if (c && t.contains(c)) paint(c.closest('tr').querySelector('[colspan]') ? -1 : c.cellIndex); });
    t.addEventListener('mouseleave', () => paint(-1));
  });
}

let chartLib = null;
async function loadChart() {
  if (window.Chart) return window.Chart;
  chartLib ??= new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js'; s.onload = () => res(window.Chart); s.onerror = rej; document.head.appendChild(s); });
  return chartLib;
}
// ================= GRÁFICOS =================
// Paleta categórica fija (validada para daltonismo); el color sigue a la entidad, no al puesto.
const VIZ = {
  light: { s: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'], grid: '#e3e7e0', ink: '#667066', surface: '#ffffff' },
  dark: { s: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'], grid: '#2b332e', ink: '#94a096', surface: '#171c19' },
};
const vizMode = () => (matchMedia('(prefers-color-scheme: dark)').matches ? VIZ.dark : VIZ.light);
const PALETTE = VIZ.light.s;
async function chartReady() {
  const Chart = await loadChart(); const v = vizMode();
  Chart.defaults.color = v.ink; Chart.defaults.borderColor = v.grid; Chart.defaults.font.family = 'system-ui, sans-serif';
  S.charts?.forEach((c) => c.destroy()); S.charts = [];
  return Chart;
}

const isoD = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dOf = (iso) => new Date(`${iso}T12:00:00`);
const addDays = (iso, k) => { const d = dOf(iso); d.setDate(d.getDate() + k); return isoD(d); };
const daysBetween = (a, b) => Math.round((dOf(b) - dOf(a)) / 864e5) + 1;
const mondayOf = (iso) => { const d = dOf(iso); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return isoD(d); };
const endOfMonth = (ymStr) => `${ymStr}-${pad(lastDay(Number(ymStr.slice(0, 4)), Number(ymStr.slice(5))))}`;

const RANGOS = [
  ['7d', '7 días'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['mespasado', 'Mes pasado'], ['30d', '30 días'],
  ['trim', 'Trimestre'], ['3m', '3 meses'], ['ano', 'Este año'], ['12m', '12 meses'], ['todo', 'Todo'], ['custom', 'Elegir fechas'],
];
S.g ??= { r: 'mes', off: 0, from: '', to: '', cat: '', banco: '', blq: '', imp: false, rev: false, rep: true };

// rango [from, to] del preset con desplazamiento (‹ ›)
function gRange() {
  const g = S.g; const t = todayISO(); const o = g.off; const curM = ym(t);
  switch (g.r) {
    case '7d': return [addDays(t, -6 + 7 * o), addDays(t, 7 * o)];
    case '30d': return [addDays(t, -29 + 30 * o), addDays(t, 30 * o)];
    case 'semana': { const m = addDays(mondayOf(t), 7 * o); return [m, addDays(m, 6)]; }
    case 'mes': { const m = addMonths(curM, o); return [`${m}-01`, endOfMonth(m)]; }
    case 'mespasado': { const m = addMonths(curM, o - 1); return [`${m}-01`, endOfMonth(m)]; }
    case 'trim': { const q0 = addMonths(`${curM.slice(0, 4)}-${pad(Math.floor((Number(curM.slice(5)) - 1) / 3) * 3 + 1)}`, 3 * o); return [`${q0}-01`, endOfMonth(addMonths(q0, 2))]; }
    case '3m': { const a = addMonths(curM, -2 + 3 * o); return [`${a}-01`, endOfMonth(addMonths(a, 2))]; }
    case 'ano': { const y = Number(curM.slice(0, 4)) + o; return [`${y}-01-01`, `${y}-12-31`]; }
    case '12m': { const a = addMonths(curM, -11 + 12 * o); return [`${a}-01`, endOfMonth(addMonths(a, 11))]; }
    case 'todo': { const f = S.libro.activeRows.reduce((m, r) => (r.fecha < m ? r.fecha : m), t); return [f, t]; }
    default: return [g.from || `${curM}-01`, g.to || t];
  }
}
function gLabel(from, to) {
  const f = dOf(from); const tt = dOf(to);
  const sameY = from.slice(0, 4) === to.slice(0, 4);
  if (from.slice(8) === '01' && to === endOfMonth(ym(to))) {
    if (ym(from) === ym(to)) return mesLargo(ym(from)).replace(/^./, (c) => c.toUpperCase());
    if (sameY && from.slice(5, 7) === '01' && to.slice(5, 7) === '12') return from.slice(0, 4);
    return `${MESES[f.getMonth()]}${sameY ? '' : ` ${f.getFullYear()}`} – ${MESES[tt.getMonth()]} ${tt.getFullYear()}`;
  }
  const o = { day: 'numeric', month: 'short' };
  return `${f.toLocaleDateString('es-ES', o)}${sameY ? '' : ` ${f.getFullYear()}`} – ${tt.toLocaleDateString('es-ES', o)} ${tt.getFullYear()}`;
}

// movimientos de gasto e ingreso del rango (devoluciones restan)
function gMovs(from, to) {
  const L = S.libro; const g = S.g; const gastos = []; const ingresos = [];
  const bankOf = (code) => (['dinero', 'deuda'].includes(L.kind(code)) ? code : '');
  for (const r of L.activeRows) {
    if (r.fecha < from || r.fecha > to) continue;
    const td = L.tipo(r.debe); const th = L.tipo(r.haber); const imp = r.clase === 'imprevisto';
    if (td === 'gasto' || th === 'gasto') {
      const sign = td === 'gasto' ? 1 : -1; const code = td === 'gasto' ? r.debe : r.haber; const banco = bankOf(td === 'gasto' ? r.haber : r.debe);
      if (g.cat && code !== g.cat) continue;
      if (g.banco && banco !== g.banco) continue;
      gastos.push({ r, code, banco, v: sign * r.importe, bloque: L.bloque(code, imp), imp });
    }
    if (th === 'ingreso' || td === 'ingreso') {
      const sign = th === 'ingreso' ? 1 : -1; const code = th === 'ingreso' ? r.haber : r.debe; const banco = bankOf(th === 'ingreso' ? r.debe : r.haber);
      if (g.banco && banco !== g.banco) continue;
      ingresos.push({ r, code, banco, v: sign * r.importe });
    }
  }
  return { gastos, ingresos };
}
const sumV = (a) => round2(a.reduce((s, x) => s + x.v, 0));
const groupSum = (a, key) => { const o = {}; a.forEach((x) => { o[x[key]] = (o[x[key]] || 0) + x.v; }); return o; };

// cubetas de tiempo según la longitud del rango
function gBuckets(from, to) {
  const n = daysBetween(from, to); const out = [];
  if (n <= 14) { for (let d = from; d <= to; d = addDays(d, 1)) out.push({ k: d, a: d, b: d, l: String(Number(d.slice(8))) }); return { unit: 'día', out }; }
  if (n <= 130) {
    for (let a = mondayOf(from); a <= to; a = addDays(a, 7)) { const b = addDays(a, 6); out.push({ k: a, a: a < from ? from : a, b: b > to ? to : b, l: dOf(a).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) }); }
    return { unit: 'semana', out };
  }
  for (let m = ym(from); m <= ym(to); m = addMonths(m, 1)) out.push({ k: m, a: `${m}-01` < from ? from : `${m}-01`, b: endOfMonth(m) > to ? to : endOfMonth(m), l: `${MESES[Number(m.slice(5)) - 1]}${ym(from).slice(0, 4) !== ym(to).slice(0, 4) ? ` ${m.slice(2, 4)}` : ''}` });
  return { unit: 'mes', out };
}
const inB = (b, fecha) => fecha >= b.a && fecha <= b.b;

const delta = (cur, prev, goodUp) => {
  if (!prev) return '<span class="muted">sin datos del periodo anterior</span>';
  const p = ((cur - prev) / Math.abs(prev)) * 100; if (Math.abs(p) < 0.5) return '<span class="muted">= que el periodo anterior</span>';
  const good = goodUp ? p > 0 : p < 0;
  return `<span class="${good ? 'pos' : 'neg'}">${p > 0 ? '▲' : '▼'} ${fmt(Math.abs(p), 0)} %</span> <span class="muted">vs anterior</span>`;
};
// barras horizontales en HTML: legibles, con número y tocables
function hbars(entries, total, prevMap, attr) {
  const max = Math.max(...entries.map(([, v]) => v), 1);
  return `<div class="hb">${entries.map(([code, v]) => {
    const pv = prevMap?.[code] || 0; const d = pv ? ((v - pv) / pv) * 100 : null;
    return `<button class="hb-row" ${attr}="${esc(code)}"><span class="hb-name"><span class="pk-ic sm">${emojiFor(S.libro.byCode[code])}</span>${esc(S.libro.nombre(code) || 'Sin cuenta')}</span>
      <span class="hb-track"><span class="hb-fill" style="width:${Math.max(1.5, (v / max) * 100)}%"></span></span>
      <span class="hb-val">${eur(v, 0)}<small>${total ? `${fmt((v / total) * 100, 0)} %` : ''}${d !== null && Math.abs(d) >= 1 ? ` · <span class="${d > 0 ? 'neg' : 'pos'}">${d > 0 ? '▲' : '▼'}${fmt(Math.abs(d), 0)}%</span>` : ''}</small></span></button>`;
  }).join('')}</div>`;
}

// Gráficos en dos modos:
//  · Panorama (sin filtros): una sola historia que cuadra. Ingresos − gastos por bloque = ahorro, y a dónde ha ido ese ahorro.
//  · Lupa (filtrando categoría o banco): solo lo que tiene sentido para ese filtro, comparado con tu media y con el año pasado.
const BLQ_DEF = [['fijos', 'Fijos', 0], ['variables', 'Variables', 2], ['imprevistos', 'Imprevistos', 1], ['financieros', 'Hipoteca y otros', 6]];
const APL_DEF = [['inversion', 'Invertido'], ['fondo', 'Fondo de imprevistos'], ['bancos', 'Se quedó en tus bancos'], ['bienes', 'Bienes'], ['deudas', 'Deuda pagada'], ['otros', 'Sin banco (histórico)']];
const conceptoKey = (s) => norm(s).replace(/[^a-z ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !['compra', 'tarj', 'tarjeta', 'pago', 'con', 'del', 'las', 'los'].includes(w)).slice(0, 3).join(' ') || norm(s).trim();
// valor de referencia: media diaria de los 12 meses anteriores × días del periodo, y el mismo periodo del año pasado
function gRefs(from, to, fn) {
  const L = S.libro; const n = daysBetween(from, to); const first = L.activeRows.reduce((m, r) => (r.fecha < m ? r.fecha : m), from);
  const yFrom = addDays(from, -365); const yTo = addDays(from, -1);
  const media = first <= yFrom ? (fn(yFrom, yTo) / 365) * n : null;
  const lyFrom = `${Number(from.slice(0, 4)) - 1}${from.slice(4)}`; const lyTo = `${Number(to.slice(0, 4)) - 1}${to.slice(4)}`;
  const ly = first <= lyFrom ? fn(lyFrom, lyTo) : null;
  return { media, ly };
}
const cmp = (cur, ref, label, goodUp) => {
  if (ref === null || ref === undefined || Math.abs(ref) < 0.5) return '';
  const p = ((cur - ref) / Math.abs(ref)) * 100;
  if (Math.abs(p) < 1) return `<div class="small muted">≈ ${label}</div>`;
  const good = goodUp ? p > 0 : p < 0;
  return `<div class="small"><span class="${good ? 'pos' : 'neg'}">${p > 0 ? '▲' : '▼'} ${fmt(Math.abs(p), 0)} %</span> <span class="muted">vs ${label} (${eur(ref, 0)})</span></div>`;
};

async function viewGraficos() {
  const L = S.libro; const g = S.g;
  const [from, to] = gRange(); const n = daysBetween(from, to); const hoy = todayISO();
  const lupa = !!(g.cat || g.banco);
  const steppable = !['todo', 'custom'].includes(g.r);
  const pickBtn = (key, label, val) => `<button class="gchip sel ${val ? 'on' : ''}" data-pick="${key}">${esc(val ? L.nombre(val) : label)} ▾</button>`;
  const toolbar = `<div class="gtoolbar">
      <div class="gchips">${RANGOS.map(([k, l]) => `<button class="gchip ${g.r === k ? 'on' : ''}" data-r="${k}">${l}</button>`).join('')}</div>
      <div class="row between gnav">
        ${steppable ? '<button class="iconbtn" data-off="-1" aria-label="Periodo anterior">‹</button>' : '<span></span>'}
        <div class="gtitle"><strong>${esc(gLabel(from, to))}</strong><small class="muted">${n} días</small></div>
        ${steppable ? `<button class="iconbtn" data-off="1" aria-label="Periodo siguiente" ${g.off >= 0 ? 'disabled' : ''}>›</button>` : '<span></span>'}
      </div>
      ${g.r === 'custom' ? `<div class="two"><div class="field"><label class="lbl">Desde</label><input type="date" id="gf" value="${esc(from)}"></div><div class="field"><label class="lbl">Hasta</label><input type="date" id="gt" value="${esc(to)}"></div></div>` : ''}
      <div class="gchips">${pickBtn('cat', '🔍 Categoría', g.cat)}${pickBtn('banco', '🔍 Banco', g.banco)}
        <button class="gchip sel ${g.imp ? 'on' : ''}" data-imp aria-pressed="${g.imp}">${g.imp ? '✓ ' : ''}Con imprevistos</button>
        <button class="gchip sel ${g.rev ? 'on' : ''}" data-rev aria-pressed="${!!g.rev}">${g.rev ? '✓ ' : ''}Con variación de inversiones</button></div>
    </div>`;

  const bind = () => {
    $$('[data-r]', view()).forEach((b) => { b.onclick = () => { g.r = b.dataset.r; g.off = 0; if (g.r === 'custom' && !g.from) { g.from = from; g.to = to; } viewGraficos(); }; });
    $$('[data-off]', view()).forEach((b) => { b.onclick = () => { g.off += Number(b.dataset.off); viewGraficos(); }; });
    $('#gf')?.addEventListener('change', (e) => { g.from = e.target.value; viewGraficos(); });
    $('#gt')?.addEventListener('change', (e) => { g.to = e.target.value; viewGraficos(); });
    $('[data-imp]').onclick = () => { g.imp = !g.imp; viewGraficos(); };
    $('[data-rev]').onclick = () => { g.rev = !g.rev; viewGraficos(); };
    $$('[data-clear]', view()).forEach((b) => { b.onclick = () => { g.cat = ''; g.banco = ''; g.blq = ''; viewGraficos(); scrollTo(0, 0); }; });
    $$('[data-pick]', view()).forEach((b) => {
      b.onclick = () => {
        const key = b.dataset.pick;
        if (g[key]) { g[key] = ''; viewGraficos(); return; }
        openPicker({ title: key === 'cat' ? 'Ver con lupa una categoría' : 'Ver con lupa un banco', selected: g[key], filter: (c) => (key === 'cat' ? isGasto(c) : ['dinero', 'deuda'].includes(kindOf(c))), onPick: (code) => { g[key] = code; viewGraficos(); scrollTo(0, 0); } });
      };
    });
    $$('[data-cat]', view()).forEach((b) => { b.onclick = () => { g.cat = b.dataset.cat; viewGraficos(); scrollTo(0, 0); }; });
    $$('[data-banco]', view()).forEach((b) => { b.onclick = () => { g.banco = b.dataset.banco; viewGraficos(); scrollTo(0, 0); }; });
    $$('[data-blq]', view()).forEach((b) => { b.onclick = () => { g.blq = g.blq === b.dataset.blq ? '' : b.dataset.blq; viewGraficos(); $('#gwhere')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }; });
    $$('li[data-id]', view()).forEach((li) => { li.onclick = () => editEntry(li.dataset.id); });
    $('[data-rep]')?.addEventListener('click', () => { g.rep = g.rep === false; viewGraficos(); });
  };

  // ---------- datos del periodo ----------
  // revalorizaciones y descuadres del cierre (659/759/663/763) no son gasto ni ingreso de tu día a día:
  // en el panorama van aparte, como un tramo propio después del ahorro
  // con «Con variación de inversiones» (g.rev) las revalorizaciones (663/763) sí entran como ingreso/gasto; los descuadres (659/759) siempre van aparte
  const REV = new Set(['663', '763']); const DESC = new Set(['659', '759']);
  const noAj = (x) => !DESC.has(x.code) && (g.rev || !REV.has(x.code));
  const gMovsReal = (a, b) => { const m = gMovs(a, b); return { ...m, ingresos: m.ingresos.filter(noAj), gastos: m.gastos.filter(noAj) }; };
  const cur = gMovs(from, to);
  let ajNet = 0; let revNet = 0; let descNet = 0;
  if (!lupa) {
    const net = (set) => round2(sumV(cur.ingresos.filter((x) => set.has(x.code))) - sumV(cur.gastos.filter((x) => set.has(x.code))));
    revNet = g.rev ? 0 : net(REV); descNet = net(DESC); ajNet = round2(revNet + descNet);
    cur.ingresos = cur.ingresos.filter(noAj); cur.gastos = cur.gastos.filter(noAj);
  }
  const gastosAll = cur.gastos; const impAll = gastosAll.filter((x) => x.imp);
  const gastos = g.imp ? gastosAll : gastosAll.filter((x) => !x.imp);
  const { unit, out: B } = gBuckets(from, to);

  if (!lupa) {
    // ===================== PANORAMA =====================
    const I = sumV(cur.ingresos); const GT = sumV(gastosAll); const A = round2(I - GT);
    const inv = L.invertido(from, to); const apl = L.aplicacion(from, to, { rev: !!g.rev });
    const blq = Object.fromEntries(BLQ_DEF.map(([k]) => [k, round2(gastosAll.filter((x) => x.bloque === k).reduce((s, x) => s + x.v, 0))]));
    const refs = gRefs(from, to, (a, b) => { const m = gMovsReal(a, b); return { I: sumV(m.ingresos), G: sumV(m.gastos) }; });
    const rI = (k) => (refs[k] ? refs[k].I : null); const rG = (k) => (refs[k] ? refs[k].G : null); const rA = (k) => (refs[k] ? refs[k].I - refs[k].G : null);
    const v = vizMode(); const COL = Object.fromEntries(BLQ_DEF.map(([k, , ci]) => [k, v.s[ci]]));
    // cascada: barras flotantes sobre una misma escala
    const R = A; const lo = Math.min(0, A); const hi = Math.max(I, GT, 1); const span = hi - lo; const pos = (x) => ((x - lo) / span) * 100;
    let run = I;
    const wfRow = (label, val, a, b, color, attr = '', sub = '', strong = false) => `<button class="wf-row ${strong ? 'strong' : ''} ${attr ? '' : 'static'}" ${attr}><span class="wf-l">${label}${sub ? `<small>${sub}</small>` : ''}</span><span class="wf-track"><span class="wf-bar" style="left:${pos(Math.min(a, b))}%;width:${Math.max(0.8, Math.abs(pos(b) - pos(a)))}%;background:${color}"></span></span><span class="wf-v">${val}</span></button>`;
    let wf = wfRow('Ingresos', eur(I, 0), 0, I, v.s[5], 'data-goto="ging"', '', true);
    for (const [k, l] of BLQ_DEF) {
      if (Math.abs(blq[k]) < 0.5) continue;
      wf += wfRow(`− ${l}`, eur(blq[k], 0), run, run - blq[k], COL[k], `data-blq="${k}"`, g.blq === k ? 'viendo' : `${I > 0 ? fmt((blq[k] / I) * 100, 0) : '–'} %`);
      run -= blq[k];
    }
    wf += wfRow(`= ${A >= 0 ? 'Ahorro' : 'Te has comido ahorro'}`, eur(A, 0), 0, A, A >= 0 ? v.s[2] : 'var(--neg)', '', I > 0 ? `${fmt((A / I) * 100, 0)} % de lo que entra` : '', true);
    // revalorizaciones y descuadres: fuera de la cascada, en una nota aparte al final
    const ajHtml = Math.abs(descNet) >= 0.5 ? `<p class="small muted wf-aparte">Aparte, sin contar en nada de lo anterior: descuadres del cierre de saldos por <strong>${eur(descNet, 0)}</strong>.</p>` : '';
    const ieHtml = g.rev ? '' : invEvolHtml(from, to, 'en este periodo');
    const aplRows = APL_DEF.filter(([k]) => Math.abs(apl[k]) >= 0.5);
    const aplHtml = aplRows.length ? `<div class="wf-split"><div class="small muted" style="margin-bottom:4px">${R >= 0 ? 'Y ese ahorro está en:' : 'Y ha salido de:'}</div>${aplRows.map(([k, l]) => `<div class="wf-apl"><span>${esc(l)}</span><span class="wf-apl-bar"><span style="width:${Math.min(100, (Math.abs(apl[k]) / Math.max(...aplRows.map(([kk]) => Math.abs(apl[kk])))) * 100)}%"></span></span><strong class="${apl[k] < 0 ? 'neg' : ''}">${eur(apl[k], 0)}</strong></div>`).join('')}<div class="small muted" style="margin-top:4px">Suma ${eur(apl.total, 0)} = ${Math.abs(ajNet) >= 0.5 ? 'el resultado total' : 'el ahorro'} de arriba.</div></div>` : '';

    const gWhere = g.blq ? gastos.filter((x) => x.bloque === g.blq) : gastos;
    const porCat = Object.entries(groupSum(gWhere, 'code')).filter(([, x]) => x > 0.004).sort((a, b) => b[1] - a[1]);
    const GW = sumV(gWhere);
    const porIng = Object.entries(groupSum(cur.ingresos, 'code')).filter(([, x]) => x > 0.004).sort((a, b) => b[1] - a[1]);
    const porBanco = Object.entries(groupSum(gastos, 'banco')).filter(([c, x]) => c && x > 0.004).sort((a, b) => b[1] - a[1]);
    const blqName = Object.fromEntries(BLQ_DEF.map(([k, l]) => [k, l]));
    // «Entra y sale» siempre por meses: los del periodo y, si son menos de 6, los anteriores para tener contexto
    const mHasta = ym(to < hoy ? to : hoy); const mDesde = ym(from);
    const mesesRango = monthsBetween(mDesde, mHasta).length;
    const mesesES = monthsBetween(mesesRango < 6 ? addMonths(mHasta, -5) : mDesde, mHasta);
    const esData = mesesES.map((m) => { const mm = gMovsReal(`${m}-01`, endOfMonth(m)); return { m, I: sumV(mm.ingresos), b: Object.fromEntries(BLQ_DEF.map(([k]) => [k, round2(mm.gastos.filter((x) => x.bloque === k).reduce((s2, x) => s2 + x.v, 0))])) }; });

    view().innerHTML = `${toolbar}
      <div class="kpis g4">
        <div class="kpi"><div class="lbl">Ingresos</div><div class="val">${eur(I, 0)}</div>${cmp(I, rI('media'), 'tu media', true) || cmp(I, rI('ly'), 'hace un año', true)}</div>
        <div class="kpi"><div class="lbl">Gastos</div><div class="val">${eur(GT, 0)}</div>${impAll.length ? `<div class="small muted">${eur(sumV(impAll), 0)} son imprevistos</div>` : ''}${cmp(GT, rG('media'), 'tu media', false)}</div>
        <div class="kpi"><div class="lbl">Ahorro</div><div class="val ${A < 0 ? 'neg' : 'pos'}">${eur(A, 0)}</div><div class="small muted">${I > 0 ? `${fmt((A / I) * 100, 0)} % de lo que entra` : 'ingresos − gastos'}${Math.abs(ajNet) >= 0.5 ? ` · aparte, ${eur(ajNet, 0)} de ${[Math.abs(revNet) >= 0.5 && 'inversiones', Math.abs(descNet) >= 0.5 && 'descuadres'].filter(Boolean).join(' y ')}` : ''}</div>${cmp(A, rA('media'), 'tu media', true)}</div>
        <div class="kpi"><div class="lbl">De ello, invertido</div><div class="val">${eur(inv, 0)}</div><div class="small muted">${A > 0 ? `${fmt((inv / A) * 100, 0)} % de tu ahorro` : 'dinero nuevo a inversión'}</div></div>
      </div>
      <div class="ggrid">
        <div class="card span2"><div class="row between"><h3>Cómo se reparte lo que entra</h3><span class="small muted">toca un tramo para ver su detalle</span></div>
          <div class="wf">${wf}</div>${aplHtml}${ajHtml}</div>${ieHtml}
        <div class="card span2"><div class="row between"><h3>Entra y sale</h3><span class="small muted">por mes</span></div><div class="chartbox"><canvas id="g1"></canvas></div>
          <p class="small muted" style="margin-bottom:0">Los gastos van apilados con los mismos colores de arriba.${mesesES.length > mesesRango ? ' Los meses en claro quedan fuera del periodo elegido; salen para que tengas contexto.' : ''}</p></div>
        <div class="card" id="gwhere"><div class="row between"><h3>En qué se va${g.blq ? ` · ${esc(blqName[g.blq])}` : ''}</h3>${g.blq ? '<button class="gchip sm on" data-blq="' + esc(g.blq) + '">✕ todos</button>' : ''}</div>
          ${porCat.length ? hbars(porCat, GW, null, 'data-cat') : '<div class="empty">Sin gastos en este periodo.</div>'}
          <p class="small muted" style="margin-bottom:0">Suma ${eur(GW, 0)}${g.imp || g.blq === 'imprevistos' ? '' : ' (sin imprevistos)'}. Toca una categoría para verla con lupa.</p></div>
        <div class="card" id="ging"><h3>De dónde entra</h3>${porIng.length ? hbars(porIng, I, null, 'data-noop') : '<div class="empty">Sin ingresos en este periodo.</div>'}
          <p class="small muted" style="margin-bottom:0">Suma ${eur(I, 0)}.</p></div>
        <div class="card"><div class="row between"><h3>Ahorro acumulado</h3><button class="gchip sel sm ${g.rep !== false ? 'on' : ''}" data-rep>${g.rep !== false ? '✓ ' : ''}Repartido por días</button></div><div class="chartbox sm"><canvas id="g3"></canvas></div>
          <p class="small muted" style="margin-bottom:0">${to < hoy ? `Termina en los ${eur(A, 0)} de ahorro del periodo (los de la cascada).` : `Va hasta hoy; al acabar el periodo llegará al ahorro de la cascada.`}</p></div>
        <div class="card"><h3>Desde dónde pagas</h3>${porBanco.length ? hbars(porBanco, sumV(gastos), null, 'data-banco') : '<div class="empty">—</div>'}<p class="small muted" style="margin-bottom:0">Toca un banco para verlo con lupa.</p></div>
        <div class="card"><div class="row between"><h3>Imprevistos</h3><strong>${eur(sumV(impAll), 0)}</strong></div>
          <ul class="list">${[...impAll].sort((a, b) => b.r.fecha.localeCompare(a.r.fecha)).slice(0, 6).map((x) => `<li class="tap" data-id="${esc(x.r.id)}"><span class="pk-ic">${emojiFor(L.byCode[x.code])}</span><div class="grow"><div class="t">${esc(x.r.concepto || '')}</div><div class="s">${esc(shortDate(x.r.fecha))} · ${esc(L.nombre(x.code))}</div></div><div class="amount">${eur(x.v)}</div></li>`).join('') || '<li class="muted">Ninguno en este periodo 🎉</li>'}</ul></div>
        ${L.inicio && n > 45 ? '<div class="card"><h3>Patrimonio neto</h3><div class="chartbox sm"><canvas id="g5"></canvas></div></div>' : ''}
      </div>`;
    bind();
    $$('[data-goto]', view()).forEach((b) => { b.onclick = () => $(`#${b.dataset.goto}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    $$('[data-noop]', view()).forEach((b) => { b.style.cursor = 'default'; });

    let Chart; try { Chart = await chartReady(); } catch { view().insertAdjacentHTML('afterbegin', '<div class="banner warn">No se pudo cargar la librería de gráficos (¿sin conexión?). Las listas sí funcionan.</div>'); return; }
    const money = { callbacks: { label: (c) => `${c.dataset.label ? `${c.dataset.label}: ` : ''}${eur(c.parsed.y ?? c.parsed)}` } };
    const yAxis = { ticks: { callback: (x) => `${fmt(x, 0)} €`, maxTicksLimit: 5 }, grid: { color: v.grid }, border: { display: false } };
    const xAxis = { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 12 } };
    const legend = { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, useBorderRadius: true, borderRadius: 2 } };
    const labels = B.map((b) => b.l); const hover = { mode: 'index', intersect: false };
    const dentro = (m) => m >= mDesde && m <= ym(to); const tono = (c, m) => (dentro(m) ? c : `${c}55`);
    const ds = [{ label: 'Ingresos', data: esData.map((x) => x.I), backgroundColor: esData.map((x) => tono(v.s[5], x.m)), stack: 'i', borderRadius: 4, maxBarThickness: 30 }];
    for (const [k, l] of BLQ_DEF) {
      const data = esData.map((x) => x.b[k]);
      if (data.some((x) => x)) ds.push({ label: l, data, backgroundColor: esData.map((x) => tono(COL[k], x.m)), stack: 'g', borderColor: v.surface, borderWidth: { top: 1 }, maxBarThickness: 30 });
    }
    const esLabels = mesesES.map((m) => `${MESES[Number(m.slice(5)) - 1]}${mesesES[0].slice(0, 4) !== mHasta.slice(0, 4) ? ` ${m.slice(2, 4)}` : ''}`);
    const solid = [v.s[5], ...BLQ_DEF.filter(([k]) => esData.some((x) => x.b[k])).map(([k]) => COL[k])];
    const legendES = { ...legend, labels: { ...legend.labels, generateLabels: (ch) => Chart.defaults.plugins.legend.labels.generateLabels(ch).map((l, i) => ({ ...l, fillStyle: solid[i], strokeStyle: solid[i] })) } };
    S.charts.push(new Chart($('#g1'), { type: 'bar', data: { labels: esLabels, datasets: ds }, options: { maintainAspectRatio: false, interaction: hover, plugins: { legend: legendES, tooltip: money }, scales: { x: { ...xAxis, stacked: true }, y: { ...yAxis, stacked: true } }, datasets: { bar: { categoryPercentage: 0.7, barPercentage: 0.9 } } } }));
    // ahorro acumulado (con prorrateo opcional de lo mensual) y, debajo, lo invertido acumulado
    const mensual = (x, ing) => ing || x.bloque === 'fijos' || x.bloque === 'financieros';
    const tramo = (b, x, ing) => {
      if (g.rep === false || !mensual(x, ing)) return inB(b, x.r.fecha) ? x.v : 0;
      const m = ym(x.r.fecha); const a = `${m}-01` < from ? from : `${m}-01`; const z = endOfMonth(m) > to ? to : endOfMonth(m);
      const ia = b.a > a ? b.a : a; const iz = b.b < z ? b.b : z;
      return iz < ia ? 0 : (x.v * daysBetween(ia, iz)) / daysBetween(a, z);
    };
    let acc = 0;
    const accData = B.map((b) => (b.a > hoy ? null : (acc = round2(acc + cur.ingresos.reduce((s2, x) => s2 + tramo(b, x, true), 0) - gastosAll.reduce((s2, x) => s2 + tramo(b, x, false), 0)))));
    S.charts.push(new Chart($('#g3'), { type: 'line', data: { labels, datasets: [
      { label: 'Ahorro acumulado', data: accData, borderColor: v.s[2], backgroundColor: `${v.s[2]}22`, fill: 'origin', borderWidth: 2, tension: 0.25, pointRadius: B.length > 20 ? 0 : 3, pointHoverRadius: 4 },
    ] }, options: { maintainAspectRatio: false, interaction: hover, plugins: { legend: { display: false }, tooltip: money }, scales: { x: xAxis, y: yAxis } } }));
    if ($('#g5')) {
      const ms = monthsBetween(ym(from) < ym(L.inicio) ? ym(L.inicio) : ym(from), ym(to < hoy ? to : hoy));
      S.charts.push(new Chart($('#g5'), { type: 'line', data: { labels: ms.map((m) => `${MESES[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`), datasets: [{ label: 'Patrimonio neto', data: ms.map((m) => L.balance(m).patrimonioNeto), borderColor: v.s[0], borderWidth: 2, tension: 0.25, pointRadius: 3, pointBackgroundColor: v.s[0], pointBorderColor: v.surface, pointBorderWidth: 2 }] }, options: { maintainAspectRatio: false, interaction: hover, plugins: { legend: { display: false }, tooltip: money }, scales: { x: xAxis, y: yAxis } } }));
    }
    return;
  }

  // ===================== LUPA =====================
  const G = sumV(gastos);
  const gastosTodo = (() => { const keep = { cat: g.cat, banco: g.banco }; g.cat = ''; g.banco = ''; const m = gMovs(from, to); Object.assign(g, keep); return g.imp ? m.gastos : m.gastos.filter((x) => !x.imp); })();
  const share = sumV(gastosTodo) ? (G / sumV(gastosTodo)) * 100 : 0;
  const refs = gRefs(from, to, (a, b) => { const m = gMovs(a, b); return sumV(g.imp ? m.gastos : m.gastos.filter((x) => !x.imp)); });
  const titulo = [g.cat && L.nombre(g.cat), g.banco && `pagado con ${L.nombre(g.banco)}`].filter(Boolean).join(' · ');
  const nMov = gastos.length; const ticket = nMov ? G / nMov : 0;
  // límite (si el periodo es un mes y la categoría lo tiene)
  const lim = g.cat && from.slice(8) === '01' && to === endOfMonth(ym(from)) ? L.presupuesto(ym(from)).find((p) => String(p.code ?? p.cuenta) === g.cat) : null;
  const limV = lim ? num(lim.importe ?? lim.limite) : 0;
  // conceptos (comercios) agrupados
  const grupos = {};
  for (const x of gastos) { const k = conceptoKey(x.r.concepto || L.nombre(x.code)); (grupos[k] ??= { n: 0, v: 0, names: {} }); grupos[k].n++; grupos[k].v += x.v; const nm = (x.r.concepto || L.nombre(x.code)).trim(); grupos[k].names[nm] = (grupos[k].names[nm] || 0) + 1; }
  const topCon = Object.values(grupos).map((o) => ({ ...o, label: Object.entries(o.names).sort((a, b) => b[1] - a[1])[0][0] })).sort((a, b) => b.v - a.v).slice(0, 10);
  const maxCon = Math.max(1, ...topCon.map((o) => o.v));
  const otra = g.cat ? Object.entries(groupSum(gastos, 'banco')).filter(([c, x]) => c && x > 0.004).sort((a, b) => b[1] - a[1]) : Object.entries(groupSum(gastos, 'code')).filter(([, x]) => x > 0.004).sort((a, b) => b[1] - a[1]);
  const saldo = g.banco && L.inicio ? L.balanceToDate(g.banco, to < hoy ? to : hoy) : null;
  // evolución: 12 meses hasta el final del periodo, con el periodo marcado
  const mEnd = ym(to < hoy ? to : hoy); const meses = monthsBetween(addMonths(mEnd, -11), mEnd);
  const keep = { cat: g.cat, banco: g.banco };
  const evo = meses.map((m) => { const mm = gMovs(`${m}-01`, endOfMonth(m)); Object.assign(g, keep); return round2(sumV(g.imp ? mm.gastos : mm.gastos.filter((x) => !x.imp))); });
  const evoMedia = evo.filter((x, i) => i < evo.length - 1 && x).length ? evo.slice(0, -1).reduce((a, b) => a + b, 0) / Math.max(1, evo.slice(0, -1).filter((x) => x).length) : 0;

  view().innerHTML = `${toolbar}
    <div class="lupa"><span class="lupa-ic">🔍</span><div class="grow"><strong>Viendo solo: ${esc(titulo)}</strong><div class="small">${g.cat ? `${fmt(share, 0)} % de tu gasto del periodo` : `${nMov} gastos pagados desde aquí`}${g.imp ? '' : ' · sin imprevistos'}</div></div><button class="btn sm" data-clear>✕ Quitar lupa</button></div>
    <div class="kpis g4">
      <div class="kpi"><div class="lbl">${g.cat ? 'Gastado' : 'Gastos pagados'}</div><div class="val">${eur(G, 0)}</div><div class="small muted">${nMov} movimiento${nMov === 1 ? '' : 's'}${nMov ? ` · ${eur(ticket, 0)} de media` : ''}</div></div>
      <div class="kpi"><div class="lbl">Frente a tu media</div><div class="val">${refs.media === null ? '—' : eur(refs.media, 0)}</div>${refs.media === null ? '<div class="small muted">aún no hay 12 meses de datos</div>' : cmp(G, refs.media, 'media 12 meses', false)}</div>
      <div class="kpi"><div class="lbl">Hace un año</div><div class="val">${refs.ly === null ? '—' : eur(refs.ly, 0)}</div>${refs.ly === null ? '<div class="small muted">sin datos de entonces</div>' : cmp(G, refs.ly, 'el año pasado', false)}</div>
      ${limV ? `<div class="kpi"><div class="lbl">Límite del mes</div><div class="val ${G > limV ? 'neg' : ''}">${eur(limV, 0)}</div><div class="small ${G > limV ? 'neg' : 'muted'}">${G > limV ? `te pasas ${eur(G - limV, 0)}` : `quedan ${eur(limV - G, 0)}`}</div></div>`
      : saldo !== null ? `<div class="kpi"><div class="lbl">Saldo</div><div class="val">${eur(saldo, 0)}</div><div class="small muted">a ${esc(shortDate(to < hoy ? to : hoy))}</div></div>`
      : `<div class="kpi"><div class="lbl">Por día</div><div class="val">${eur(G / Math.max(1, daysBetween(from, to < hoy ? to : hoy)), 1)}</div><div class="small muted">en el periodo</div></div>`}
    </div>
    <div class="ggrid">
      <div class="card span2"><div class="row between"><h3>Últimos 12 meses</h3><span class="small muted">${evoMedia ? `media ${eur(evoMedia, 0)}/mes` : ''}</span></div><div class="chartbox sm"><canvas id="l1"></canvas></div></div>
      <div class="card"><h3>${g.cat ? 'Dónde se va' : 'En qué se va'}</h3>
        ${g.cat ? (topCon.length ? `<div class="hb">${topCon.map((o) => `<div class="hb-row static"><span class="hb-name">${esc(o.label.slice(0, 40))}<small class="muted"> ×${o.n}</small></span><span class="hb-track"><span class="hb-fill" style="width:${Math.max(1.5, (o.v / maxCon) * 100)}%"></span></span><span class="hb-val">${eur(o.v, 0)}<small>${G ? `${fmt((o.v / G) * 100, 0)} %` : ''}</small></span></div>`).join('')}</div>` : '<div class="empty">Nada en este periodo.</div>')
        : (otra.length ? hbars(otra, G, null, 'data-cat') : '<div class="empty">Nada en este periodo.</div>')}
        <p class="small muted" style="margin-bottom:0">Suma ${eur(G, 0)}.${g.cat ? ' Agrupado por concepto.' : ' Toca una categoría para afinar la lupa.'}</p></div>
      <div class="card"><h3>${g.cat ? 'Desde dónde lo pagas' : 'Conceptos que más pesan'}</h3>
        ${g.cat ? (otra.length ? hbars(otra, G, null, 'data-banco') : '<div class="empty">—</div>')
        : (topCon.length ? `<div class="hb">${topCon.map((o) => `<div class="hb-row static"><span class="hb-name">${esc(o.label.slice(0, 40))}<small class="muted"> ×${o.n}</small></span><span class="hb-track"><span class="hb-fill" style="width:${Math.max(1.5, (o.v / maxCon) * 100)}%"></span></span><span class="hb-val">${eur(o.v, 0)}</span></div>`).join('')}</div>` : '<div class="empty">—</div>')}</div>
      <div class="card span2"><h3>Movimientos del periodo</h3><ul class="list">${[...gastos].sort((a, b) => b.r.fecha.localeCompare(a.r.fecha)).slice(0, 40).map((x) => `<li class="tap" data-id="${esc(x.r.id)}"><span class="pk-ic">${emojiFor(L.byCode[x.code])}</span><div class="grow"><div class="t">${esc(x.r.concepto || L.nombre(x.code))}${x.imp ? ' <span class="chip imprevisto">imprevisto</span>' : ''}</div><div class="s">${esc(shortDate(x.r.fecha))} · ${esc(L.nombre(x.code))}${x.banco ? ` · ${esc(L.nombre(x.banco))}` : ''}</div></div><div class="amount ${x.v < 0 ? 'pos' : ''}">${eur(x.v)}</div></li>`).join('') || '<li class="muted">Nada en este periodo.</li>'}</ul>
        ${gastos.length > 40 ? `<p class="small muted">Y ${gastos.length - 40} más.</p>` : ''}</div>
    </div>`;
  bind();
  let Chart; try { Chart = await chartReady(); } catch { return; }
  const v = vizMode();
  const money = { callbacks: { label: (c) => `${c.dataset.label ? `${c.dataset.label}: ` : ''}${eur(c.parsed.y ?? c.parsed)}` } };
  const enPeriodo = (m) => m >= ym(from) && m <= ym(to);
  S.charts.push(new Chart($('#l1'), { type: 'bar', data: { labels: meses.map((m) => `${MESES[Number(m.slice(5)) - 1]}${m.slice(0, 4) !== mEnd.slice(0, 4) ? ` ${m.slice(2, 4)}` : ''}`), datasets: [
    { label: 'Gastado', data: evo, backgroundColor: meses.map((m) => (enPeriodo(m) ? v.s[0] : `${v.s[0]}66`)), borderRadius: 4, maxBarThickness: 28 },
    ...(evoMedia ? [{ type: 'line', label: 'Media', data: meses.map(() => round2(evoMedia)), borderColor: v.ink, borderDash: [4, 4], borderWidth: 1, pointRadius: 0 }] : []),
    ...(limV ? [{ type: 'line', label: 'Límite', data: meses.map(() => limV), borderColor: v.s[1], borderDash: [2, 3], borderWidth: 1, pointRadius: 0 }] : []),
  ] }, options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: money }, scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } }, y: { ticks: { callback: (x) => `${fmt(x, 0)} €`, maxTicksLimit: 5 }, grid: { color: v.grid }, border: { display: false } } } } }));
}

// ================= REPORTE EJECUTIVO MENSUAL (2 páginas A4) =================
// Informe anual: mismo sitio que el reporte, con el selector Mes | Año
function infReporteAnual() {
  const L = S.libro; const Y = S.year; const meses = Array.from({ length: 12 }, (_, i) => `${Y}-${String(i + 1).padStart(2, '0')}`);
  const p = L.pygCols([...meses.map((x) => ({ from: x, to: x })), { from: `${Y}-01`, to: `${Y}-12` }, { from: `${Y - 1}-01`, to: `${Y - 1}-12` }]);
  const T = 12; const PA = 13; const con = meses.map((_, i) => i).filter((i) => p.totalIngresos[i] || p.totalGastos[i]);
  const hayAnt = !!(p.totalIngresos[PA] || p.totalGastos[PA]);
  const blq = (k, i) => p.gastos.filter((r) => r.bloque === k).reduce((t, r) => t + r.values[i], 0);
  const e0 = (v) => (Math.abs(v) < 0.5 ? '–' : eur(v, 0)); const pct = (a, b) => (b ? `${fmt((a / b) * 100, 0)} %` : '—');
  const fin = `${Y}-12-31`; const hoy = todayISO(); const hasta = fin < hoy ? fin : hoy;
  const bal = L.inicio && L.inicio <= hasta ? L.balance(ym(hasta)) : null; const mIni = L.inicio ? [ym(L.inicio), `${Y - 1}-12`].sort().pop() : null;
  const balIni = bal && mIni < ym(hasta) ? L.balance(mIni) : null;
  const fila = (i, lab, clsx = '') => `<tr class="${clsx}"><td>${lab}</td><td class="n">${e0(p.totalIngresos[i])}</td><td class="n">${e0(blq('fijos', i))}</td><td class="n">${e0(blq('variables', i))}</td><td class="n">${e0(blq('imprevistos', i))}</td><td class="n">${e0(blq('financieros', i))}</td><td class="n ${p.resultado[i] < -0.5 ? 'neg' : ''}"><strong>${e0(p.resultado[i])}</strong></td><td class="n muted">${pct(p.resultado[i], p.totalIngresos[i])}</td></tr>`;
  const cats = p.gastos.map((r) => ({ nombre: r.nombre + (r.key.startsWith('imp:') ? ' (imprevistos)' : ''), code: r.code, v: r.values[T], ant: r.values[PA] })).filter((c) => Math.abs(c.v) > 0.5 || Math.abs(c.ant) > 0.5).sort((a, b) => b.v - a.v);
  const ings = p.ingresos.map((r) => ({ nombre: r.nombre, code: r.code, v: r.values[T], ant: r.values[PA] })).filter((c) => Math.abs(c.v) > 0.5 || Math.abs(c.ant) > 0.5).sort((a, b) => b.v - a.v);
  const dif = (c, gasto) => { if (!hayAnt) return ''; const d = c.v - c.ant; return `<td class="n">${e0(c.ant)}</td><td class="n ${Math.abs(d) < 0.5 ? '' : (d > 0) === gasto ? 'neg' : 'pos'}">${Math.abs(d) < 0.5 ? '–' : `${d > 0 ? '+' : ''}${eur(d, 0)}`}</td>`; };
  // listado para contrastar con Hacienda: solo lo que está apuntado, sin cálculos fiscales
  const enAnio = L.activeRows.filter((r) => r.fecha.startsWith(String(Y)));
  const esFin = (c) => { const x = L.byCode[c]; return !!x && L.tipo(c) === 'ingreso' && !['763', '759'].includes(c) && (/^76/.test(c) || /inter[eé]s|dividend|financ|rendim/i.test(`${x.nombre} ${x.grupo}`)); };
  const finRows = enAnio.filter((r) => esFin(r.haber)).sort((a, b) => a.fecha.localeCompare(b.fecha)); const finTot = round2(finRows.reduce((t, r) => t + r.importe, 0));
  const porFin = {}; finRows.forEach((r) => { const k = `${L.nombre(r.haber)} · ${L.nombre(r.debe)}`; (porFin[k] ??= { n: 0, v: 0 }); porFin[k].n++; porFin[k].v += r.importe; });
  const hip = round2(enAnio.filter((r) => r.debe === '662').reduce((t, r) => t + r.importe, 0));
  const ventas = enAnio.filter((r) => L.isInv(r.haber) && kindOf(L.byCode[r.debe] || {}) === 'dinero' && !L.isInv(r.debe)); const compras = enAnio.filter((r) => L.isInv(r.debe) && r.clase !== 'apertura' && kindOf(L.byCode[r.haber] || {}) === 'dinero' && !L.isInv(r.haber));
  const sumI = (l) => round2(l.reduce((t, r) => t + r.importe, 0));
  $('#inf').innerHTML = `${periodBar(infReporte)}
    <div class="row between noprint" style="margin-bottom:12px;gap:8px;flex-wrap:wrap"><span class="small muted">El año de un vistazo, en 2 páginas. Imprímelo o guárdalo como PDF.</span><button class="btn primary" id="print">Imprimir / guardar PDF</button></div>
    <div id="report">
      <section class="r-page">
        <header class="r-head"><div><div class="r-kicker">Financito · informe anual</div><h1>Año ${Y}</h1></div><div class="r-date">${con.length} ${con.length === 1 ? 'mes' : 'meses'} con datos · generado el ${esc(new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }))}</div></header>
        <div class="r-kpis">
          <div class="r-kpi hero"><div class="lbl">Ahorro del año</div><div class="val ${p.resultado[T] < 0 ? 'neg' : ''}">${eur(p.resultado[T], 0)}</div><div class="sub">${pct(p.resultado[T], p.totalIngresos[T])} de los ingresos${con.length ? ` · ${eur(p.resultado[T] / con.length, 0)} al mes` : ''}</div></div>
          <div class="r-kpi"><div class="lbl">Ingresos</div><div class="val">${eur(p.totalIngresos[T], 0)}</div><div class="sub">${hayAnt ? `${Y - 1}: ${eur(p.totalIngresos[PA], 0)}` : (con.length ? `${eur(p.totalIngresos[T] / con.length, 0)} al mes` : '')}</div></div>
          <div class="r-kpi"><div class="lbl">Gastos</div><div class="val">${eur(p.totalGastos[T], 0)}</div><div class="sub">${hayAnt ? `${Y - 1}: ${eur(p.totalGastos[PA], 0)}` : (con.length ? `${eur(p.totalGastos[T] / con.length, 0)} al mes` : '')}${Math.abs(p.imprevistos[T]) > 0.5 ? ` · imprevistos ${eur(p.imprevistos[T], 0)}` : ''}</div></div>
          <div class="r-kpi"><div class="lbl">Patrimonio neto</div><div class="val">${bal ? eur(bal.patrimonioNeto, 0) : '—'}</div><div class="sub">${bal && balIni ? `${bal.patrimonioNeto - balIni.patrimonioNeto >= 0 ? '+' : ''}${eur(bal.patrimonioNeto - balIni.patrimonioNeto, 0)} desde ${esc(MESES_LARGOS_MES(mIni))}` : ''}</div></div>
        </div>
        <div class="r-box"><h2>Mes a mes</h2><table class="r-t r-pyg"><tr><th></th><th class="n">Ingresos</th><th class="n">Fijos</th><th class="n">Variables</th><th class="n">Imprev.</th><th class="n">Otros</th><th class="n">Ahorro</th><th class="n">Tasa</th></tr>
          ${con.map((i) => fila(i, MESES_LARGOS_[i])).join('') || '<tr><td colspan="8" class="muted">Sin datos este año</td></tr>'}
          ${con.length ? fila(T, 'Total', 'r-tot') : ''}</table>
          ${[p.ajustes.inv[T], p.ajustes.desc[T]].some((v) => Math.abs(v) > 0.5) ? `<p class="small muted" style="margin:8px 0 0">Aparte, sin contar en lo anterior: variación de inversiones ${eur(p.ajustes.inv[T], 0)} · descuadres del cierre ${eur(p.ajustes.desc[T], 0)}.</p>` : ''}</div>
        ${invEvolHtml(`${Y}-01-01`, fin, `en ${Y}`, { compacto: true })}
      </section>
      <section class="r-page">
        <header class="r-head sm"><div><div class="r-kicker">Financito · informe anual</div><h1>Año ${Y} · en qué y de dónde</h1></div></header>
        <div class="r-cols">
          <div class="r-box"><h2>Gastos por categoría</h2><table class="r-t r-pyg"><tr><th></th><th class="n">${Y}</th>${hayAnt ? `<th class="n">${Y - 1}</th><th class="n">Dif.</th>` : ''}</tr>${cats.map((c) => `<tr><td>${emojiFor(L.byCode[c.code])} ${esc(c.nombre)}</td><td class="n">${e0(c.v)}</td>${dif(c, true)}</tr>`).join('')}<tr class="r-tot"><td>Total</td><td class="n">${e0(p.totalGastos[T])}</td>${hayAnt ? `<td class="n">${e0(p.totalGastos[PA])}</td><td></td>` : ''}</tr></table></div>
          <div>
            <div class="r-box"><h2>Ingresos por fuente</h2><table class="r-t r-pyg"><tr><th></th><th class="n">${Y}</th>${hayAnt ? `<th class="n">${Y - 1}</th><th class="n">Dif.</th>` : ''}</tr>${ings.map((c) => `<tr><td>${esc(c.nombre)}</td><td class="n">${e0(c.v)}</td>${dif(c, false)}</tr>`).join('')}<tr class="r-tot"><td>Total</td><td class="n">${e0(p.totalIngresos[T])}</td>${hayAnt ? `<td class="n">${e0(p.totalIngresos[PA])}</td><td></td>` : ''}</tr></table></div>
            <div class="r-box"><h2>Para contrastar con la renta</h2><table class="r-t r-pyg">
              ${Object.entries(porFin).map(([k, x]) => `<tr><td>${esc(k)} <span class="muted">(${x.n})</span></td><td class="n">${eur(x.v)}</td></tr>`).join('') || '<tr><td class="muted">Sin intereses ni dividendos apuntados</td><td></td></tr>'}
              ${finRows.length ? `<tr class="r-tot"><td>Intereses y dividendos cobrados</td><td class="n">${eur(finTot)}</td></tr>` : ''}
              ${hip ? `<tr><td>Intereses de hipoteca pagados (tu parte)</td><td class="n">${eur(hip)}</td></tr>` : ''}
              ${compras.length ? `<tr><td>Dinero metido en inversiones <span class="muted">(${compras.length})</span></td><td class="n">${eur(sumI(compras))}</td></tr>` : ''}
              ${ventas.length ? `<tr><td>Dinero sacado de inversiones <span class="muted">(${ventas.length})</span></td><td class="n">${eur(sumI(ventas))}</td></tr>` : ''}</table>
              <p class="small muted" style="margin:8px 0 0">Es un listado de lo que tienes apuntado, no un cálculo fiscal. Los intereses y dividendos importados de un extracto van netos (ya sin la retención). No calcula ganancias ni pérdidas por ventas: para eso usa el informe fiscal de tu bróker y los datos de Hacienda.</p></div>
          </div>
        </div>
        <footer class="r-foot">${enAnio.length} movimientos en ${Y}</footer>
      </section>
    </div>`;
  $('#print').onclick = () => window.print();
}
async function infReporte() {
  if (S.periodo === 'año') return infReporteAnual();
  const L = S.libro; const m = S.mes; const prevM = addMonths(m, -1);
  const hist = Array.from({ length: 12 }, (_, i) => addMonths(m, i - 12)); // 12 meses anteriores
  const p = L.pygCols([{ from: m, to: m }, { from: prevM, to: prevM }, ...hist.map((x) => ({ from: x, to: x })), { from: `${m.slice(0, 4)}-01`, to: m }]);
  const H = hist.map((_, i) => i + 2); const YTD = 14;
  const conDatos = H.filter((i) => p.totalGastos[i] || p.totalIngresos[i]);
  const avg = (arr) => (conDatos.length ? conDatos.reduce((s, i) => s + arr[i], 0) / conDatos.length : 0);
  const I = p.totalIngresos[0]; const G = p.totalGastos[0]; const A = p.resultado[0]; const imp = p.imprevistos[0];
  const tasa = I ? A / I : 0; const tasaMed = (() => { const ti = conDatos.reduce((s, i) => s + p.totalIngresos[i], 0); const ta = conDatos.reduce((s, i) => s + p.resultado[i], 0); return ti ? ta / ti : 0; })();
  const balOk = !!L.inicio && ym(L.inicio) <= m;
  const bal = balOk ? L.balance(m) : null; const balP = balOk && ym(L.inicio) <= prevM ? L.balance(prevM) : null;
  const plan = L.planMes(m); const pres = L.presupuesto(m).filter((x) => L.kind(x.code) === 'gasto');
  const BLQ = [['fijos', 'Fijos'], ['variables', 'Variables'], ['imprevistos', 'Imprevistos'], ['financieros', 'Hipoteca y otros']];
  const blq = BLQ.map(([k, l]) => { const rs = p.gastos.filter((r) => r.bloque === k); const v = (i) => rs.reduce((s, r) => s + r.values[i], 0); return { k, l, v: round2(v(0)), med: round2(avg(H.reduce((o, i) => { o[i] = v(i); return o; }, []))) }; }).filter((b) => b.v || b.med);
  // categorías (sin distinguir imprevisto) este mes vs media
  const catMap = {}; p.gastos.forEach((r) => { const c = (catMap[r.code] ??= { code: r.code, nombre: r.nombre, vals: Array(p.cols.length).fill(0) }); r.values.forEach((v, i) => { c.vals[i] += v; }); });
  const cats = Object.values(catMap).map((c) => ({ ...c, v: round2(c.vals[0]), med: round2(avg(c.vals)) })).filter((c) => c.v || c.med).sort((a, b) => b.v - a.v);
  const movs = L.activeRows.filter((r) => ym(r.fecha) === m);
  const grandes = movs.filter((r) => L.tipo(r.debe) === 'gasto').sort((a, b) => b.importe - a.importe).slice(0, 5);
  const descuadre = round2(movs.reduce((s, r) => s + (r.debe === '659' ? r.importe : 0) - (r.haber === '759' ? r.importe : 0), 0));
  const fondo = L.fondo && balOk ? L.balanceToDate(L.fondo) : null; const impMed = avg(p.imprevistos);
  const pct = (a, b) => (b ? ((a - b) / Math.abs(b)) * 100 : null);
  const vs = (a, b, goodUp, label) => { const d = pct(a, b); if (d === null || !isFinite(d)) return `<span class="muted">${label}: —</span>`; if (Math.abs(d) < 1) return `<span class="muted">= ${label}</span>`; const good = goodUp ? d > 0 : d < 0; return `<span class="${good ? 'pos' : 'neg'}">${d > 0 ? '▲' : '▼'} ${fmt(Math.abs(d), 0)} %</span> <span class="muted">${label}</span>`; };

  // ---- lo destacado (frases automáticas) ----
  const notas = [];
  if (I) notas.push(`Has ahorrado <strong>${eur(A, 0)}</strong>, el <strong>${fmt(tasa * 100, 0)} %</strong> de lo que ha entrado${conDatos.length ? ` (tu media: ${fmt(tasaMed * 100, 0)} %)` : ''}.`);
  else notas.push('No hay ingresos apuntados este mes: el ahorro no es representativo.');
  const sube = cats.filter((c) => c.med > 20 && c.v > c.med * 1.2).sort((a, b) => (b.v - b.med) - (a.v - a.med))[0];
  if (sube) notas.push(`<strong>${esc(sube.nombre)}</strong> está un ${fmt(pct(sube.v, sube.med), 0)} % por encima de tu media (${eur(sube.v, 0)} frente a ${eur(sube.med, 0)}).`);
  const baja = cats.filter((c) => c.med > 20 && c.v < c.med * 0.8).sort((a, b) => (a.v - a.med) - (b.v - b.med))[0];
  if (baja) notas.push(`<strong>${esc(baja.nombre)}</strong> baja un ${fmt(Math.abs(pct(baja.v, baja.med)), 0)} % respecto a tu media.`);
  if (imp) notas.push(`Imprevistos: <strong>${eur(imp, 0)}</strong>${fondo !== null ? `; en tu fondo quedan ${eur(fondo, 0)}${impMed ? ` (≈ ${fmt(fondo / impMed, 0)} meses de imprevistos medios)` : ''}` : ''}.`);
  const pasados = pres.filter((x) => x.real > x.asignado);
  if (pres.length) notas.push(pasados.length ? `Límites superados: ${pasados.map((x) => `<strong>${esc(x.nombre)}</strong> (${eur(x.real - x.asignado, 0)} de más)`).join(', ')}.` : `Has respetado los ${pres.length} límites por categoría.`);
  if (bal && balP) { const d = bal.patrimonioNeto - balP.patrimonioNeto; notas.push(`Tu patrimonio neto ${d >= 0 ? 'sube' : 'baja'} <strong>${eur(Math.abs(d), 0)}</strong> y queda en ${eur(bal.patrimonioNeto, 0)}.`); }
  if (Math.abs(descuadre) >= 1) notas.push(`Correcciones del cierre de saldos: ${eur(descuadre, 0)} ${descuadre > 0 ? 'que se escaparon sin apuntar' : 'a tu favor'}.`);

  const bar = (v, max, cls2 = '') => `<span class="r-track"><span class="r-fill ${cls2}" style="width:${max ? Math.max(1, Math.min(100, (v / max) * 100)) : 0}%"></span></span>`;
  const maxB = Math.max(...blq.map((b) => Math.max(b.v, b.med)), 1);
  const maxC = Math.max(...cats.slice(0, 8).map((c) => Math.max(c.v, c.med)), 1);
  const grp = (list) => { const o = {}; list.forEach((x) => { const g = displayGroup(L.byCode[x.code]) || x.grupo; (o[g] ??= []).push(x); }); return o; };
  const balRows = (list) => Object.entries(grp(list.filter((x) => Math.abs(x.saldo) > 0.5))).map(([g, l]) => `<tr class="r-g"><td>${esc(g)}</td><td class="n">${eur(l.reduce((s, x) => s + x.saldo, 0), 0)}</td></tr>${l.map((x) => `<tr><td class="r-ind">${esc(x.nombre)}</td><td class="n">${eur(x.saldo, 0)}</td></tr>`).join('')}`).join('');
  const invM = L.invertido(`${m}-01`, `${m}-31`); const apl = L.aplicacion(`${m}-01`, `${m}-31`);
  const donde = APL.filter(([k]) => Math.abs(apl[k]) > 0.5).map(([k, ic, nombre]) => ({ nombre: `${ic} ${nombre}`, aporta: apl[k] }));
  if (invM > 0.5) notas.splice(1, 0, `Has metido <strong>${eur(invM, 0)}</strong> en tus inversiones${A > 0 ? `, el ${fmt((invM / A) * 100, 0)} % de lo ahorrado` : ''}.`);
  const titulo = mesLargo(m).replace(/^./, (c) => c.toUpperCase());

  $('#inf').innerHTML = `${periodBar(infReporte)}
    <div class="row between noprint" style="margin-bottom:12px;gap:8px;flex-wrap:wrap"><span class="small muted">Tres páginas A4 con el mes: resumen, detalle y evolución. Imprímelo o guárdalo como PDF.</span><button class="btn primary" id="print">Imprimir / guardar PDF</button></div>
    <div id="report">
      <section class="r-page">
        <header class="r-head"><div><div class="r-kicker">Financito · reporte mensual</div><h1>${esc(titulo)}</h1></div><div class="r-date">Generado el ${esc(new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }))}</div></header>
        <div class="r-kpis">
          <div class="r-kpi hero"><div class="lbl">Ahorro del mes</div><div class="val ${A < 0 ? 'neg' : ''}">${eur(A, 0)}</div><div class="sub">${I ? `${fmt(tasa * 100, 0)} % de los ingresos` : '—'}</div><div class="sub">${vs(A, p.resultado[1], true, 'vs mes anterior')}</div><div class="sub">invertido ${eur(invM, 0)}${I ? ` (${fmt((invM / I) * 100, 0)} % de los ingresos)` : ''}</div></div>
          <div class="r-kpi"><div class="lbl">Ingresos</div><div class="val">${eur(I, 0)}</div><div class="sub">${vs(I, p.totalIngresos[1], true, 'vs mes ant.')}</div><div class="sub">${vs(I, avg(p.totalIngresos), true, 'vs media 12m')}</div></div>
          <div class="r-kpi"><div class="lbl">Gastos</div><div class="val">${eur(G, 0)}</div><div class="sub">${vs(G, p.totalGastos[1], false, 'vs mes ant.')}</div><div class="sub">${vs(G, avg(p.totalGastos), false, 'vs media 12m')}</div></div>
          <div class="r-kpi"><div class="lbl">Patrimonio neto</div><div class="val">${bal ? eur(bal.patrimonioNeto, 0) : '—'}</div><div class="sub">${bal && balP ? `${bal.patrimonioNeto - balP.patrimonioNeto >= 0 ? '+' : ''}${eur(bal.patrimonioNeto - balP.patrimonioNeto, 0)} en el mes` : bal ? 'fin de mes' : 'faltan saldos iniciales'}</div></div>
        </div>
        <div class="r-box"><h2>Lo destacado</h2><ul class="r-notes">${notas.map((n) => `<li>${n}</li>`).join('')}</ul></div>
        <div class="r-cols">
          <div class="r-box"><h2>Tipo de gasto</h2><table class="r-t"><tr><th></th><th></th><th class="n">Mes</th><th class="n">Media</th></tr>${blq.map((b) => `<tr><td>${esc(b.l)}</td><td class="r-bars">${bar(b.v, maxB)}${bar(b.med, maxB, 'med')}</td><td class="n"><strong>${eur(b.v, 0)}</strong></td><td class="n muted">${eur(b.med, 0)}</td></tr>`).join('')}</table><p class="r-leg"><span class="r-sw"></span> este mes <span class="r-sw med"></span> media 12 meses</p></div>
          <div class="r-box"><h2>Plan del mes</h2>${plan.hasPlan ? `<table class="r-t">
            <tr><td>Ingresos</td><td class="n muted">plan ${eur(plan.ingresosPlan, 0)}</td><td class="n"><strong>${eur(plan.ingresosReal, 0)}</strong></td></tr>
            <tr><td>Gastos fijos</td><td class="n muted">plan ${eur(plan.fijosPlan, 0)}</td><td class="n"><strong>${eur(plan.fijosReal, 0)}</strong></td></tr>
            <tr><td>Reparto a cuentas</td><td class="n muted">plan ${eur(plan.repartoPlan, 0)}</td><td class="n"><strong>${eur(plan.repartoReal, 0)}</strong></td></tr>
            <tr class="r-tot"><td>Se queda en ${esc(L.principal ? L.nombre(L.principal) : 'principal')}</td><td class="n muted">plan ${eur(plan.sobrantePlan, 0)}</td><td class="n"><strong>${eur(plan.sobranteReal, 0)}</strong></td></tr></table>`
            : '<p class="muted small">Este mes no tiene plan de reparto.</p>'}
            ${pres.length ? `<h3>Límites por categoría</h3><table class="r-t">${pres.map((x) => `<tr><td>${esc(x.nombre)}</td><td class="r-bars">${bar(x.real, Math.max(x.asignado, x.real), x.real > x.asignado ? 'over' : '')}</td><td class="n ${x.real > x.asignado ? 'neg' : ''}">${eur(x.real, 0)} / ${eur(x.asignado, 0)}</td></tr>`).join('')}</table>` : ''}</div>
        </div>
        <div class="r-box"><h2>En qué se ha ido</h2><table class="r-t"><tr><th>Categoría</th><th></th><th class="n">Mes</th><th class="n">Media 12m</th><th class="n">Dif.</th></tr>
          ${cats.slice(0, 8).map((c) => { const d = c.v - c.med; return `<tr><td>${emojiFor(L.byCode[c.code])} ${esc(c.nombre)}</td><td class="r-bars">${bar(c.v, maxC)}${bar(c.med, maxC, 'med')}</td><td class="n"><strong>${eur(c.v, 0)}</strong></td><td class="n muted">${eur(c.med, 0)}</td><td class="n ${Math.abs(d) < 5 ? 'muted' : d > 0 ? 'neg' : 'pos'}">${Math.abs(d) < 0.5 ? '–' : `${d > 0 ? '+' : ''}${eur(d, 0)}`}</td></tr>`; }).join('') || '<tr><td class="muted">Sin gastos</td></tr>'}</table></div>
      </section>

      <section class="r-page">
        <header class="r-head sm"><div><div class="r-kicker">Financito · reporte mensual</div><h1>${esc(titulo)} · el mes en detalle</h1></div></header>
        <div class="r-box"><h2>Pérdidas y ganancias</h2><table class="r-t r-pyg"><tr><th></th><th class="n">${esc(MESES_LARGOS_[Number(m.slice(5)) - 1])}</th><th class="n">Mes ant.</th><th class="n">Media 12m</th><th class="n">Año</th></tr>
          ${(() => {
            const c4 = (v, neg = false) => [v[0], v[1], avg(v), v[YTD]].map((x) => `<td class="n ${neg && x < -0.5 ? 'neg' : ''}">${Math.abs(x) < 0.5 ? '–' : eur(x, 0)}</td>`).join('');
            const lin = (r) => `<tr><td class="r-ind">${esc(r.nombre)}</td>${c4(r.values)}</tr>`;
            const tot = (list) => p.cols.map((_, i) => list.reduce((t, r) => t + r.values[i], 0));
            const BL = [['fijos', 'Gastos fijos'], ['variables', 'Gastos variables'], ['imprevistos', 'Imprevistos'], ['financieros', 'Hipoteca, amortizaciones y otros']];
            const vivo = (r) => Math.abs(r.values[0]) > 0.5 || Math.abs(r.values[1]) > 0.5 || Math.abs(avg(r.values)) > 0.5;
            const hayAj = [p.ajustes.inv, p.ajustes.desc].some((v) => [v[0], v[1], v[YTD]].some((x) => Math.abs(x) > 0.5));
            return `<tr class="r-sec"><td>Ingresos</td>${c4(p.totalIngresos)}</tr>${p.ingresos.filter(vivo).map(lin).join('')}
              ${BL.map(([k, l]) => { const list = p.gastos.filter((r) => r.bloque === k && vivo(r)); return list.length ? `<tr class="r-sec"><td>${l}</td>${c4(tot(p.gastos.filter((r) => r.bloque === k)))}</tr>${list.map(lin).join('')}` : ''; }).join('')}
              <tr class="r-sec"><td>Total gastos</td>${c4(p.totalGastos)}</tr>
              <tr class="r-tot"><td>Ahorro (ingresos − gastos)</td>${c4(p.resultado, true)}</tr>
              <tr><td class="r-ind">Ahorro sin contar imprevistos</td>${c4(p.resultado.map((v, i) => v + p.imprevistos[i]), true)}</tr>
              ${hayAj ? `<tr class="r-sec r-aparte"><td colspan="5">Aparte: no es cosa tuya</td></tr>
              <tr><td class="r-ind">± Variación de inversiones</td>${c4(p.ajustes.inv, true)}</tr><tr><td class="r-ind">± Descuadres del cierre</td>${c4(p.ajustes.desc, true)}</tr>
              <tr><td class="r-ind">= Cambio total de tu patrimonio</td>${c4(p.resultadoTotal, true)}</tr>` : ''}`;
          })()}</table></div>
        ${invEvolHtml(`${m}-01`, `${m}-31`, `en ${MESES_LARGOS_[Number(m.slice(5)) - 1]}`, { compacto: true })}
      </section>

      <section class="r-page">
        <header class="r-head sm"><div><div class="r-kicker">Financito · reporte mensual</div><h1>${esc(titulo)} · evolución y patrimonio</h1></div></header>
        <div class="r-box"><h2>Últimos 12 meses</h2><div class="r-chart"><canvas id="rc1"></canvas></div></div>
        <div class="r-cols">
          <div class="r-box"><h2>Balance a fin de mes</h2>${bal ? `<table class="r-t bal">
            <tr class="r-sec"><td>Lo que tienes</td><td class="n">${eur(bal.totalActivo, 0)}</td></tr>${balRows(bal.activo)}
            <tr class="r-sec"><td>Lo que debes</td><td class="n">${eur(bal.totalPasivo, 0)}</td></tr>${balRows(bal.pasivo)}
            <tr class="r-tot"><td>Patrimonio neto</td><td class="n">${eur(bal.patrimonioNeto, 0)}</td></tr></table>` : '<p class="muted small">Mete tus saldos iniciales para ver el balance.</p>'}</div>
          <div>
            <div class="r-box"><h2>Año ${esc(m.slice(0, 4))} hasta ${esc(MESES_LARGOS_[Number(m.slice(5)) - 1])}</h2><table class="r-t">
              <tr><td>Ingresos</td><td class="n">${eur(p.totalIngresos[YTD], 0)}</td></tr><tr><td>Gastos</td><td class="n">${eur(p.totalGastos[YTD], 0)}</td></tr>
              <tr><td class="r-ind">de ellos imprevistos</td><td class="n muted">${eur(p.imprevistos[YTD], 0)}</td></tr>
              <tr class="r-tot"><td>Ahorro</td><td class="n">${eur(p.resultado[YTD], 0)}</td></tr>
              <tr><td>Tasa de ahorro</td><td class="n">${p.totalIngresos[YTD] ? `${fmt((p.resultado[YTD] / p.totalIngresos[YTD]) * 100, 0)} %` : '—'}</td></tr>
              <tr><td>Ahorro medio al mes</td><td class="n">${eur(p.resultado[YTD] / Number(m.slice(5)), 0)}</td></tr></table></div>
            ${donde.length ? `<div class="r-box"><h2>Qué has hecho con el ahorro</h2><table class="r-t">${donde.slice(0, 7).map((x) => `<tr><td>${esc(x.nombre)}</td><td class="n ${cls(x.aporta)}">${x.aporta > 0 ? '+' : ''}${eur(x.aporta, 0)}</td></tr>`).join('')}</table></div>` : ''}
            <div class="r-box"><h2>Gastos más grandes</h2><table class="r-t">${grandes.map((r) => `<tr><td>${esc(shortDate(r.fecha))} · ${esc(r.concepto || L.nombre(r.debe))}${r.clase === 'imprevisto' ? ' <span class="chip imprevisto">imprevisto</span>' : ''}</td><td class="n">${eur(r.importe, 0)}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>'}</table></div>
          </div>
        </div>
        <footer class="r-foot">${movs.length} movimientos en el mes · ${conDatos.length} meses de historia para las medias${Math.abs(descuadre) >= 0.5 ? ` · correcciones de cierre: ${eur(descuadre)}` : ''}</footer>
      </section>
    </div>`;
  $('#print').onclick = () => window.print();
  let Chart; try { Chart = await chartReady(); } catch { return; }
  const v = vizMode(); const months = [...hist.slice(1), m]; const idx = [...H.slice(1), 0];
  S.charts.push(new Chart($('#rc1'), {
    type: 'bar',
    data: { labels: months.map((x) => `${MESES[Number(x.slice(5)) - 1]}${x.slice(5) === '01' || x === months[0] ? ` ${x.slice(2, 4)}` : ''}`), datasets: [
      { label: 'Ingresos', data: idx.map((i) => p.totalIngresos[i]), backgroundColor: v.s[0], borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'start', maxBarThickness: 18 },
      { label: 'Gastos', data: idx.map((i) => p.totalGastos[i]), backgroundColor: v.s[1], borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'start', maxBarThickness: 18 },
    ] },
    options: { animation: false, maintainAspectRatio: false, devicePixelRatio: 2, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10 } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${eur(c.parsed.y)}` } } }, scales: { x: { grid: { display: false } }, y: { ticks: { callback: (x) => `${fmt(x, 0)} €`, maxTicksLimit: 5 }, grid: { color: v.grid }, border: { display: false } } } },
  }));
}
const MESES_LARGOS_ = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// ================= CAMBIO DE BANCO (asistente) =================
function cambioBanco() {
  const L = S.libro; const hoy = todayISO();
  const money = (c) => kindOf(c) === 'dinero';
  openModal(`<h2>Cambiar de banco</h2>
    <p class="small muted" style="margin-top:-4px">Pasa tu dinero y todo lo que apuntaba a una cuenta (automatizaciones, hipoteca, reparto, límites, cuenta principal) a otra. El historial de la cuenta antigua no se toca.</p>
    <form novalidate>
      ${pickerField('desde', 'Desde (la cuenta que dejas)', money, L.principal || '')}
      ${pickerField('hacia', 'Hacia (la nueva)', money, '', { createKind: 'dinero', placeholder: 'Elegir o crear (p. ej. «Ibercaja»)…', hint: 'Si no existe, escribe su nombre en el buscador y pulsa «Crear».' })}
      <div class="two"><div class="field"><label class="lbl" for="cb_f">Fecha del cambio</label><input type="date" id="cb_f" name="fecha" value="${hoy}"></div>
      <div class="field"><label class="lbl" for="cb_i">Dinero que pasas €</label><input type="text" inputmode="decimal" id="cb_i" name="importe" autocomplete="off"><div class="hint" id="cb_sal"></div></div></div>
      <div class="field"><label class="lbl">Qué hacer</label>
        <label class="check"><input type="checkbox" name="o_tras" checked> <span>Apuntar el traspaso del dinero</span></label>
        <label class="check"><input type="checkbox" name="o_rec" checked> <span>Automatizaciones y préstamos: cobrar/pagar desde la nueva</span></label>
        <label class="check"><input type="checkbox" name="o_rep" checked> <span>Reparto y límites: de este mes en adelante, a la nueva</span></label>
        <label class="check"><input type="checkbox" name="o_cfg" checked> <span>Si era tu cuenta principal o tu fondo, pasa a ser la nueva</span></label>
        <label class="check"><input type="checkbox" name="o_off" checked> <span>Ocultar la cuenta antigua (su historial se conserva)</span></label>
      </div>
      <div class="banner" id="cb_prev" hidden></div>
      <div class="actions"><button type="button" class="btn" data-cancel>Cancelar</button><button class="btn primary" type="submit">Hacer el cambio</button></div>
    </form>`, (m) => {
    const f = $('form', m); bindPickers(m); $('[data-cancel]', m).onclick = closeModal;
    const val = (n) => f.elements[n].value;
    const plan = () => {
      const from = val('desde'); const to = val('hacia'); const mes = ym(val('fecha') || hoy);
      const rec = (L.db.Recurrentes || []).filter((r) => r.nombre && (String(r.debe) === from || String(r.haber) === from));
      const pre = (L.db.Prestamos || []).filter((p) => p.nombre && String(p.cuenta_banco) === from);
      const rep = (L.db.RepartoMes || []).filter((x) => !truthy(x.borrado) && String(x.hacia) === from && x.mes >= mes);
      const repT = (L.db.Reparto || []).filter((x) => !truthy(x.borrado) && String(x.hacia) === from);
      const presu = (L.db.Presupuesto || []).filter((x) => !truthy(x.borrado) && String(x.cuenta) === from && (x.mes === '*' || x.mes >= mes));
      const cfg = ['cuenta_principal', 'cuenta_fondo'].filter((k) => (k === 'cuenta_principal' ? L.principal : L.fondo) === from);
      return { from, to, mes, rec, pre, rep, repT, presu, cfg };
    };
    const refresh = () => {
      const p = plan(); const prev = $('#cb_prev', m);
      if (L.inicio && p.from) { const s = L.balanceToDate(p.from); $('#cb_sal', m).textContent = `Saldo actual: ${eur(s)}`; if (!f.elements.importe.dataset.touched) f.elements.importe.value = s > 0 ? String(round2(s)).replace('.', ',') : ''; }
      if (!p.from || !p.to) { prev.hidden = true; return; }
      if (p.from === p.to) { prev.hidden = false; prev.innerHTML = 'Elige dos cuentas distintas.'; return; }
      const items = [
        f.elements.o_tras.checked && num(val('importe')) > 0 && `traspaso de ${eur(num(val('importe')))}`,
        f.elements.o_rec.checked && p.rec.length && `${p.rec.length} ${p.rec.length > 1 ? 'automatizaciones' : 'automatización'}`,
        f.elements.o_rec.checked && p.pre.length && `${p.pre.length} préstamo${p.pre.length > 1 ? 's' : ''}`,
        f.elements.o_rep.checked && (p.rep.length + p.repT.length) && `${p.rep.length + p.repT.length} línea${p.rep.length + p.repT.length > 1 ? 's' : ''} de reparto`,
        f.elements.o_rep.checked && p.presu.length && `${p.presu.length} límite${p.presu.length > 1 ? 's' : ''}`,
        f.elements.o_cfg.checked && p.cfg.length && (p.cfg.includes('cuenta_principal') ? 'cuenta principal' : 'fondo de imprevistos'),
        f.elements.o_off.checked && `ocultar ${L.nombre(p.from)}`,
      ].filter(Boolean);
      prev.hidden = false; prev.innerHTML = `<strong>${esc(L.nombre(p.from))} → ${esc(L.nombre(p.to))}</strong>: ${items.length ? esc(items.join(' · ')) : 'nada que cambiar'}.`;
    };
    f.addEventListener('change', refresh); f.elements.importe.addEventListener('input', (e) => { e.target.dataset.touched = '1'; refresh(); });
    refresh();
    f.onsubmit = async (e) => {
      e.preventDefault(); const p = plan();
      if (!p.from || !p.to || p.from === p.to) { toast('Elige la cuenta que dejas y la nueva'); return; }
      const btn = $('button[type=submit]', f); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
      try {
        const swap = (v) => (String(v) === p.from ? p.to : v);
        const imp = num(val('importe'));
        if (f.elements.o_tras.checked && imp > 0) await S.store.add('Diario', [newEntry({ fecha: val('fecha') || hoy, concepto: `Cambio de banco: ${L.nombre(p.from)} → ${L.nombre(p.to)}`, debe: p.to, haber: p.from, importe: imp, clase: 'traspaso', origen: 'cambio-banco' })]);
        if (f.elements.o_rec.checked) {
          if (p.rec.length) await S.store.update('Recurrentes', p.rec.map((r) => ({ ...r, debe: swap(r.debe), haber: swap(r.haber) })));
          if (p.pre.length) await S.store.update('Prestamos', p.pre.map((x) => ({ ...x, cuenta_banco: p.to })));
        }
        if (f.elements.o_rep.checked) {
          if (p.rep.length) await S.store.update('RepartoMes', p.rep.map((x) => ({ ...x, hacia: p.to })));
          if (p.repT.length) await S.store.update('Reparto', p.repT.map((x) => ({ ...x, hacia: p.to })));
          if (p.presu.length) await S.store.update('Presupuesto', p.presu.map((x) => ({ ...x, cuenta: p.to })));
        }
        if (f.elements.o_cfg.checked) for (const k of p.cfg) await setConfig(k, p.to);
        if (f.elements.o_off.checked) { const c = L.byCode[p.from]; if (c) await S.store.update('Cuentas', [{ ...c, activa: 0 }]); }
        await reload(); closeModal(); render(); toast(`Hecho: ahora usas ${L.nombre(p.to)}`);
      } catch (err) { btn.disabled = false; btn.textContent = 'Hacer el cambio'; fail(err); }
    };
  });
}

// ================= INVERSIONES (seguimiento sencillo, fuera de la contabilidad) =================
const INV_TIPOS = [['etf', 'ETF / fondo indexado'], ['fondo', 'Fondo de inversión'], ['accion', 'Acciones'], ['cripto', 'Cripto'], ['deposito', 'Depósito / letras'], ['plan', 'Plan de pensiones'], ['otro', 'Otro']];
const INV_EMOJI = { etf: '📊', fondo: '🏦', accion: '📈', cripto: '🪙', deposito: '🔒', plan: '🧓', otro: '💼' };
const dayMs = 864e5;
// una inversión: t0/v0 → t1/v1 (t1 = venta o última valoración)
function invCalc(x) {
  const v0 = num(x.importe_inicial); const cerrada = !!x.fecha_fin;
  const t0 = x.fecha_inicio; const t1 = cerrada ? x.fecha_fin : (x.fecha_valor || todayISO());
  const v1 = cerrada ? num(x.importe_final) : (x.valor_actual === '' || x.valor_actual === undefined ? v0 : num(x.valor_actual));
  const dias = Math.max(0, Math.round((new Date(`${t1}T12:00:00`) - new Date(`${t0}T12:00:00`)) / dayMs));
  const benef = round2(v1 - v0); const rent = v0 ? v1 / v0 - 1 : 0;
  const anual = v0 > 0 && v1 > 0 && dias >= 1 ? (v1 / v0) ** (365 / dias) - 1 : null;
  return { ...x, v0, v1, t0, t1, dias, benef, rent, anual, cerrada };
}
// TIR anualizada de varios flujos (XIRR): -v0 en t0 y +v1 en t1 de cada inversión
function xirr(flows) {
  if (!flows.length || !flows.some((f) => f.v > 0) || !flows.some((f) => f.v < 0)) return null;
  const t0 = Math.min(...flows.map((f) => f.t));
  const npv = (r) => flows.reduce((s, f) => s + f.v / (1 + r) ** ((f.t - t0) / (365 * dayMs)), 0);
  let lo = -0.9999; let hi = 10; let flo = npv(lo); let fhi = npv(hi);
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; const fm = npv(mid); if (Math.abs(fm) < 1e-7) return mid; if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; } }
  return (lo + hi) / 2;
}
function invTotals(list) {
  const v0 = round2(list.reduce((s, x) => s + x.v0, 0)); const v1 = round2(list.reduce((s, x) => s + x.v1, 0));
  const flows = list.flatMap((x) => [{ t: new Date(`${x.t0}T12:00:00`).getTime(), v: -x.v0 }, { t: new Date(`${x.t1}T12:00:00`).getTime(), v: x.v1 }]);
  return { n: list.length, v0, v1, benef: round2(v1 - v0), rent: v0 ? v1 / v0 - 1 : 0, tir: list.length ? xirr(flows) : null };
}
const pctS = (r, dec = 1) => (r === null || r === undefined || !isFinite(r) ? '—' : `${r > 0 ? '+' : ''}${fmt(r * 100, dec)} %`);
const durTxt = (d) => (d < 60 ? `${d} días` : d < 730 ? `${fmt(d / 30.44, 0)} meses` : `${fmt(d / 365.25, 1)} años`);

function viewInversiones() {
  const L = S.libro; S.invTab ??= 'abiertas';
  const all = (L.db.Inversiones || []).filter((x) => !truthy(x.borrado) && x.nombre).map(invCalc);
  const abiertas = all.filter((x) => !x.cerrada); const cerradas = all.filter((x) => x.cerrada);
  const tA = invTotals(abiertas); const tC = invTotals(cerradas); const tT = invTotals(all);
  const list = { abiertas, cerradas, todas: all }[S.invTab].sort((a, b) => (a.cerrada === b.cerrada ? b.t0.localeCompare(a.t0) : a.cerrada ? 1 : -1));
  const maxAbs = Math.max(...list.map((x) => Math.abs(x.benef)), 1);
  const tot = (t, label, sub) => `<div class="inv-tot"><div class="lbl">${label}</div><div class="val ${cls(t.benef)}">${t.benef > 0 ? '+' : ''}${eur(t.benef, 0)}</div><div class="sub">${pctS(t.rent)} · TIR ${pctS(t.tir)}/año</div><div class="sub muted">${sub}</div></div>`;
  view().innerHTML = `
    <div class="kpis inv-k">
      <div class="kpi"><div class="lbl">Valor actual (abiertas)</div><div class="val">${eur(tA.v1, 0)}</div><div class="sub">invertido ${eur(tA.v0, 0)} en ${tA.n} posicion${tA.n === 1 ? '' : 'es'}</div></div>
      <div class="kpi"><div class="lbl">Beneficio latente</div><div class="val ${cls(tA.benef)}">${tA.benef > 0 ? '+' : ''}${eur(tA.benef, 0)}</div><div class="sub">${pctS(tA.rent)} sobre lo invertido</div></div>
      <div class="kpi"><div class="lbl">Rentabilidad anual (TIR)</div><div class="val ${cls(tA.tir || 0)}">${pctS(tA.tir)}</div><div class="sub">de las abiertas, por tiempo invertido</div></div>
    </div>
    <div class="card inv-sum"><div class="inv-tots">${tot(tA, 'Abiertas · latente', `${eur(tA.v0, 0)} → ${eur(tA.v1, 0)}`)}${tot(tC, 'Cerradas · realizado', `${tC.n} vendida${tC.n === 1 ? '' : 's'}`)}${tot(tT, 'Total de todo', `${eur(tT.v0, 0)} invertidos en total`)}</div></div>
    <div class="row between" style="margin:14px 0 10px;gap:8px;flex-wrap:wrap">
      <div class="seg mini">${[['abiertas', `Abiertas (${abiertas.length})`], ['cerradas', `Cerradas (${cerradas.length})`], ['todas', 'Todas']].map(([k, l]) => `<button data-it="${k}" class="${S.invTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="row" style="gap:6px"><label class="btn sm" for="invfile">⇪ Desde un extracto</label><input type="file" id="invfile" hidden accept=".csv,.txt,.xls,.xlsx"><button class="btn primary sm" id="invnew">+ Nueva inversión</button></div></div>
    <div class="inv-grid">${list.map((x) => `<div class="card inv-card ${x.cerrada ? 'closed' : ''}" data-inv="${esc(x.id)}">
        <div class="row between" style="gap:8px"><div class="row" style="gap:10px;min-width:0"><span class="pk-ic">${INV_EMOJI[x.tipo] || '💼'}</span><div style="min-width:0"><div class="t inv-name">${esc(x.nombre)}</div><div class="small muted">${esc((INV_TIPOS.find(([k]) => k === x.tipo) || [, 'Inversión'])[1])}${x.cuenta ? ` · ${esc(L.nombre(x.cuenta))}` : ''}</div></div></div>
          <span class="chip ${x.cerrada ? '' : 'ok'}">${x.cerrada ? 'vendida' : 'abierta'}</span></div>
        <div class="inv-flow"><div><small>${esc(shortDate(x.t0))} ${x.t0.slice(0, 4)}</small><strong>${eur(x.v0)}</strong></div><span class="inv-arrow">→ ${durTxt(x.dias)} →</span><div class="r"><small>${x.cerrada ? 'venta' : 'valor'} ${esc(shortDate(x.t1))} ${x.t1.slice(0, 4)}</small><strong>${eur(x.v1)}</strong></div></div>
        <div class="inv-bar"><span class="${x.benef < 0 ? 'neg' : ''}" style="width:${Math.max(2, (Math.abs(x.benef) / maxAbs) * 100)}%"></span></div>
        <div class="inv-stats"><div><small>Beneficio</small><strong class="${cls(x.benef)}">${x.benef > 0 ? '+' : ''}${eur(x.benef)}</strong></div><div><small>Rentabilidad</small><strong class="${cls(x.rent)}">${pctS(x.rent)}</strong></div><div><small>Anualizada</small><strong class="${cls(x.anual || 0)}">${pctS(x.anual)}</strong>${x.dias < 365 && x.anual !== null ? '<small class="muted">menos de 1 año</small>' : ''}</div></div>
        ${x.cerrada ? '' : `<div class="row" style="gap:6px;margin-top:10px"><button class="btn sm" data-upd="${esc(x.id)}">Actualizar valor</button><button class="btn sm" data-close="${esc(x.id)}">Vender</button></div>`}
      </div>`).join('') || `<div class="empty">${S.invTab === 'cerradas' ? 'Aún no has vendido ninguna.' : 'Apunta tu primera inversión: cuándo entraste (t0), cuánto pusiste (v0) y cuánto vale hoy.'}</div>`}</div>
    <details class="card infohelp" style="margin-top:14px"><summary><strong>Cómo se calcula</strong></summary><div class="small">
      <p><strong>Beneficio</strong> = valor (o venta) − lo invertido. <strong>Rentabilidad</strong> = beneficio ÷ invertido.</p>
      <p><strong>Anualizada</strong> (geométrica, CAGR) = (valor ÷ invertido)<sup>365 / días</sup> − 1: lo que habría rendido cada año a interés compuesto. Con menos de un año exagera, tómala con cuidado.</p>
      <p><strong>TIR</strong> de los totales: la rentabilidad anual que pondera cuánto dinero y cuánto tiempo estuvo en cada inversión.</p>
      <p><strong>Desde un extracto</strong>: con el CSV de Trade Republic o los movimientos de la cuenta de MyInvestor se juntan las compras y ventas de cada valor. Si vendes una parte, sale la parte proporcional de lo invertido (coste medio). Con varias compras, la fecha de entrada es la media ponderada por importe. Los dividendos van en las notas. Volver a subir un extracto no duplica: te propone actualizar.</p>
      <p class="muted">Este seguimiento va aparte de la contabilidad. Para que el balance refleje el valor de tus inversiones, usa Movimientos → Cierres (cierre de saldos) con tu cuenta de inversión.</p></div></details>`;
  $$('[data-it]').forEach((b) => { b.onclick = () => { S.invTab = b.dataset.it; viewInversiones(); }; });
  $('#invnew').onclick = () => editInversion();
  $('#invfile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) invDesdeExtracto(f).catch(fail); };
  $$('[data-inv]').forEach((c) => { c.onclick = (e) => { if (e.target.closest('button')) return; editInversion(c.dataset.inv); }; });
  $$('[data-upd]').forEach((b) => { b.onclick = () => invQuick(b.dataset.upd, 'upd'); });
  $$('[data-close]').forEach((b) => { b.onclick = () => invQuick(b.dataset.close, 'close'); });
}
// ---------- inversiones desde el extracto del bróker (Trade Republic, MyInvestor) ----------
// Lee compras, ventas y dividendos, los junta por valor y propone las posiciones. Solo escribe en la pestaña Inversiones: la contabilidad no se toca.
async function invDesdeExtracto(file) {
  const f = await readFile(file); const table = f.kind === 'table' ? f.table : parseCSV(f.text);
  const { broker, ops, otros = [] } = operacionesDeTabla(table);
  if (!ops.length) { toast('No encuentro compras ni ventas en ese archivo. Vale el CSV de Trade Republic y los movimientos de la cuenta de MyInvestor.', 6000); return; }
  const L = S.libro; const palabra = norm(BROKERS[broker] || '').split(' ')[0];
  const ctas = L.cuentas.filter((c) => isMoney(c) && c.activa !== 0 && c.activa !== '0');
  const st = { broker, ops, cuenta: (ctas.find((c) => L.isInv(c.codigo) && norm(c.nombre).includes(palabra)) || ctas.find((c) => norm(c.nombre).includes(palabra)) || {}).codigo || '', sel: {}, man: {}, otros, incluir: new Set(), nom: {}, fuera: new Set(), abierto: new Set() };
  const TIPO_OP = { compra: 'Compra', venta: 'Venta', dividendo: 'Dividendo' };
  const pinta = () => {
    st.ops.forEach((o, i) => { o.i = i; });
    const pos = cruzar(L.db.Inversiones, posiciones(st.ops.filter((o) => !st.fuera.has(o.i)), broker));
    const vistos = new Set(); const hoy = todayISO();
    const sinNada = [...new Set(st.ops.map((o) => o.clave))].filter((k) => !pos.some((p) => p.clave === k));
    pos.forEach((p) => { st.sel[p.origen] ??= !p.previa && !p.soloDiv; });
    pos.forEach((p) => { if (p.faltan && p.previa) st.man[p.origen] ??= { v0: p.previa.importe_inicial, t0: p.previa.fecha_inicio }; });
    const fecha = (iso) => (iso ? `${shortDate(iso)} ${iso.slice(0, 4)}` : '—');
    const dudosos = st.ops.map((o, i) => ({ o, i })).filter((x) => x.o.dudoso);
    const item = (p) => {
      if (p.soloDiv) return `<div class="ix-pos off"><div class="t">${esc(p.nombre)}</div><div class="small muted">Solo hay dividendos (${eur(p.dividendos)}): no se crea nada.</div></div>`;
      const m = st.man[p.origen] || {}; const v0 = p.faltan ? num(m.v0) : p.importe_inicial;
      const primera = !vistos.has(p.clave); vistos.add(p.clave); const movs = st.ops.filter((o) => o.clave === p.clave).sort((a, b) => a.fecha.localeCompare(b.fecha)); const v1 = p.cerrada ? p.importe_final : p.valor_actual;
      const benef = v0 && v1 !== '' ? round2(v1 - v0) : null;
      return `<div class="ix-pos"><label class="row" style="gap:10px;align-items:flex-start;cursor:pointer"><input type="checkbox" data-ixsel="${esc(p.origen)}" ${st.sel[p.origen] ? 'checked' : ''}>
        <div class="grow" style="min-width:0"><div class="t">${INV_EMOJI[p.tipo] || '💼'} ${esc(p.nombre)} <span class="chip ${p.cerrada ? '' : 'ok'}">${p.cerrada ? 'vendida' : 'abierta'}</span>${p.previa ? ' <span class="chip warn">ya la tienes: se actualizará</span>' : ''}</div>
          <div class="small">${p.cerrada
    ? `${p.faltan ? 'Vendida' : `Invertido ${eur(p.importe_inicial)} (${fecha(p.fecha_inicio)}) → vendida`} por <strong>${eur(p.importe_final)}</strong> el ${fecha(p.fecha_fin)}`
    : `Invertido <strong>${eur(p.importe_inicial)}</strong> (${fecha(p.fecha_inicio)})${p.valor_actual !== '' ? ` · valía ${eur(p.valor_actual)} al precio de tu última operación (${fecha(p.fecha_valor)})` : ' · sin valor actual: ponlo luego con «Actualizar valor»'}`}${benef !== null && p.cerrada ? ` · <span class="${cls(benef)}">${benef > 0 ? '+' : ''}${eur(benef)}</span>` : ''}</div>
          ${p.sinTit && p.cerrada ? '<div class="small muted">El extracto no trae participaciones: lo tomo como venta de todo.</div>' : ''}${p.sinTit && !p.cerrada && p.nCompras > 1 ? `<div class="small muted">${p.nCompras} aportaciones sumadas.</div>` : ''}
          ${p.dividendos ? `<div class="small muted">Dividendos netos cobrados: ${eur(p.dividendos)} (van en las notas, no en el beneficio)</div>` : ''}
          ${p.previa ? `<div class="small muted">Ahora tienes: invertido ${eur(num(p.previa.importe_inicial))}${p.previa.fecha_fin ? ` → vendida por ${eur(num(p.previa.importe_final))}` : ''}</div>` : ''}</div></label>
        ${p.faltan ? `<div class="ix-falta"><div class="small">⚠️ En el extracto no están todas las compras (${p.costeConocido ? `faltan las de ${fmt(p.faltan, 4)} títulos; las que sí salen suman ${eur(p.costeConocido)}` : 'son anteriores a él'}). Pon abajo cuánto invertiste en total y cuándo.</div></div>` : ''}
        <details class="ix-det" data-ixdet="${esc(p.origen)}" ${p.faltan || st.abierto.has(p.origen) ? 'open' : ''}><summary class="small">${primera ? `Ver sus ${movs.length} movimiento${movs.length === 1 ? '' : 's'} y corregir` : 'Corregir'}</summary>
          ${primera ? `<div class="ix-movs">${movs.map((o) => `<label class="ix-mov ${st.fuera.has(o.i) ? 'off' : ''}"><input type="checkbox" data-ixmov="${o.i}" ${st.fuera.has(o.i) ? '' : 'checked'}><span>${fecha(o.fecha)}</span><span class="grow muted">${TIPO_OP[o.tipo]}${o.tit && !p.sinTit ? ` · ${fmt(o.tit, 4)}${o.precio ? ` a ${eur(o.precio)}` : ' títulos'}` : ''}</span><strong>${eur(o.importe)}</strong></label>`).join('')}</div><div class="small muted" style="margin:4px 0 8px">Desmarca lo que no sea de esta inversión (p. ej. compras que hizo la cartera indexada).</div>` : ''}
          <div class="ix-edit"><label class="small">Invertido €<input type="number" step="0.01" inputmode="decimal" data-ixv0="${esc(p.origen)}" value="${esc(m.v0 ?? '')}" placeholder="${p.faltan ? 'obligatorio' : esc(String(p.importe_inicial).replace('.', ','))}"></label>
            <label class="small">Fecha de entrada<input type="date" data-ixt0="${esc(p.origen)}" value="${esc(m.t0 ?? p.fecha_inicio ?? '')}"></label>
            ${p.cerrada ? '' : `<label class="small">Valor hoy €<input type="number" step="0.01" inputmode="decimal" data-ixval="${esc(p.origen)}" value="${esc(m.val ?? '')}" placeholder="${p.valor_actual !== '' ? esc(String(p.valor_actual).replace('.', ',')) : 'míralo en la app'}"></label>`}</div>
          <div class="small muted" style="margin-top:4px">Lo que dejes vacío se queda como sale del extracto.</div></details></div>`;
    };
    const n = pos.filter((p) => st.sel[p.origen] && !p.soloDiv).length;
    openModal(`<h2>Inversiones desde el extracto</h2>
      <p class="small muted" style="margin-top:-6px">${esc(BROKERS[broker])} · ${st.ops.length} operaciones (compras, ventas y dividendos). Marca las que quieras; no se toca tu contabilidad, solo la sección Inversiones.</p>
      <label class="small muted" for="ixcta">Dónde están (opcional)</label><select id="ixcta" style="margin-bottom:10px"><option value="">Sin cuenta</option>${ctas.map((c) => `<option value="${esc(c.codigo)}" ${String(c.codigo) === String(st.cuenta) ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select>
      ${dudosos.length ? `<div class="ix-falta" style="margin-bottom:10px"><div class="small">${esc(BROKERS[broker])} no dice si lo que entra es una venta o un dividendo. Lo he supuesto por el importe; corrígelo si no es así:</div>
        ${dudosos.map(({ o, i }) => `<div class="row between" style="gap:8px;margin-top:6px"><span class="small">${fecha(o.fecha)} · ${esc(o.nombre)} · ${eur(o.importe)}</span><select data-ixtipo="${i}" style="width:auto"><option value="venta" ${o.tipo === 'venta' ? 'selected' : ''}>Venta</option><option value="dividendo" ${o.tipo === 'dividendo' ? 'selected' : ''}>Dividendo</option></select></div>`).join('')}</div>` : ''}
      <div class="ix-list">${pos.map(item).join('')}${sinNada.map((k) => `<div class="ix-pos off row between" style="gap:8px"><span class="small">${esc((st.ops.find((o) => o.clave === k) || {}).nombre || k)}: has desmarcado todos sus movimientos.</span><button class="btn sm" data-ixrest="${esc(k)}">Restaurar</button></div>`).join('')}</div>
      ${st.otros.length || st.incluir.size ? `<details class="ix-otros" ${st.incluir.size ? 'open' : ''}><summary class="small">¿Falta alguna? Otros cargos del extracto</summary><div class="small muted" style="margin:6px 0">Marca los que sean una inversión (cripto, crowdfunding…) y saldrán arriba.</div>
        ${[...st.incluir].map((k) => `<label class="row small" style="gap:8px;padding:4px 0"><input type="checkbox" data-ixinc="${esc(k)}" checked> ${esc(st.nom[k] || k)}</label>`).join('')}${st.otros.map((o) => `<label class="row small" style="gap:8px;padding:4px 0"><input type="checkbox" data-ixinc="${esc(o.clave)}"> <span class="grow">${esc(o.nombre)}${o.n > 1 ? ` ×${o.n}` : ''}</span><span>${eur(o.total)}</span></label>`).join('')}</details>` : ''}
      <div class="actions"><button class="btn" id="ixno">Cancelar</button><button class="btn primary" id="ixok" ${n ? '' : 'disabled'}>Añadir ${n || ''}</button></div>`, (root) => {
      $('#ixno', root).onclick = closeModal;
      $('#ixcta', root).onchange = (e) => { st.cuenta = e.target.value; };
      $$('[data-ixsel]', root).forEach((c) => { c.onchange = () => { st.sel[c.dataset.ixsel] = c.checked; pinta(); }; });
      $$('[data-ixinc]', root).forEach((c) => { c.onchange = () => { if (c.checked) { st.nom[c.dataset.ixinc] = (st.otros.find((o) => o.clave === c.dataset.ixinc) || {}).nombre; st.incluir.add(c.dataset.ixinc); } else st.incluir.delete(c.dataset.ixinc); const r = operacionesDeTabla(table, { incluir: st.incluir }); st.ops = r.ops; st.otros = r.otros || []; st.fuera.clear(); pinta(); }; });
      $$('[data-ixdet]', root).forEach((d) => { d.ontoggle = () => { if (d.open) st.abierto.add(d.dataset.ixdet); else st.abierto.delete(d.dataset.ixdet); }; });
      $$('[data-ixmov]', root).forEach((c) => { c.onchange = () => { if (c.checked) st.fuera.delete(+c.dataset.ixmov); else st.fuera.add(+c.dataset.ixmov); pinta(); }; });
      $$('[data-ixrest]', root).forEach((b) => { b.onclick = () => { st.ops.filter((o) => o.clave === b.dataset.ixrest).forEach((o) => st.fuera.delete(o.i)); pinta(); }; });
      $$('[data-ixval]', root).forEach((i) => { i.onchange = () => { (st.man[i.dataset.ixval] ??= {}).val = i.value; }; });
      $$('[data-ixtipo]', root).forEach((s2) => { s2.onchange = () => { st.ops[+s2.dataset.ixtipo].tipo = s2.value; pinta(); }; });
      $$('[data-ixv0]', root).forEach((i) => { i.onchange = () => { (st.man[i.dataset.ixv0] ??= {}).v0 = i.value; }; });
      $$('[data-ixt0]', root).forEach((i) => { i.onchange = () => { (st.man[i.dataset.ixt0] ??= {}).t0 = i.value; }; });
      $('#ixok', root).onclick = async () => {
        try {
          const add = []; const upd = [];
          for (const p of pos.filter((x) => st.sel[x.origen] && !x.soloDiv)) {
            const q = { ...p }; const m = st.man[p.origen] || {}; const t0 = m.t0 || p.fecha_inicio;
            if (p.faltan && (!(num(m.v0) > 0) || !t0)) throw new Error(`Falta cuánto invertiste y cuándo en ${p.nombre} (o desmárcala)`);
            if (p.cerrada && t0 > p.fecha_fin) throw new Error(`En ${p.nombre}, la fecha de entrada no puede ser posterior a la venta`);
            if (m.v0 !== undefined && m.v0 !== '') { if (!(num(m.v0) > 0)) throw new Error(`Revisa lo invertido en ${p.nombre}`); q.importe_inicial = round2(num(m.v0)); }
            q.fecha_inicio = t0;
            if (!p.cerrada && m.val !== undefined && m.val !== '') { q.valor_actual = round2(num(m.val)); q.fecha_valor = hoy; }
            if (p.previa) upd.push(filaInversion(q)); else add.push(filaInversion(q, { id: uid(), cuenta: st.cuenta }));
          }
          $('#ixok', root).disabled = true;
          if (upd.length) await S.store.update('Inversiones', upd);
          if (add.length) await S.store.add('Inversiones', add);
          closeModal(); await reload(); S.invTab = 'todas'; render();
          toast(`${add.length ? `${add.length} añadida${add.length === 1 ? '' : 's'}` : ''}${add.length && upd.length ? ' y ' : ''}${upd.length ? `${upd.length} actualizada${upd.length === 1 ? '' : 's'}` : ''}`, 4000);
        } catch (e) { fail(e); const b = $('#ixok'); if (b) b.disabled = false; }
      };
    });
  };
  pinta();
}
function invRow(id) { return (S.libro.db.Inversiones || []).find((x) => String(x.id) === String(id)); }
function editInversion(id) {
  const x = id ? invRow(id) : null; const hoy = todayISO();
  formModal({
    title: x ? x.nombre : 'Nueva inversión',
    fields: [
      { key: 'nombre', label: 'Nombre', required: true, placeholder: 'p. ej. MSCI World (Trade Republic)' },
      { key: 'tipo', label: 'Tipo', type: 'select', options: INV_TIPOS },
      { key: 'cuenta', label: 'Dónde está (opcional)', type: 'account', filter: (c) => kindOf(c) === 'dinero' },
      { key: 'fecha_inicio', label: 'Fecha de entrada (t0)', type: 'date', required: true },
      { key: 'importe_inicial', label: 'Invertido (v0) €', type: 'number', required: true },
      { key: 'valor_actual', label: 'Valor actual €', type: 'number', hint: 'Lo que vale hoy. Déjalo vacío si aún no lo sabes.' },
      { key: 'fecha_valor', label: 'Fecha de ese valor', type: 'date' },
      { key: 'fecha_fin', label: 'Fecha de venta (si ya la vendiste)', type: 'date' },
      { key: 'importe_final', label: 'Importe de la venta €', type: 'number' },
      { key: 'notas', label: 'Notas', type: 'textarea' },
    ],
    values: x || { tipo: 'etf', fecha_inicio: hoy, fecha_valor: hoy },
    onSave: async (d) => {
      if (d.fecha_fin && d.importe_final === '') throw new Error('Pon el importe de la venta');
      if (d.valor_actual !== '' && !d.fecha_valor) d.fecha_valor = hoy;
      const row = { ...(x || { id: uid(), borrado: '' }), ...d };
      if (x) await S.store.update('Inversiones', [row]); else await S.store.add('Inversiones', [row]);
      await reload();
    },
    onDelete: x ? async () => { await S.store.update('Inversiones', [{ ...x, borrado: 1 }]); await reload(); } : null,
  });
}
function invQuick(id, mode) {
  const x = invRow(id); const hoy = todayISO();
  formModal({
    title: mode === 'upd' ? `Valor de ${x.nombre}` : `Vender ${x.nombre}`,
    fields: mode === 'upd'
      ? [{ key: 'valor_actual', label: 'Valor hoy €', type: 'number', required: true }, { key: 'fecha_valor', label: 'Fecha', type: 'date', required: true }]
      : [{ key: 'importe_final', label: 'Importe recibido €', type: 'number', required: true, hint: 'Lo que te ingresan, ya descontadas comisiones.' }, { key: 'fecha_fin', label: 'Fecha de venta', type: 'date', required: true }],
    values: mode === 'upd' ? { valor_actual: x.valor_actual, fecha_valor: hoy } : { importe_final: x.valor_actual, fecha_fin: hoy },
    saveLabel: mode === 'upd' ? 'Guardar valor' : 'Marcar vendida',
    onSave: async (d) => { await S.store.update('Inversiones', [{ ...x, ...d }]); await reload(); },
  });
}

// ---------- presupuesto ----------
function infSobres() {
  const L = S.libro; const m = S.mes;
  const list = L.presupuesto(m);
  const cats = list.filter((p) => L.kind(p.code) === 'gasto');
  const banks = list.filter((p) => L.kind(p.code) !== 'gasto');
  const tot = cats.reduce((a, p) => ({ asig: a.asig + p.asignado, real: a.real + p.real }), { asig: 0, real: 0 });
  $('#inf').innerHTML = `${periodBar(infSobres, { allowYear: false })}
    <h2 style="margin-top:4px">Límite por categoría</h2>
    <p class="small muted" style="margin-top:-6px">Cuánto quieres gastar como máximo en cada cosa al mes, la pagues desde donde la pagues.</p>
    ${tot.asig ? `<div class="kpis duo" style="margin-bottom:10px"><div class="kpi"><div class="lbl">Límite total</div><div class="val">${eur(tot.asig, 0)}</div></div><div class="kpi"><div class="lbl">Gastado</div><div class="val ${tot.real > tot.asig ? 'neg' : ''}">${eur(tot.real, 0)}</div></div></div>` : ''}
    <div class="card">${cats.length ? sobresHtml(cats) : '<div class="empty">Sin límites. Ej.: «Súper y casa: 300 € al mes».</div>'}
      <button class="btn block" id="addcat" style="margin-top:10px">Añadir límite de categoría</button></div>
    <h2>Dinero para gastar en cada cuenta</h2>
    <p class="small muted" style="margin-top:-6px">Tu sistema de sobres: lo que metes cada mes en una cuenta para gastar (p. ej. Revolut Ana 200 €). Mide lo que gastas pagando desde ella.</p>
    <div class="card">${banks.length ? sobresHtml(banks) : '<div class="empty">Sin cuentas con dinero asignado.</div>'}
      <button class="btn block" id="addbank" style="margin-top:10px">Asignar dinero a una cuenta</button></div>
    <p class="small muted">No cuentan los imprevistos ni las amortizaciones.</p>`;
  $('#addcat').onclick = () => editSobre(null, 'gasto');
  $('#addbank').onclick = () => editSobre(null, 'dinero');
  bindRowItems($('#inf'));
}
function editSobre(id, kind) {
  const L = S.libro; const p = (L.db.Presupuesto || []).find((x) => String(x.id) === String(id));
  const k = p ? (L.kind(String(p.cuenta)) === 'gasto' ? 'gasto' : 'dinero') : kind;
  const fields = [
    { key: 'cuenta', label: k === 'gasto' ? 'Categoría' : 'Cuenta', type: 'account', filter: (c) => (k === 'gasto' ? isGasto(c) : c.grupo === 'Tesorería'), required: true },
    { key: 'importe', label: k === 'gasto' ? 'Límite mensual €' : 'Dinero asignado al mes €', type: 'number', required: true },
    { key: 'ambito', label: 'Para', type: 'select', options: [['*', 'Todos los meses'], ['mes', `Solo ${mesLargo(S.mes)}`]] },
  ];
  formModal({
    title: p ? 'Editar' : (k === 'gasto' ? 'Nuevo límite de categoría' : 'Asignar dinero a una cuenta'), fields, values: p ? { ...p, ambito: p.mes === '*' ? '*' : 'mes' } : { ambito: '*' },
    onSave: async (d) => {
      const row = { id: p?.id || uid(), cuenta: d.cuenta, importe: d.importe, mes: d.ambito === '*' ? '*' : (p && p.mes !== '*' ? p.mes : S.mes), borrado: '' };
      if (p) await updateRows('Presupuesto', [{ ...p, ...row }]); else await addRows('Presupuesto', [row]);
    },
    onDelete: p ? async () => updateRows('Presupuesto', [{ ...p, borrado: 1 }]) : null,
  });
}

// ---------- comprobar con el banco ----------
// Cierre de saldos: siempre contra todo lo apuntado hasta hoy (un «refresco» de descuadres, sin elegir fecha).
// Debajo se ve cada cierre guardado: qué decía Financito, qué decía el banco y a qué cuenta fue la diferencia.
const destinoAjuste = (inv, d) => (inv ? (d > 0 ? '763' : '663') : (d > 0 ? '759' : '659'));
function cierresHechos() {
  const L = S.libro; const porFecha = new Map();
  for (const x of L.db.Saldos || []) {
    if (truthy(x.borrado)) continue; const f = normDate(x.fecha); if (!porFecha.has(f)) porFecha.set(f, new Map());
    porFecha.get(f).set(String(x.cuenta), { code: String(x.cuenta), real: num(x.saldo), d: 0, mov: null });
  }
  for (const r of L.activeRows) {
    if (r.clase !== 'ajuste') continue; const f = r.fecha; if (!porFecha.has(f)) porFecha.set(f, new Map());
    const code = L.tipo(r.debe) === 'gasto' || L.tipo(r.debe) === 'ingreso' ? r.haber : r.debe; const sign = code === r.debe ? 1 : -1;
    const m = porFecha.get(f); const it = m.get(code) || { code, real: null, d: 0, mov: null };
    it.d = round2(it.d + sign * r.importe); it.mov = r; it.dest = sign > 0 ? r.haber : r.debe; m.set(code, it);
  }
  return [...porFecha].sort((x, y) => y[0].localeCompare(x[0])).map(([fecha, m]) => ({ fecha, items: [...m.values()] }));
}
function cierreHtml(c, open) {
  const L = S.libro; const descuadre = round2(c.items.filter((i) => !L.isInv(i.code)).reduce((s2, i) => s2 + i.d, 0)); const reval = round2(c.items.filter((i) => L.isInv(i.code)).reduce((s2, i) => s2 + i.d, 0));
  const res = [Math.abs(descuadre) >= 0.01 ? `<span class="${descuadre < 0 ? 'neg' : 'pos'}">descuadre ${descuadre > 0 ? '+' : ''}${eur(descuadre)}</span>` : '<span class="pos">todo cuadraba</span>', Math.abs(reval) >= 0.01 ? `<span class="${reval < 0 ? 'neg' : 'pos'}">inversiones ${reval > 0 ? '+' : ''}${eur(reval)}</span>` : ''].filter(Boolean).join(' · ');
  return `<details class="cierre"${open ? ' open' : ''}><summary><span class="ci-f">${esc(shortDate(c.fecha))}</span><span class="small">${res}</span><span class="small muted">${c.items.length} cuenta${c.items.length === 1 ? '' : 's'}</span></summary>
    <table class="ci-t"><thead><tr><th>Cuenta</th><th class="n">Financito</th><th class="n">Banco</th><th class="n">Diferencia</th><th>Fue a</th></tr></thead><tbody>
    ${c.items.map((i) => { const lib = i.real === null ? null : round2(i.real - i.d); return `<tr><td><span class="pk-ic sm">${emojiFor(L.byCode[i.code])}</span> ${esc(L.nombre(i.code))}</td><td class="n">${lib === null ? '–' : eur(lib)}</td><td class="n">${i.real === null ? '–' : eur(i.real)}</td>
      <td class="n ${Math.abs(i.d) < 0.01 ? 'pos' : i.d < 0 ? 'neg' : 'pos'}">${Math.abs(i.d) < 0.01 ? '✓' : `${i.d > 0 ? '+' : ''}${eur(i.d)}`}</td>
      <td>${i.mov ? `<a href="#" data-mov="${esc(i.mov.id)}">${esc(L.nombre(i.dest))} <span class="ss-code">${esc(i.dest)}</span></a>` : '<span class="muted">—</span>'}</td></tr>`; }).join('')}</tbody></table></details>`;
}
function infCuadre() {
  const L = S.libro;
  if (!L.inicio) { $('#inf').innerHTML = `${needsApertura()}<p class="muted">Cuando metas los saldos iniciales podrás comprobar aquí, cuenta por cuenta, que lo que dice Financito coincide con lo que tienes de verdad en el banco.</p>`; $('#goap')?.addEventListener('click', () => setTimeout(apertura, 50)); return; }
  const hoy = todayISO(); S.cuadreFecha ??= hoy; S.cuadreVals ??= {}; S.cuadreTras ??= [];
  const fecha = S.cuadreFecha > hoy ? hoy : S.cuadreFecha;
  const oculta = (c) => c.activa === 0 || c.activa === '0';
  // las cuentas cerradas (ocultas) no salen, salvo que Financito aún les vea saldo: entonces salen para dejarlas a cero
  const accs = L.cuentas.filter((c) => kindOf(c) === 'dinero' && (!oculta(c) || Math.abs(L.balanceToDate(c.codigo, fecha)) >= 0.01));
  const lastReal = (code) => (L.db.Saldos || []).filter((s2) => String(s2.cuenta) === code).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];
  // automáticos sin confirmar con fecha hasta el cierre: si aún no han pasado en el banco, descuadran
  const sinConf = L.porConfirmar(fecha);
  const cierres = cierresHechos();
  $('#inf').innerHTML = `<div class="card" style="margin-bottom:12px"><strong>Cierre de saldos</strong>
      <p class="small" style="margin:6px 0 10px">Escribe lo que dice cada banco. Solo se revisan las cuentas que rellenes: las que dejes en blanco no se tocan. Si moviste dinero entre tus cuentas y no lo apuntaste (por ejemplo, de efectivo a invertido en Trade Republic), añádelo abajo como traspaso antes de guardar: así no sale como descuadre.</p>
      <div class="row" style="gap:8px;align-items:flex-end;flex-wrap:wrap"><div class="field grow" style="margin:0"><label class="lbl" for="cfecha">Saldos a fecha de</label><input type="date" id="cfecha" value="${esc(fecha)}" max="${esc(hoy)}"></div>${fecha !== hoy ? '<button class="btn sm" id="fhoy" style="margin-bottom:4px">Volver a hoy</button>' : ''}</div>
      <p class="small muted" style="margin:6px 0 0">${fecha === hoy ? 'Hoy: se compara con todo lo apuntado hasta ahora.' : `Se compara con lo apuntado hasta el ${esc(shortDate(fecha))} incluido, y la corrección se apunta con esa fecha.`}</p></div>
    ${sinConf.length ? `<div class="banner warn" style="margin-bottom:12px"><strong>${sinConf.length} automático${sinConf.length > 1 ? 's' : ''} sin confirmar</strong> cuenta${sinConf.length > 1 ? 'n' : ''} ya en estos saldos: ${sinConf.slice(0, 4).map((r) => `${esc(r.concepto)} ${eur(r.importe, 0)} (${esc(shortDate(r.fecha))})`).join(', ')}${sinConf.length > 4 ? '…' : ''}. Si alguno aún no ha pasado en el banco, confírmalo con su fecha real (o descártalo) desde la campanita antes de cerrar, o te saldrá como descuadre. <button class="btn sm" id="vconf" style="margin-left:4px">Revisar</button></div>` : ''}
    <div class="card"><ul class="list">${accs.map((c) => { const lr = lastReal(c.codigo); return `<li style="flex-wrap:wrap"><span class="pk-ic">${emojiFor(c)}</span><div class="grow"><div class="t">${esc(c.nombre)}${oculta(c) ? ' <span class="chip">cerrada</span>' : ''}</div>${c.notas ? `<div class="cta-nota">📝 ${esc(c.notas)}</div>` : ''}<div class="s">Según Financito: <strong data-lib="${esc(c.codigo)}"></strong>${lr ? ` · último cierre el ${esc(shortDate(normDate(lr.fecha)))}` : ''}${/%/.test(c.nombre) ? ' · pon solo tu parte' : ''}</div></div>
      <input type="text" inputmode="decimal" data-real="${esc(c.codigo)}" value="${esc(S.cuadreVals[c.codigo] || '')}" placeholder="En tu banco" aria-label="Saldo en tu banco de ${esc(c.nombre)}" style="width:120px;min-height:38px;padding:7px 10px;text-align:right">
      <div data-diff="${esc(c.codigo)}" class="small" style="width:100%"></div></li>`; }).join('')}</ul></div>
    <div class="card" style="margin-top:12px"><div class="row between"><strong>Traspasos que no apuntaste</strong><button class="btn sm" id="addtr">+ Añadir</button></div>
      <div id="trsug"></div><ul class="list" id="trlist"></ul>
      <p class="small muted" style="margin:6px 0 0">Se apuntan como traspasos con la fecha del cierre, antes de calcular las diferencias.</p></div>
    <button class="btn primary block" id="fixall" style="margin-top:12px" disabled>Guardar cierre</button>
    <p class="small muted">Los descuadres de bancos van a «Descuadres» (659, si falta dinero) o «Descuadres a favor» (759, si sobra) y salen en la PyG. En inversiones la diferencia es revalorización (663 pérdida, 763 ganancia). Si luego encuentras el movimiento que faltaba, apúntalo y borra la corrección.</p>
    <h3 style="margin-top:18px">Cierres hechos</h3>
    ${cierres.length ? `<div class="card cierres">${cierres.slice(0, 12).map((c, i) => cierreHtml(c, i === 0)).join('')}</div>` : '<p class="small muted">Todavía no has hecho ninguno.</p>'}`;

  $('#cfecha').onchange = (e) => { S.cuadreFecha = e.target.value || hoy; infCuadre(); };
  $('#fhoy')?.addEventListener('click', () => { S.cuadreFecha = hoy; infCuadre(); });
  $('#vconf')?.addEventListener('click', abrirConfirmar);
  // saldo según Financito contando los traspasos que se van a añadir
  const libDe = (code) => round2(L.balanceToDate(code, fecha) + S.cuadreTras.reduce((s2, t) => s2 + (t.to === code ? t.imp : 0) - (t.from === code ? t.imp : 0), 0));
  const state = {};
  const pintar = () => {
    for (const k of Object.keys(state)) delete state[k];
    for (const c of accs) {
      const code = c.codigo; const box = $(`[data-diff="${code}"]`); const inv = L.isInv(code); const lib = libDe(code);
      $(`[data-lib="${code}"]`).textContent = eur(lib);
      const raw = S.cuadreVals[code] || '';
      if (!raw.trim()) { box.innerHTML = ''; continue; }
      const real = num(raw); const d = round2(real - lib); state[code] = { real, d, inv };
      const dest = destinoAjuste(inv, d);
      box.innerHTML = Math.abs(d) < 0.01 ? '<span class="pos">✓ Cuadra</span>'
        : `<span class="${inv ? '' : 'neg'}">${inv ? (d > 0 ? `Ha subido ${eur(d)}` : `Ha bajado ${eur(-d)}`) : (d < 0 ? `Faltan ${eur(-d)}: algún gasto sin apuntar` : `Sobran ${eur(d)}: algún ingreso sin apuntar`)}</span> <span class="muted">→ irá a ${esc(L.nombre(dest))} (${dest})</span> · <a href="#" data-ver="${esc(code)}">ver movimientos</a>`;
      $(`[data-ver="${code}"]`, box)?.addEventListener('click', (e) => { e.preventDefault(); S.diario = { ...S.diario, cuenta: code, mes: '', q: '' }; location.hash = '#/diario'; });
    }
    // traspasos añadidos
    $('#trlist').innerHTML = S.cuadreTras.map((t, i) => `<li><span class="pk-ic">⇄</span><div class="grow"><div class="t">${esc(L.nombre(t.from))} → ${esc(L.nombre(t.to))}</div><div class="s">traspaso con fecha ${esc(shortDate(fecha))}</div></div><input type="text" inputmode="decimal" data-trimp="${i}" value="${esc(String(t.imp).replace('.', ','))}" aria-label="Importe del traspaso" style="width:96px;min-height:34px;padding:6px 8px;text-align:right"><button class="iconbtn" data-trdel="${i}" aria-label="Quitar">✕</button></li>`).join('');
    $$('[data-trimp]').forEach((x) => { x.onchange = () => { const v = round2(Math.abs(num(x.value))); if (v) S.cuadreTras[Number(x.dataset.trimp)].imp = v; pintar(); }; });
    $$('[data-trdel]').forEach((x) => { x.onclick = () => { S.cuadreTras.splice(Number(x.dataset.trdel), 1); pintar(); }; });
    // sugerencia: si a una cuenta le falta dinero y otra (sobre todo de inversión) tiene de más, probablemente lo moviste tú
    const negs = Object.entries(state).filter(([, x]) => x.d <= -1).sort((a, b) => a[1].d - b[1].d);
    const poss = Object.entries(state).filter(([, x]) => x.d >= 1).sort((a, b) => Number(b[1].inv) - Number(a[1].inv) || b[1].d - a[1].d);
    const sug = negs.length && poss.length ? { from: negs[0][0], to: poss[0][0], imp: round2(Math.min(-negs[0][1].d, poss[0][1].d)) } : null;
    $('#trsug').innerHTML = sug ? `<div class="banner" style="margin:8px 0">¿Pasaste <strong>${eur(sug.imp)}</strong> de ${esc(L.nombre(sug.from))} a ${esc(L.nombre(sug.to))} sin apuntarlo? <button class="btn sm" id="trok" style="margin-left:4px">Sí, apuntarlo</button><div class="small muted" style="margin-top:4px">Puedes cambiar el importe después; ${state[sug.to].inv ? 'lo que no sea traspaso quedará como revalorización.' : 'lo que sobre seguirá como descuadre.'}</div></div>` : '';
    $('#trok')?.addEventListener('click', () => { S.cuadreTras.push(sug); pintar(); });
    const n = Object.values(state).filter((x) => Math.abs(x.d) >= 0.01).length; const b = $('#fixall');
    b.disabled = !Object.keys(state).length && !S.cuadreTras.length;
    b.textContent = [S.cuadreTras.length && `apuntar ${S.cuadreTras.length} traspaso${S.cuadreTras.length > 1 ? 's' : ''}`, n && `corregir ${n} diferencia${n > 1 ? 's' : ''}`].filter(Boolean).join(' y ').replace(/^/, 'Guardar cierre').replace(/^Guardar cierre(.)/, 'Guardar cierre y $1');
  };
  $$('[data-real]').forEach((inp) => { inp.oninput = () => { S.cuadreVals[inp.dataset.real] = inp.value; pintar(); }; });
  $('#addtr').onclick = () => formModal({
    title: 'Traspaso que no apuntaste',
    fields: [
      { key: 'from', label: 'Sale de', type: 'account', filter: (c) => kindOf(c) === 'dinero', required: true },
      { key: 'to', label: 'Va a', type: 'account', filter: (c) => kindOf(c) === 'dinero', required: true },
      { key: 'imp', label: 'Importe €', type: 'number', required: true },
    ],
    onSave: async (d) => { if (d.from === d.to) throw new Error('Elige dos cuentas distintas'); S.cuadreTras.push({ from: d.from, to: d.to, imp: round2(Math.abs(d.imp)) }); setTimeout(pintar, 0); },
  });
  pintar();
  $$('[data-mov]', $('#inf')).forEach((a2) => { a2.onclick = (e) => { e.preventDefault(); editEntry(a2.dataset.mov); }; });
  $('#fixall').onclick = async () => {
    const entries = Object.entries(state); const fixes = entries.filter(([, x]) => Math.abs(x.d) >= 0.01); const tras = S.cuadreTras;
    const lineas = [...tras.map((t) => `· Traspaso ${L.nombre(t.from)} → ${L.nombre(t.to)}: ${eur(t.imp)}`), ...fixes.map(([c, x]) => `· ${L.nombre(c)}: ${x.d > 0 ? '+' : ''}${eur(x.d)} → ${L.nombre(destinoAjuste(x.inv, x.d))}`)];
    if (lineas.length && !confirm(`Con fecha ${fecha === hoy ? 'de hoy' : shortDate(fecha)} se apuntará:\n${lineas.join('\n')}\n\n¿Seguir?`)) return;
    const btn = $('#fixall'); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
    try {
      const asiento = uid();
      const rows = [
        ...tras.map((t) => newEntry({ asiento: uid(), fecha, concepto: `Traspaso ${L.nombre(t.from)} → ${L.nombre(t.to)} (apuntado en el cierre)`, debe: t.to, haber: t.from, importe: t.imp, clase: 'traspaso', origen: 'manual' })),
        ...fixes.map(([code, x]) => { const dest = destinoAjuste(x.inv, x.d); const [debe, haber] = x.d > 0 ? [code, dest] : [dest, code]; return newEntry({ asiento, fecha, concepto: x.inv ? `Revalorización ${L.nombre(code)}` : `Corrección de saldo ${L.nombre(code)}`, debe, haber, importe: Math.abs(x.d), clase: 'ajuste', origen: 'cuadre' }); }),
      ];
      if (rows.length) await S.store.add('Diario', rows);
      if (entries.length) await S.store.add('Saldos', entries.map(([code, x]) => ({ id: uid(), fecha, cuenta: code, saldo: x.real, notas: Math.abs(x.d) >= 0.01 ? 'corregido' : 'cuadra' })));
      S.cuadreVals = {}; S.cuadreFecha = hoy; S.cuadreTras = [];
      await reload(); toast(fixes.length ? `Cierre guardado · ${fixes.length} correcci${fixes.length > 1 ? 'ones' : 'ón'}` : 'Cierre guardado: todo cuadra'); infCuadre();
      $('.cierres')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { fail(e); infCuadre(); }
  };
}

async function ajustar(code, real, d) {
  const L = S.libro; const inv = L.byCode[code]?.grupo === 'Inversiones';
  const [debe, haber] = inv ? (d > 0 ? [code, '763'] : ['663', code]) : (d > 0 ? [code, '759'] : ['659', code]);
  const msg = inv ? `Registrar que ${L.nombre(code)} ha ${d > 0 ? 'ganado' : 'perdido'} ${eur(Math.abs(d))} de valor?` : `Se apuntará un descuadre de ${eur(Math.abs(d))} en ${L.nombre(code)} para que cuadre. Mejor si antes buscas el movimiento que falta. ¿Seguir?`;
  if (!confirm(msg)) return;
  try {
    await S.store.add('Diario', [newEntry({ fecha: todayISO(), concepto: inv ? `Revalorización ${L.nombre(code)}` : `Descuadre ${L.nombre(code)}`, debe, haber, importe: Math.abs(d), clase: 'ajuste' })]);
    await S.store.add('Saldos', [{ id: uid(), fecha: todayISO(), cuenta: code, saldo: real, notas: inv ? 'revalorización' : 'ajustado' }]);
    await reload(); toast(inv ? 'Valor actualizado' : 'Diferencia apuntada'); infCuadre();
  } catch (e) { fail(e); }
}

// ---------------- AJUSTES ----------------
const AJ_TABS = [['cuentas', 'Cuentas'], ['auto', 'Automático'], ['categorias', 'Categorías'], ['datos', 'Datos']];
const AJ_SECS = {
  bancos: ['🏦', 'Bancos', 'Cuentas y efectivo'],
  inversiones: ['📈', 'Inversiones', 'Brókers y fondos'],
  bienes: ['🏠', 'Lo que tengo', 'Piso, coche y otros bienes'],
  deudas: ['🏛️', 'Lo que debo', 'Hipoteca y préstamos'],
};
function viewAjustes() {
  const L = S.libro; const url = S.store.sheetUrl();
  S.ajTab ??= LS.get('aj_tab') || 'cuentas'; if (!AJ_TABS.some(([k]) => k === S.ajTab)) S.ajTab = 'cuentas';
  const rec = (L.db.Recurrentes || []).filter((r) => r.nombre);
  const act = (L.db.Activos || []).filter((a) => a.nombre);
  const pre = (L.db.Prestamos || []).filter((p) => p.nombre);
  const groups = {}; L.cuentas.forEach((c) => (groups[KIND_LABEL[kindOf(c)]] ??= []).push(c));
  const listOf = (kinds) => L.cuentas.filter((c) => kinds.includes(kindOf(c)) && !SYS.has(c.codigo)).sort((a, b) => kinds.indexOf(kindOf(a)) - kinds.indexOf(kindOf(b)));
  const accLi = (c, saldo) => `<li class="tap" data-acc="${esc(c.codigo)}"><div class="grow"><div class="t">${esc(c.nombre)}${L.isInv(c.codigo) ? ' <span class="chip ok">inversión</span>' : ''}${c.codigo === L.principal ? ' <span class="chip ok">★ principal</span>' : ''}${c.codigo === L.fondo ? ' <span class="chip">fondo imprevistos</span>' : ''}${c.activa === 0 || c.activa === '0' ? ' <span class="chip">oculta</span>' : ''}</div><div class="s">${esc(displayGroup(c))}</div>${c.notas ? `<div class="cta-nota">📝 ${esc(c.notas)}</div>` : ''}</div>${saldo && L.inicio ? `<div class="amount">${eur(L.balanceToDate(c.codigo))}</div>` : ''}</li>`;
  const actUl = `<ul class="list">${act.map((a) => { const am = L.activeRows.filter((r) => r.origen?.startsWith(`amort:${a.id}:`)).reduce((s, r) => s + r.importe, 0); return `<li class="tap" data-act="${esc(a.id)}"><div class="grow"><div class="t">${esc(a.nombre)}</div><div class="s">${eur(num(a.valor))}${num(a.vida_meses) ? ` · ${Math.round(num(a.vida_meses) / 12 * 10) / 10} años · amortizado ${eur(am)}` : ` · ${esc(L.nombre(String(a.cuenta)))} · sin amortizar`}</div>${num(a.vida_meses) ? `<div class="bar"><span style="width:${Math.min(100, am / Math.max(1, num(a.valor) - num(a.residual)) * 100)}%"></span></div>` : ''}</div></li>`; }).join('') || '<li class="muted">Ninguno. Se crean al apuntar una «Compra de activo» marcando «Amortizar».</li>'}</ul>`;
  const preUl = `<ul class="list">${pre.map((p) => { const cq = cuadroPrestamo(p); const hoy = todayISO(); const next = cq.find((q) => q.fecha > hoy); const pend = [...cq].reverse().find((q) => q.fecha <= hoy)?.pendiente ?? num(p.capital); const f = participacion(p); return `<li class="tap" data-pre="${esc(p.id)}"><span class="pk-ic">🏛️</span><div class="grow"><div class="t">${esc(p.nombre)}${f < 1 ? ` <span class="chip">tu parte ${Math.round(f * 100)} %</span>` : ''}</div><div class="s">Cuota ${eur((cq[0]?.cuota || 0) * f)}${f < 1 ? ` (de ${eur(cq[0]?.cuota || 0)})` : ''} · ${esc(p.interes_anual)} % · te quedan ${eur(pend * f)}${next ? ` · próxima ${esc(next.fecha)}` : ''}</div></div></li>`; }).join('') || '<li class="muted">Ninguno</li>'}</ul>`;
  const tabs = `<div class="seg">${AJ_TABS.map(([k, l]) => `<button data-ajt="${k}" class="${S.ajTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  let body = '';

  if (S.ajTab === 'cuentas') {
    const deSec = {
      bancos: listOf(['dinero']).filter((c) => !L.isInv(c.codigo)),
      inversiones: listOf(['dinero']).filter((c) => L.isInv(c.codigo)),
      bienes: listOf(['bien']),
      deudas: listOf(['deuda']),
    };
    const total = (k) => (L.inicio ? deSec[k].reduce((t, c) => t + L.balanceToDate(c.codigo), 0) : null);
    const secHtml = (k) => {
      const [ic, tit] = AJ_SECS[k];
      const lista = `<ul class="list">${deSec[k].map((c) => accLi(c, true)).join('') || '<li class="muted">Ninguna todavía</li>'}</ul>`;
      if (k === 'bancos') return `<h2>${ic} ${tit}</h2><div class="card">${lista}<div class="row wrap" style="margin-top:8px"><button class="btn sm" data-new="dinero">+ Banco o efectivo</button><button class="btn sm" id="setprin">★ Cuenta principal…</button><button class="btn sm" id="bankmove">⇄ Cambiar de banco…</button></div></div>`;
      if (k === 'inversiones') return `<h2>${ic} ${tit}</h2><div class="card">${lista}<div class="row wrap" style="margin-top:8px"><button class="btn sm" data-new="dinero">+ Cuenta de inversión</button><a class="btn sm" href="#/inversiones">Seguimiento de rentabilidad →</a></div><p class="small muted" style="margin-bottom:0">Al crearla, elige el tipo «Inversión»: así lo que metas cuenta como invertido y no como gasto.</p></div>`;
      if (k === 'bienes') return `<h2>${ic} ${tit}</h2><div class="card">${lista}<button class="btn sm" data-new="bien" style="margin-top:8px">+ Bien</button><h3>Se amortizan solos</h3>${actUl}<button class="btn sm" id="addact" style="margin-top:8px">+ Bien que se amortiza</button></div>`;
      return `<h2>${ic} ${tit}</h2><div class="card">${lista}<button class="btn sm" data-new="deuda" style="margin-top:8px">+ Deuda</button><h3>Hipotecas y préstamos con cuotas</h3>${preUl}<button class="btn sm" id="addpre" style="margin-top:8px">+ Hipoteca o préstamo</button><p class="small muted" style="margin-bottom:0">Cada cuota se apunta sola separando intereses (gasto) y capital (baja la deuda). Si es compartida, pon tu parte.</p></div>`;
    };
    if (DESK.matches) body = Object.keys(AJ_SECS).map(secHtml).join('');
    else if (S.ajSec && AJ_SECS[S.ajSec]) body = `<div class="aj-back"><button class="btn sm" id="ajback">‹ Cuentas</button></div>${secHtml(S.ajSec)}`;
    else {
      body = `<div class="aj-grid">${Object.entries(AJ_SECS).map(([k, [ic, tit, sub]]) => { const t = total(k); const n = deSec[k].length + (k === 'bienes' ? act.length : k === 'deudas' ? pre.length : 0); return `<button class="aj-tile" data-ajs="${k}"><span class="aj-ic">${ic}</span><strong>${tit}</strong><span class="small muted">${n ? `${deSec[k].length} cuenta${deSec[k].length === 1 ? '' : 's'}` : sub}</span>${t !== null && deSec[k].length ? `<span class="amount">${eur(t, 0)}</span>` : ''}</button>`; }).join('')}</div>
        <p class="small muted">Toca lo que quieras ajustar. Bancos y categorías van siempre separados.</p>`;
    }
  }

  if (S.ajTab === 'auto') {
    body = `<h2>Recordatorios</h2>
    <div class="card"><ul class="list">${S.libro.recordatorios().map((r) => `<li class="tap" data-recd="${esc(r.id)}"><span class="pk-ic">⏰</span><div class="grow"><div class="t">${esc(r.texto)}</div><div class="s">${esc(shortDate(r.fecha))} · ${esc(REPETIR[r.repetir || ''] || r.repetir)}${r.fecha <= todayISO() ? ' · <span class="neg">toca ya</span>' : ''}</div></div><a class="iconbtn" href="${esc(calendarUrl(r))}" target="_blank" rel="noopener" title="Añadir a Google Calendar" data-stop>📅</a></li>`).join('') || '<li class="muted">Ninguno. Ej.: «pasar el extracto de Revolut» cada mes, o «pagar el IVA del piso» en marzo.</li>'}</ul>
      <button class="btn block" id="addrecd" style="margin-top:8px">Añadir recordatorio</button>
      <div id="notifbox" style="margin-top:10px"></div>
      <p class="small muted" style="margin-bottom:0">Salen en la campanita el día que toca. Financito no tiene servidor, así que el aviso del sistema solo llega al abrir la app; para que te suene el móvil aunque no la abras, usa 📅 y quedará en tu Google Calendar.</p></div>
    <h2>Automatizaciones mensuales</h2>
    <div class="card"><ul class="list">${rec.map((r) => `<li class="tap" data-rec="${esc(r.id)}"><span class="pk-ic">${emojiFor(L.byCode[String(r.debe)])}</span><div class="grow"><div class="t">${esc(r.nombre)}</div><div class="s">Día ${esc(r.dia)} de cada mes · ${esc(L.nombre(String(r.haber)))} → ${esc(L.nombre(String(r.debe)))}</div></div><div class="amount">${eur(num(r.importe))}</div><span class="chip">${truthy(r.activo) ? 'activa' : 'pausada'}</span></li>`).join('') || '<li class="muted">Ninguna</li>'}</ul>
      <button class="btn block" id="addrec" style="margin-top:8px">Añadir automatización</button>
      <p class="small muted" style="margin-bottom:0">Cada mes, al abrir la app, se apuntan solas las que toquen y quedan en la campanita hasta que las confirmes. Si borras una generada, no se vuelve a crear.</p></div>
    ${reglasHtml()}`;
  }

  if (S.ajTab === 'categorias') {
    body = `<h2>De gasto</h2><div class="card"><ul class="list">${listOf(['gasto']).map((c) => accLi(c)).join('')}</ul>
      <button class="btn sm" data-new="gasto" style="margin-top:8px">+ Categoría de gasto</button></div>
    <h2>De ingreso</h2><div class="card"><ul class="list">${listOf(['ingreso']).map((c) => accLi(c)).join('')}</ul>
      <button class="btn sm" data-new="ingreso" style="margin-top:8px">+ Tipo de ingreso</button></div>
    <h2>Avanzado</h2>
    <details class="card"><summary>Plan contable completo (${L.cuentas.length} cuentas con su código)</summary>
      <p class="small muted">Así guarda Financito todo por debajo, con la numeración del Plan General Contable: 2 bienes, 5 bancos e inversiones, 6 gastos, 7 ingresos, 1 patrimonio y deudas.</p>
      ${Object.entries(groups).map(([g, list]) => `<h3>${esc(g)}</h3><ul class="list">${list.map((c) => `<li class="tap" data-acc="${esc(c.codigo)}"><div class="grow"><div class="t">${esc(c.nombre)}${L.isInv(c.codigo) ? ' <span class="chip ok">inversión</span>' : ''}${c.activa === 0 || c.activa === '0' ? ' <span class="chip">oculta</span>' : ''}</div><div class="s">${esc(c.codigo)} · ${esc(c.tipo)}</div></div></li>`).join('')}</ul>`).join('')}
    </details>`;
  }

  if (S.ajTab === 'datos') {
    const ult = L.config.ultima_copia; const dias = ult ? Math.round((Date.parse(todayISO()) - Date.parse(ult)) / 864e5) : null;
    body = `<a class="card tap calc-link" href="#/ayuda" style="margin-bottom:4px"><span class="pk-ic">📖</span><div class="grow"><div class="t">Guía de Financito</div><div class="s">Cómo se usa cada parte, paso a paso, y cómo activar la IA</div></div><span class="muted">›</span></a>
    <h2>Copia de seguridad</h2>
    <div class="card stack"><p class="small ${dias === null || dias > 30 ? 'neg' : 'muted'}" style="margin:0">${dias === null ? 'Aún no has hecho ninguna copia.' : dias === 0 ? 'Última copia: hoy.' : `Última copia: hace ${dias} día${dias === 1 ? '' : 's'}.`}</p>
      ${S.store.kind === 'google' ? '<button class="btn block primary" id="bkdrive">Copia en tu Google Drive</button>' : ''}
      <button class="btn block" id="bkxlsx">Descargar en Excel</button>
      <button class="btn block" id="exp">Descargar para restaurar (JSON)</button>
      <p class="small muted" style="margin:0">La de Drive es un duplicado de tu hoja con la fecha en el nombre. El JSON es el que Financito puede volver a cargar (abajo, «Importar archivo de Financito»).</p></div>
    <h2>Traer movimientos</h2>
    <div class="card stack">
      <a class="btn block" href="#/importar" id="impext">Importar extracto del banco</a>
      <button class="btn block" id="impcl">Importar con ayuda de Claude (Excel, capturas…)</button>
      <label class="btn block" for="imp">Importar archivo de Financito (JSON)</label><input type="file" id="imp" accept=".json,application/json" hidden></div>
    <h2>Asistente con IA</h2>
    <div class="card stack"><p class="small muted" style="margin:0">${iaClave() ? `Activado · modelo ${esc(iaModelo())}. Sale el botón ✨ abajo a la derecha.` : 'Sin activar. Pon tu clave de la API (de Anthropic o de OpenAI) para preguntar por tus números, apuntar con una frase y recibir propuestas en el importador.'}</p>
      <button class="btn block" id="iaaj">${iaClave() ? 'Cambiar clave o modelo' : 'Activar con mi clave'}</button>${iaClave() ? '<a class="btn block" href="#/ia">Abrir el asistente</a>' : ''}</div>
    <h2>Revisar y probar</h2>
    <div class="card stack">
      <button class="btn block" id="gorev2">🩺 Revisión de errores y duplicados</button>
      ${S.store.kind === 'prueba' ? '<p class="small muted" style="margin:0">Estás en modo pruebas (franja de arriba).</p>' : '<button class="btn block" id="prueba">🧪 Modo pruebas (una copia: tu hoja no se toca)</button>'}</div>
    <h2>Saldos iniciales</h2>
    <div class="card"><p class="small muted" style="margin-top:0">${L.inicio ? `Tus saldos se cuentan desde el <strong>${esc(L.inicio)}</strong>. Los movimientos anteriores solo cuentan para las estadísticas de gasto.` : 'Lo que tienes en cada banco (y lo que debes) el día que empiezas a usar Financito. Sin esto, la app no sabe cuánto dinero tienes.'}</p><button class="btn block ${L.inicio ? '' : 'primary'}" id="apertura">${L.inicio ? 'Añadir o corregir saldos iniciales' : 'Introducir saldos iniciales'}</button></div>
    <h2>Sesión</h2>
    <div class="card stack">
      ${url ? `<a class="btn block" href="${esc(url)}" target="_blank" rel="noopener">Abrir la hoja en Google Sheets ↗</a>` : ''}
      ${S.store.kind === 'demo' ? '<button class="btn block" id="resetdemo">Reiniciar datos de ejemplo</button>' : ''}
      <button class="btn block danger" id="logout">${S.store.kind === 'demo' ? 'Salir del modo demo' : 'Cerrar sesión'}</button>
    </div>
    <p class="small muted center" style="margin-top:18px">${S.store.kind === 'demo' ? 'Modo demo · datos solo en este navegador' : S.store.kind === 'prueba' ? 'Modo pruebas · copia en este navegador' : 'Datos en tu Google Sheets'} · ${L.activeRows.length} movimientos · versión ${VERSION}</p>`;
  }

  view().innerHTML = tabs + body;

  $$('[data-ajt]').forEach((b) => { b.onclick = () => { S.ajTab = b.dataset.ajt; S.ajSec = null; LS.set('aj_tab', S.ajTab); viewAjustes(); scrollTo(0, 0); }; });
  $$('[data-ajs]').forEach((b) => { b.onclick = () => { S.ajSec = b.dataset.ajs; viewAjustes(); scrollTo(0, 0); }; });
  $('#ajback')?.addEventListener('click', () => { S.ajSec = null; viewAjustes(); });
  $$('[data-rec]').forEach((li) => { li.onclick = () => editRecurrente(li.dataset.rec); });
  $('#addrec')?.addEventListener('click', () => editRecurrente(null));
  $('#addregla')?.addEventListener('click', () => editRegla(null));
  $$('[data-regla]').forEach((li) => { li.onclick = () => editRegla(Number(li.dataset.regla)); });
  $$('[data-fijar]').forEach((b) => { b.onclick = () => { const rs = reglasImp(L); const a = aprendido(L).filter((x) => !rs.some((r) => x.clave.includes(r.txt.toLowerCase()))).slice(0, 40)[Number(b.dataset.fijar)]; if (a) editRegla(null, { txt: a.clave, cuenta: a.cuenta }); }; });
  $('#addrecd')?.addEventListener('click', () => editRecordatorio(null));
  $$('[data-recd]').forEach((li) => { li.onclick = (e) => { if (e.target.closest('[data-stop]')) return; editRecordatorio(li.dataset.recd); }; });
  const nb = $('#notifbox');
  if (nb) {
    if (typeof Notification === 'undefined') nb.innerHTML = '<p class="small muted" style="margin:0">Este navegador no permite avisos del sistema.</p>';
    else if (Notification.permission === 'granted') nb.innerHTML = '<p class="small" style="margin:0">🔔 Avisos del sistema activados en este dispositivo.</p>';
    else if (Notification.permission === 'denied') nb.innerHTML = '<p class="small muted" style="margin:0">Los avisos del sistema están bloqueados en este navegador (se cambia en sus ajustes).</p>';
    else { nb.innerHTML = '<button class="btn sm" id="notifon">🔔 Activar avisos del sistema</button>'; $('#notifon').onclick = async () => { await Notification.requestPermission(); notificarRecordatorios(); render(); }; }
  }
  $$('[data-act]').forEach((li) => { li.onclick = () => editActivo(li.dataset.act); });
  $('#addact')?.addEventListener('click', () => editActivo(null));
  $('#bankmove')?.addEventListener('click', cambioBanco);
  $('#setprin')?.addEventListener('click', cfgMes);
  $$('[data-pre]').forEach((li) => { li.onclick = () => editPrestamo(li.dataset.pre); });
  $('#addpre')?.addEventListener('click', () => editPrestamo(null));
  $$('[data-acc]').forEach((li) => { li.onclick = () => editCuenta(li.dataset.acc); });
  $$('[data-new]').forEach((b) => { b.onclick = () => editCuenta(null, b.dataset.new); });
  $('#apertura')?.addEventListener('click', apertura);
  $('#imp')?.addEventListener('change', importar);
  $('#impext')?.addEventListener('click', (e) => { e.preventDefault(); abrirImportar('extracto'); });
  $('#impcl')?.addEventListener('click', () => abrirImportar('claude'));
  $('#exp')?.addEventListener('click', () => copiaSeguridad('json'));
  $('#bkxlsx')?.addEventListener('click', () => copiaSeguridad('xlsx'));
  $('#bkdrive')?.addEventListener('click', () => copiaSeguridad('drive'));
  $('#iaaj')?.addEventListener('click', () => configIA(() => render(), true));
  $('#gorev2')?.addEventListener('click', () => { location.hash = '#/revision'; });
  $('#prueba')?.addEventListener('click', entrarPrueba);
  $('#resetdemo')?.addEventListener('click', async () => { if (!confirm('¿Reiniciar los datos de ejemplo?')) return; S.store.reset(); await reload({ automations: true }); render(); });
  $('#logout')?.addEventListener('click', () => {
    if (!confirm(S.store.kind === 'demo' ? '¿Salir del modo demo?' : '¿Cerrar sesión?')) return;
    if (S.store.kind !== 'demo') auth.logout();
    LS.set('mode', ''); S.libro = null; location.hash = ''; location.reload();
  });
}

const CLASE_OPTS = Object.entries(CLASES).filter(([k]) => ['corriente', 'imprevisto', 'traspaso', 'ingreso', 'patrimonial'].includes(k));
const REC_TIPOS = {
  gasto: { label: 'Gasto fijo', desc: 'Sale dinero de un banco para pagar algo (Mamá, gym, suscripciones…).', haber: ['Se paga desde', (c) => isMoney(c), null], debe: ['Categoría', (c) => isGasto(c), 'gasto'], clase: 'corriente' },
  traspaso: { label: 'Ahorro o reparto', desc: 'Mueves dinero entre tus cuentas (fondo extraordinarios, Trade Republic, Revolut…).', haber: ['Desde', (c) => isPayer(c), null], debe: ['Hacia', (c) => isPayer(c), 'dinero'], clase: 'traspaso' },
  ingreso: { label: 'Ingreso', desc: 'Te entra dinero cada mes (nómina, alquiler…).', haber: ['Tipo de ingreso', (c) => isIngreso(c), 'ingreso'], debe: ['Entra en', (c) => isMoney(c), null], clase: 'ingreso' },
};
function editRecurrente(id) {
  const L = S.libro; const r = (L.db.Recurrentes || []).find((x) => String(x.id) === String(id));
  const tipoDe = (x) => (x.clase === 'traspaso' ? 'traspaso' : (x.clase === 'ingreso' || L.tipo(String(x.haber)) === 'ingreso') ? 'ingreso' : 'gasto');
  const st = r ? { ...r, desde: String(r.desde).slice(0, 7), hasta: String(r.hasta || '').slice(0, 7), haber: String(r.haber), debe: String(r.debe), tipo: tipoDe(r) }
    : { tipo: 'gasto', dia: 1, desde: ym(todayISO()), hasta: '', activo: 1, haber: L.byCode['5721'] ? '5721' : (L.cuentas.find(isMoney)?.codigo || ''), debe: '', nombre: '', importe: '' };
  const draw = (m) => {
    const T = REC_TIPOS[st.tipo];
    if (!T.haber[1](L.byCode[st.haber] || {})) st.haber = '';
    if (!T.debe[1](L.byCode[st.debe] || {})) st.debe = '';
    m.innerHTML = `<h2>${r ? 'Editar automatización' : 'Nueva automatización'}</h2>
      <div class="seg" style="margin-bottom:8px">${Object.entries(REC_TIPOS).map(([k, t]) => `<button type="button" data-tipo="${k}" class="${k === st.tipo ? 'on' : ''}">${t.label}</button>`).join('')}</div>
      <p class="hint" style="margin:0 0 12px">${esc(T.desc)}</p>
      <form novalidate>
        <div class="field"><label class="lbl" for="r_nombre">Nombre</label><input type="text" id="r_nombre" name="nombre" value="${esc(st.nombre)}" placeholder="Ej.: Gimnasio" autocomplete="off"></div>
        <div class="two"><div class="field"><label class="lbl" for="r_imp">Importe €</label><input type="text" inputmode="decimal" id="r_imp" name="importe" value="${esc(st.importe === '' ? '' : String(st.importe).replace('.', ','))}"></div>
        <div class="field"><label class="lbl" for="r_dia">Día del mes</label><input type="text" inputmode="numeric" id="r_dia" name="dia" value="${esc(st.dia)}"></div></div>
        ${pickerField('haber', T.haber[0], T.haber[1], st.haber, { createKind: T.haber[2] })}
        ${pickerField('debe', T.debe[0], T.debe[1], st.debe, { createKind: T.debe[2] })}
        <div class="two"><div class="field"><label class="lbl" for="r_desde">Desde</label><input type="month" id="r_desde" name="desde" value="${esc(st.desde)}"></div>
        <div class="field"><label class="lbl" for="r_hasta">Hasta (opcional)</label><input type="month" id="r_hasta" name="hasta" value="${esc(st.hasta)}"></div></div>
        ${st.tipo === 'traspaso' ? '' : `<div class="field"><label class="lbl" for="r_modo">${st.tipo === 'ingreso' ? '¿Cuándo entra en el banco?' : '¿Cuándo sale del banco?'}</label><select id="r_modo" name="modo"><option value="">El día que toca (recibos domiciliados, nómina)</option><option value="confirmar" ${st.modo === 'confirmar' ? 'selected' : ''}>Cuando lo confirme en la campanita</option></select>
          <div class="hint">Con «cuando lo confirme», ${st.tipo === 'ingreso' ? 'el ingreso' : 'el gasto'} cuenta ya en el mes, pero queda como «${st.tipo === 'ingreso' ? 'pendiente de cobro' : 'pendiente de pago'}» y no mueve el saldo del banco hasta que le das al ✓.</div></div>`}
        <div class="field"><label class="check"><input type="checkbox" name="activo" ${truthy(st.activo) ? 'checked' : ''}> Activa</label></div>
        <div class="actions">${r ? '<button type="button" class="btn danger" data-del>Borrar</button>' : ''}<button type="button" class="btn" data-cancel>Cancelar</button><button class="btn primary" type="submit">Guardar</button></div>
      </form>`;
    const form = $('form', m);
    const sync = () => { const f = form.elements; Object.assign(st, { nombre: f.nombre.value, importe: f.importe.value, dia: f.dia.value, desde: f.desde.value, hasta: f.hasta.value, activo: f.activo.checked ? 1 : 0, haber: f.haber.value, debe: f.debe.value, modo: f.modo ? f.modo.value : '' }); };
    bindPickers(m);
    form.elements.debe.addEventListener('change', () => { if (!form.elements.nombre.value.trim()) form.elements.nombre.value = L.nombre(form.elements.debe.value); });
    $$('[data-tipo]', m).forEach((b) => { b.onclick = () => { sync(); st.tipo = b.dataset.tipo; draw(m); }; });
    $('[data-cancel]', m).onclick = closeModal;
    $('[data-del]', m)?.addEventListener('click', async () => { if (!confirm('¿Borrar esta automatización? Lo ya apuntado se queda.')) return; try { await updateRows('Recurrentes', [{ ...r, activo: 0, nombre: `${r.nombre} (borrada)` }]); closeModal(); render(); } catch (e) { fail(e); } });
    form.onsubmit = async (e) => {
      e.preventDefault(); sync();
      if (!st.nombre.trim() || !num(st.importe) || !st.haber || !st.debe || !st.desde) { toast('Rellena nombre, importe, las dos cuentas y desde cuándo'); return; }
      if (st.haber === st.debe) { toast('Las dos cuentas no pueden ser la misma'); return; }
      const row = { ...(r || { id: uid() }), nombre: st.nombre.trim(), importe: round2(num(st.importe)), dia: Math.min(31, Math.max(1, Math.round(num(st.dia)) || 1)), haber: st.haber, debe: st.debe, clase: T.clase, desde: st.desde, hasta: st.hasta, activo: st.activo, modo: st.tipo === 'traspaso' ? '' : (st.modo || '') };
      const btn = $('button[type=submit]', form); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
      try {
        if (row.modo === 'confirmar') await asegurarCuentas(CTA.cobrar, CTA.pagar);
        if (r) await S.store.update('Recurrentes', [row]); else await S.store.add('Recurrentes', [row]);
        await reload({ automations: true }); closeModal(); render(); if (S.autoMsg) toast(S.autoMsg, 4000);
      } catch (err) { btn.disabled = false; btn.textContent = 'Guardar'; fail(err); }
    };
  };
  openModal('', draw);
}
function editActivo(id) {
  const L = S.libro; const a = (L.db.Activos || []).find((x) => String(x.id) === String(id));
  const fields = [
    { key: 'nombre', label: 'Nombre', required: true },
    { key: 'cuenta', label: 'Tipo de bien', type: 'account', filter: (c) => kindOf(c) === 'bien', createKind: 'bien', required: true },
    { key: 'fecha_alta', label: 'Fecha de compra', type: 'date', required: true },
    { key: 'valor', label: 'Valor de compra €', type: 'number', required: true },
    { key: 'vida_meses', label: 'Vida útil (meses)', type: 'number', hint: '36 = 3 años. Déjalo vacío o a 0 si no quieres amortizarlo.' },
    { key: 'residual', label: 'Valor residual €', type: 'number' },
    { key: 'activo', label: 'Amortizando', type: 'checkbox' },
  ];
  formModal({
    title: a ? 'Editar activo' : 'Nuevo activo', fields, values: a ? { ...a, fecha_alta: normDate(a.fecha_alta) } : { fecha_alta: todayISO(), vida_meses: 36, residual: 0, activo: 1, cuenta: '218' },
    extra: a ? '' : '<p class="hint">Esto solo programa la amortización. La compra en sí apúntala con «Compra de activo» (o márcalo allí directamente).</p>',
    onSave: async (d) => { const row = { ...(a || { id: uid() }), ...d }; if (a) await S.store.update('Activos', [row]); else await S.store.add('Activos', [row]); await reload({ automations: true }); },
    onDelete: a ? async () => updateRows('Activos', [{ ...a, activo: 0 }]) : null,
  });
}
function editPrestamo(id) {
  const L = S.libro; const p = (L.db.Prestamos || []).find((x) => String(x.id) === String(id));
  const fields = [
    { key: 'nombre', label: 'Nombre', required: true },
    { key: 'capital', label: 'Capital prestado €', type: 'number', required: true },
    { key: 'interes_anual', label: 'Interés anual %', type: 'number', required: true },
    { key: 'plazo_meses', label: 'Plazo (meses)', type: 'number', required: true, hint: '360 = 30 años' },
    { key: 'primera_cuota', label: 'Fecha de la primera cuota', type: 'date', required: true },
    { key: 'cuenta_banco', label: 'Se paga desde', type: 'account', filter: isMoney, required: true },
    { key: 'cuenta_pasivo', label: 'Deuda', type: 'account', filter: (c) => kindOf(c) === 'deuda', createKind: 'deuda', required: true },
    { key: 'cuenta_interes', label: 'Los intereses van a', type: 'account', filter: (c) => c.tipo === 'gasto', required: true },
    { key: 'participacion', label: 'Tu parte %', type: 'number', hint: 'Si la hipoteca es a medias con otra persona, pon 50. Se apuntará solo tu parte de cada cuota.' },
    { key: 'activo', label: 'Generar cuotas automáticamente', type: 'checkbox' },
  ];
  const cuadro = p ? cuadroPrestamo(p) : []; const fp = p ? participacion(p) : 1;
  const extra = p ? `<details class="card" style="margin-bottom:12px"><summary>Ver cuadro de amortización (${cuadro.length} cuotas)</summary><div class="tablewrap" style="margin-top:8px;max-height:280px;overflow:auto"><table class="rep"><tr><th>#</th><th>Fecha</th><th>Cuota</th>${fp < 1 ? '<th>Tu parte</th>' : ''}<th>Intereses</th><th>Capital</th><th>Pendiente</th></tr>${cuadro.map((q) => `<tr><td>${q.n}</td><td class="n">${q.fecha}</td><td class="n">${fmt(q.cuota)}</td>${fp < 1 ? `<td class="n">${fmt(q.cuota * fp)}</td>` : ''}<td class="n">${fmt(q.intereses * fp)}</td><td class="n">${fmt(q.capital * fp)}</td><td class="n">${fmt(q.pendiente * fp, 0)}</td></tr>`).join('')}</table></div></details>`
    : '<p class="hint">Pon el capital, interés y plazo de la hipoteca completa: Financito calcula tu parte. La deuda en sí métela en «Saldos iniciales» (tu parte de lo pendiente) o con un asiento libre el día que la firmes.</p>';
  formModal({
    title: p ? 'Editar préstamo' : 'Nueva hipoteca o préstamo', fields, extra,
    values: p ? { ...p, primera_cuota: normDate(p.primera_cuota), participacion: p.participacion || 100 } : { nombre: 'Hipoteca', cuenta_pasivo: '170', cuenta_interes: '662', activo: 1, participacion: 100, cuenta_banco: L.principal || L.cuentas.find(isTes)?.codigo },
    onSave: async (d) => { const row = { ...(p || { id: uid() }), ...d }; if (p) await S.store.update('Prestamos', [row]); else await S.store.add('Prestamos', [row]); await reload({ automations: true }); },
    onDelete: p ? async () => updateRows('Prestamos', [{ ...p, activo: 0 }]) : null,
  });
}
const KIND_DEF = {
  dinero: { tipo: 'activo', grupo: 'Tesorería', titulo: 'Nuevo banco o inversión' },
  bien: { tipo: 'activo', grupo: 'Inmovilizado', titulo: 'Nuevo bien' },
  deuda: { tipo: 'pasivo', grupo: 'Deudas', titulo: 'Nueva deuda' },
  gasto: { tipo: 'gasto', grupo: 'Gastos variables', titulo: 'Nueva categoría de gasto' },
  ingreso: { tipo: 'ingreso', grupo: 'Ingresos', titulo: 'Nuevo tipo de ingreso' },
};
function editCuenta(code, kind) {
  const L = S.libro; const c = L.cuentas.find((x) => x.codigo === code);
  const k = c ? kindOf(c) : kind;
  const fields = [{ key: 'nombre', label: 'Nombre', required: true }];
  if (k === 'dinero') fields.push({ key: 'grupo', label: 'Tipo', type: 'select', options: [['Tesorería', 'Banco o efectivo'], ['Inversiones', 'Inversión (Trade Republic, MyInvestor, fondos…)']], hint: 'Lo que traspases a una cuenta de inversión cuenta como «invertido» en Inicio, PyG, Gráficos y el reporte.' });
  if (k === 'gasto') fields.push({ key: 'grupo', label: 'Grupo', type: 'select', options: [...new Set(['Gastos variables', 'Gastos fijos', ...L.cuentas.filter((x) => x.tipo === 'gasto').map((x) => x.grupo)])].map((g) => [g, g]) });
  if (['dinero', 'bien', 'deuda'].includes(k)) fields.push({ key: 'notas', label: 'Nota (opcional)', type: 'textarea', hint: 'Para acordarte de algo de esta cuenta. Ej.: «9.000 € son colchón al 5 % hasta nov. 2027». Sale debajo del nombre en Inicio, Ajustes y el cierre de saldos.' });
  fields.push({ key: 'activa', label: 'Visible en los formularios', type: 'checkbox' });
  const extra = c ? `<p class="hint">Código contable: ${esc(c.codigo)} · ${esc(c.tipo)}</p>` : '';
  formModal({
    title: c ? c.nombre : KIND_DEF[k]?.titulo || 'Nueva cuenta', fields, extra,
    values: c || { activa: 1, grupo: KIND_DEF[k]?.grupo },
    onSave: async (d) => {
      if (c) { await updateRows('Cuentas', [{ ...c, ...d, _row: c._row }]); return; }
      const def = KIND_DEF[k] || KIND_DEF.gasto;
      const codigo = d.grupo === 'Inversiones' ? nextInv(L) : nextCode(L.cuentas, k);
      await addRows('Cuentas', [{ codigo, nombre: d.nombre, tipo: def.tipo, grupo: d.grupo || def.grupo, orden: L.cuentas.length + 1, activa: 1 }]);
    },
  });
}
const nextInv = (L) => { for (let n = 541; n < 550; n++) if (!L.byCode[String(n)]) return String(n); return nextCode(L.cuentas, 'dinero'); };

function apertura() {
  const L = S.libro;
  const ORD = ['dinero', 'bien', 'deuda'];
  const accs = L.cuentas.filter((c) => ORD.includes(kindOf(c)) && c.activa !== 0).sort((a, b) => ORD.indexOf(kindOf(a)) - ORD.indexOf(kindOf(b)));
  const groups = {}; accs.forEach((c) => (groups[KIND_LABEL[kindOf(c)]] ??= []).push(c));
  const fechaDef = L.inicio || todayISO();
  openModal(`<h2>Saldos iniciales</h2><form novalidate>
    <div class="field"><label class="lbl">¿Desde qué día empiezas a llevar las cuentas?</label><input type="date" name="fecha" value="${fechaDef}"><div class="hint">Puede ser hoy o el 1 de enero. Los movimientos anteriores seguirán contando para las estadísticas de gasto, pero no para los saldos.</div></div>
    <p class="small muted">Escribe cuánto tenías ese día en cada sitio. Deja en blanco lo que esté a cero.</p>
    ${Object.entries(groups).map(([g, list]) => `<h3>${esc(g)}</h3>${list.map((c) => `<div class="row" style="margin-bottom:8px"><label class="grow" for="ap_${c.codigo}">${esc(c.nombre)}${kindOf(c) === 'deuda' ? ' <span class="muted small">(lo que queda por pagar)</span>' : ''}</label><input id="ap_${c.codigo}" name="${c.codigo}" type="text" inputmode="decimal" style="width:130px;text-align:right" placeholder="0,00"></div>`).join('')}`).join('')}
    <div class="actions"><button type="button" class="btn" data-cancel>Cancelar</button><button class="btn primary" type="submit">Guardar saldos</button></div></form>`, (m) => {
    $('[data-cancel]', m).onclick = closeModal;
    $('form', m).onsubmit = async (e) => {
      e.preventDefault(); const f = e.target; const fecha = f.fecha.value || todayISO(); const asiento = uid();
      const rows = [];
      for (const c of accs) {
        const v = round2(num(f.querySelector(`[name="${c.codigo}"]`).value)); if (!v) continue;
        const [debe, haber] = c.tipo === 'pasivo' ? (v > 0 ? ['100', c.codigo] : [c.codigo, '100']) : (v > 0 ? [c.codigo, '100'] : ['100', c.codigo]);
        rows.push(newEntry({ asiento, fecha, concepto: `Saldo inicial ${c.nombre}`, debe, haber, importe: Math.abs(v), clase: 'apertura', origen: 'apertura' }));
      }
      if (!rows.length) { toast('No has puesto ningún saldo'); return; }
      try {
        await S.store.add('Diario', rows);
        if (!L.inicio || fecha < L.inicio) await setConfig('inicio', fecha);
        await reload(); closeModal(); toast(`Saldos guardados (${rows.length} cuentas)`); render();
      } catch (err) { fail(err); }
    };
  });
}

// el JSON de Ajustes pasa por la misma pantalla de revisión que el asistente con Claude
async function importar(e) {
  const file = e.target.files[0]; if (!file) return;
  try { abrirImportar('claude', { autoText: await file.text() }); } catch (err) { fail(err); } finally { e.target.value = ''; }
}
function exportar() { return copiaSeguridad('json'); }
// Copia de seguridad: JSON (para restaurar), Excel (una pestaña por tabla) o un duplicado de la hoja en tu Drive
async function copiaSeguridad(tipo) {
  const db = structuredClone(S.libro.db); Object.values(db).forEach((t) => t.forEach?.((o) => delete o._row));
  if (tipo !== 'drive') db.Config = (db.Config || []).filter((c) => c.clave !== 'ia_clave'); // la clave de la API no sale en los archivos que te descargas
  const fecha = todayISO(); const bajar = (blob, nombre) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  try {
    if (tipo === 'json') bajar(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }), `financito-copia-${fecha}.json`);
    if (tipo === 'xlsx') {
      toast('Preparando el Excel…'); const XLSX = await loadXLSX(); const wb = XLSX.utils.book_new();
      for (const [t, cols] of Object.entries(TABLES)) {
        const filas = (db[t] || []).map((o) => cols.map((k) => { const v = o[k]; return k === 'importe' || k === 'valor' || k === 'capital' || k === 'saldo' ? (v === '' || v === undefined ? '' : num(v)) : v ?? ''; }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([cols, ...filas]), t);
      }
      bajar(new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `financito-copia-${fecha}.xlsx`);
    }
    if (tipo === 'drive') {
      toast('Haciendo la copia en tu Drive…');
      const f = await S.store.copiaDrive(`Financito · copia de seguridad ${fecha}`);
      toast('✓ Copia guardada en tu Google Drive');
      if (f?.webViewLink && confirm('Copia guardada en tu Google Drive. ¿Abrirla?')) open(f.webViewLink, '_blank', 'noopener');
    }
    if (S.store.kind !== 'prueba') { await setConfig('ultima_copia', fecha); await reload(); if (location.hash.startsWith('#/ajustes')) viewAjustes(); }
  } catch (e) { fail(e); }
}

// ---------------- service worker ----------------
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadSW = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => {
    r.update();
    // si dejas la app abierta días, también mira si hay versión nueva al volver a ella y cada hora
    const mirar = () => r.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden) mirar(); }); setInterval(mirar, 3600e3);
  }).catch(() => {});
  // cuando se instala una versión nueva de la app, recarga una vez para usarla
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadSW && !reloaded) { reloaded = true; location.reload(); } });
}

initCalc({ S, $, $$, esc, view, toast, formModal, reload, fail, ia: { iaClave, iaModelo, configIA, costeTxt, preverGastos } });
initAyuda({ S, $, $$, esc, view });
initIA({ S, $, $$, esc, view, fmt, formModal, setConfig, reload, closeModal, toast });
initImport({
  S, $, $$, esc, toast, fail, view, render, reload, setConfig, openPicker, emojiFor, newEntry, entrarPrueba,
  isGasto, isIngreso, isMoney, isPayer, isUsable: (c) => !!c && c.activa !== 0 && c.activa !== '0',
  shortDate: (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: iso.slice(0, 4) === todayISO().slice(0, 4) ? undefined : '2-digit' }),
});
boot();
