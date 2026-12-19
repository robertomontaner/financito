// Simulador de mes (pestaña de Calculadoras). A diferencia de las demás, guarda datos: una fila por ítem en la pestaña «Simulador» de la hoja,
// y solo ahí (no toca el Diario ni Config). Las cuentas las hace `simularMes` (calcpuro.js). Los datos reales solo se ofrecen como sugerencia.
import { round2, num, uid, eur, fmt, truthy, ym, addMonths, todayISO } from './model.js';
import { simularMes, simuMensual, SIMU_BLOQUES, SIMU_TIPOS, SIMU_PERIODOS, basePrevision } from './calcpuro.js';

const LS_ESC = 'simu_esc';
const ls = { get: () => { try { return localStorage.getItem(LS_ESC); } catch { return null; } }, set: (v) => { try { localStorage.setItem(LS_ESC, v); } catch { /* sin almacenamiento */ } } };
const pc = (v) => (v === null ? '—' : `${fmt(v * 100, 0)} %`);

// plantilla para empezar: solo nombres habituales, sin importes (los pone cada cual)
const PLANTILLA = {
  ingresos: ['Sueldo'],
  casa: [['Alquiler o hipoteca', 'total'], ['Comida', 'persona'], ['Luz y agua', 'total'], ['Comunidad', 'total'], ['Internet', 'total'], ['IBI', 'total', 'anual'], ['Seguro del hogar', 'total', 'anual']],
  propias: ['Coche', 'Transporte', 'Suscripciones', 'Gimnasio'],
  ahorro: ['Inversión', 'Colchón'],
  variables: ['Ocio', 'Compras', 'Regalos', 'Formación'],
};
const AYUDA = {
  ingresos: 'Lo que entra: sueldo y extras.',
  casa: 'Lo que pones para la casa. Si un gasto es de todos, pon el total y entre cuántos.',
  propias: 'Tus fijos, los que pagas tú solo.',
  ahorro: 'Lo que apartas cada mes antes de gastar.',
  variables: 'Lo que decides mes a mes: ocio, compras, regalos…',
};
const AYUDA_TIPO = { ingreso: 'Cuenta como ingresos.', necesidad: 'Cuenta como gasto fijo.', ahorro: 'Cuenta como ahorro.', personal: 'Cuenta como gasto variable.' };
const ICONO_TIPO = Object.fromEntries(SIMU_TIPOS.map(([k, , ic]) => [k, ic]));
const ORDEN_TIPO = ['ingreso', 'necesidad', 'ahorro', 'personal'];
// Categorías: mientras no se toque ninguna, valen las de partida (no hay filas); al renombrar, borrar o añadir, se guardan todas como filas `_blq`
// (id = clave de la categoría, concepto = nombre, reparto = tipo). Son comunes a todos los escenarios, para poder compararlos.
const DEFECTO = SIMU_BLOQUES.map(([id, nombre, icono, tipo], i) => ({ id, nombre, icono, tipo, orden: i + 1, defecto: true }));
function categorias(C) {
  const rows = filas(C).filter((r) => r.bloque === '_blq');
  const lista = rows.length ? rows.map((r) => ({ id: r.id, nombre: r.concepto, tipo: ORDEN_TIPO.includes(r.reparto) ? r.reparto : 'personal', icono: DEFECTO.find((d) => d.id === r.id)?.icono || ICONO_TIPO[r.reparto] || '🎈', orden: num(r.orden), row: r })) : DEFECTO;
  return [...lista].sort((a, b) => ORDEN_TIPO.indexOf(a.tipo) - ORDEN_TIPO.indexOf(b.tipo) || a.orden - b.orden);
}

const filas = (C) => (C.S.libro.db.Simulador || []).filter((r) => r.id && !truthy(r.borrado));
const escenarios = (C) => filas(C).filter((r) => r.bloque === '_esc').sort((a, b) => num(a.orden) - num(b.orden));
const itemsDe = (C, esc) => filas(C).filter((r) => r.escenario === esc && !String(r.bloque).startsWith('_')).sort((a, b) => num(a.orden) - num(b.orden));
const detalle = (it) => { const p = SIMU_PERIODOS.find(([k]) => k === it.periodicidad) || SIMU_PERIODOS[0]; const n = Math.max(1, Math.round(num(it.personas)) || 1);
  const partes = []; if (it.reparto === 'total' && n > 1) partes.push(`${eur(num(it.cantidad), 0)} entre ${n}`); if (p[0] !== 'mensual') partes.push(`${it.reparto === 'total' && n > 1 ? '' : `${eur(num(it.cantidad), 0)} · `}${p[1].toLowerCase()}`); return partes.join(' · '); };

// sugerencias sacadas de lo apuntado en Financito: no se rellenan solas, se ofrecen al añadir o editar un ítem
function sugerencias(C, tipo) {
  const L = C.S.libro;
  try {
    if (tipo === 'ahorro') return [];
    if (tipo === 'ingreso') {
      const mes = ym(todayISO()); const desde = addMonths(mes, -12) < L.firstMonth ? L.firstMonth : addMonths(mes, -12); const hasta = addMonths(mes, -1);
      if (!desde || hasta < desde) return [];
      const n = (Number(hasta.slice(0, 4)) - Number(desde.slice(0, 4))) * 12 + Number(hasta.slice(5)) - Number(desde.slice(5)) + 1;
      return L.pygCols([{ from: desde, to: hasta }]).ingresos.map((r) => ({ nombre: r.nombre, v: round2(r.values[0] / n) })).filter((x) => x.v >= 1).sort((a, b) => b.v - a.v).slice(0, 6);
    }
    const b = basePrevision(L, { horizonte: 'mes', base: '12m' });
    // en variables, solo categorías variables; en casa y propias, primero las fijas
    const fijo = (c) => c.bloque === 'fijos';
    return b.categorias.filter((c) => c.media_mensual >= 1 && (tipo === 'personal' ? !fijo(c) : true)).map((c) => ({ nombre: c.cuenta || L.nombre(c.codigo), v: round2(c.media_mensual) })).sort((a, b2) => b2.v - a.v).slice(0, 8);
  } catch { return []; }
}

export function viewSimu(C, el) {
  const S = C.S; const escs = escenarios(C); const cats = categorias(C); const catDe = Object.fromEntries(cats.map((c) => [c.id, c]));
  if (!escs.find((e) => e.id === S.simuEsc)) S.simuEsc = escs.find((e) => e.id === ls.get())?.id || escs[0]?.id || null;

  const nuevoEscenario = (copiaDe = null) => C.formModal({
    title: copiaDe ? 'Duplicar escenario' : 'Nuevo escenario', saveLabel: 'Crear',
    fields: [{ key: 'nombre', label: 'Nombre', required: true, placeholder: 'Ahora, Cuando me mude…' },
      ...(copiaDe ? [] : [{ key: 'base', label: 'Empezar con', type: 'select', options: [['plantilla', 'Una plantilla de conceptos habituales (sin importes)'], ['vacio', 'Vacío'], ...escs.map((e) => [`copia:${e.id}`, `Copia de «${e.concepto}»`])] }])],
    values: { nombre: copiaDe ? `${copiaDe.concepto} (copia)` : '', base: 'plantilla' },
    onSave: async (d) => {
      const id = uid(); const base = copiaDe ? `copia:${copiaDe.id}` : d.base; const rows = [{ id, escenario: id, bloque: '_esc', concepto: String(d.nombre).trim(), orden: escs.length + 1 }];
      const nuevo = (bloque, concepto, i, extra = {}) => ({ id: uid(), escenario: id, bloque, concepto, cantidad: 0, reparto: 'persona', personas: 1, periodicidad: 'mensual', orden: i + 1, ...extra });
      if (base === 'plantilla') for (const [bloque, lista] of Object.entries(PLANTILLA).filter(([b]) => catDe[b])) lista.forEach((x, i) => { const [concepto, reparto = 'persona', periodicidad = 'mensual'] = Array.isArray(x) ? x : [x]; rows.push(nuevo(bloque, concepto, i, { reparto, personas: reparto === 'total' ? 2 : 1, periodicidad })); });
      else if (base.startsWith('copia:')) itemsDe(C, base.slice(6)).forEach((it, i) => rows.push(nuevo(it.bloque, it.concepto, i, { cantidad: it.cantidad, reparto: it.reparto, personas: it.personas, periodicidad: it.periodicidad, orden: it.orden })));
      await S.store.add('Simulador', rows); await C.reload(); S.simuEsc = id; ls.set(id);
    },
  });

  if (!escs.length) {
    el.innerHTML = `<div class="card"><h3 style="margin:0 0 6px">Simulador de mes</h3>
      <p class="small muted" style="margin:0 0 10px">Monta un mes «de papel»: lo que entra, lo que pones en casa, tus fijos, lo que apartas y lo que te queda para gastar. Sirve para probar cambios antes de que pasen (una mudanza, otro sueldo, una hipoteca) y compararlos con cómo estás ahora.</p>
      <p class="small muted" style="margin:0 0 12px">Lo que metas aquí se guarda en tu hoja, en una pestaña aparte («Simulador»), y no toca tus movimientos.</p>
      <button class="btn primary" id="simunew">Crear mi primer escenario</button></div>`;
    C.$('#simunew', el).onclick = () => nuevoEscenario();
    return;
  }

  const esc = escs.find((e) => e.id === S.simuEsc); const items = itemsDe(C, esc.id); const r = simularMes(items, cats);
  const barra = (v, cls) => `<span class="sm-bar"><span class="sm-fill ${cls}" style="width:${v === null ? 0 : Math.max(0, Math.min(100, v * 100))}%"></span></span>`;
  const paso = (l, v, p, cls = '') => `<li><span class="grow">${l}</span>${p !== undefined ? `<span class="small muted sm-p">${pc(p)}</span>` : ''}<strong class="${cls}">${v}</strong></li>`;
  const regla = (l, obj, v, cls) => `<div class="sm-regla"><div class="row between small"><span>${l} <span class="muted">· objetivo ${obj} %</span></span><strong>${pc(v)}</strong></div>${barra(v, cls)}</div>`;

  const bloqueHtml = (cat) => { const k = cat.id; const ls2 = r.lineas.filter((it) => it.bloque === k);
    return `<div class="card sm-bloque"><div class="row between" style="gap:8px"><h3 style="margin:0;min-width:0">${cat.icono} ${C.esc(cat.nombre)}</h3><span class="row" style="gap:8px;flex:0 0 auto"><strong>${eur(r.totales[k], 0)}<span class="small muted"> /mes</span></strong><button class="btn sm sm-catbtn" data-cat="${C.esc(k)}" title="Renombrar o borrar esta categoría" aria-label="Editar la categoría ${C.esc(cat.nombre)}">✎</button></span></div>
      <p class="small muted" style="margin:2px 0 6px">${(cat.row ? '' : AYUDA[k]) || AYUDA_TIPO[cat.tipo]}</p>
      <ul class="list sm-items">${ls2.map((it) => `<li class="tap" data-it="${C.esc(it.id)}"><div class="grow"><div class="t">${C.esc(it.concepto || 'Sin nombre')}</div>${detalle(it) ? `<div class="s">${C.esc(detalle(it))}</div>` : ''}</div><span class="amount ${num(it.cantidad) ? '' : 'muted'}">${num(it.cantidad) ? eur(it.mensual, it.mensual % 1 ? 2 : 0) : 'sin importe'}</span></li>`).join('')}</ul>
      <button class="btn sm" data-add="${C.esc(k)}">＋ Añadir</button></div>`; };

  // comparación entre escenarios: los mismos totales, uno por columna
  const todos = escs.map((e) => ({ e, r: simularMes(itemsDe(C, e.id), cats) }));
  const cmp = escs.length > 1 ? `<div class="card"><h3 style="margin:0 0 8px">Comparar escenarios</h3><div class="tablewrap"><table class="rep sm-cmp"><tr><th></th>${todos.map(({ e }) => `<th>${C.esc(e.concepto)}</th>`).join('')}</tr>
      ${cats.map((c) => `<tr><td>${C.esc(c.nombre)}</td>${todos.map(({ r: x }) => `<td class="n">${eur(x.totales[c.id], 0)}</td>`).join('')}</tr>`).join('')}
      <tr class="tot"><td>Te queda</td>${todos.map(({ r: x }) => `<td class="n ${x.resultado < 0 ? 'neg' : 'pos'}">${eur(x.resultado, 0)}</td>`).join('')}</tr>
      <tr class="dim"><td>Ahorro al año</td>${todos.map(({ r: x }) => `<td class="n">${eur(x.ahorroAnual, 0)}</td>`).join('')}</tr></table></div></div>` : '';

  el.innerHTML = `<div class="sm-esc"><select id="simuesc" aria-label="Escenario">${escs.map((e) => `<option value="${C.esc(e.id)}" ${e.id === esc.id ? 'selected' : ''}>${C.esc(e.concepto)}</option>`).join('')}</select>
      <button class="btn sm" id="simudup" title="Duplicar este escenario">⧉ Duplicar</button><button class="btn sm" id="simunew" title="Escenario nuevo">＋</button><button class="btn sm" id="simued" title="Cambiar el nombre o borrar" aria-label="Cambiar el nombre o borrar">✎</button></div>
    <div class="sm-grid"><div class="sm-col">
      <div class="card sm-res"><div class="row between"><h3 style="margin:0">Te queda al mes</h3><strong class="sm-big ${r.resultado < 0 ? 'neg' : 'pos'}">${eur(r.resultado, 0)}</strong></div>
        <ul class="list sm-pasos">${paso('Ingresos', eur(r.ingresos, 0))}${cats.filter((c) => c.tipo === 'necesidad').map((c) => paso(`− ${C.esc(c.nombre)}`, eur(r.totales[c.id], 0), r.pct[c.id])).join('')}${paso('= Tras los fijos', eur(r.netos, 0))}${cats.filter((c) => c.tipo === 'ahorro' || c.tipo === 'personal').map((c) => paso(`− ${C.esc(c.nombre)}`, eur(r.totales[c.id], 0), r.pct[c.id])).join('')}</ul>
        ${r.ingresos > 0 ? `<div class="sm-reglas"><div class="pers-t" style="margin-top:10px">Regla 50 / 30 / 20</div>${regla('Necesidades', 50, r.regla.necesidades, r.regla.necesidades > 0.5 ? 'mal' : '')}${regla('Gasto personal', 30, r.regla.personal, r.regla.personal > 0.3 ? 'mal' : '')}${regla('Ahorro (apartado + lo que queda)', 20, r.regla.ahorro, r.regla.ahorro < 0.2 ? 'mal' : '')}</div>
        <p class="small muted" style="margin:10px 0 0">Ahorrando ${eur(r.ahorroReal, 0)} al mes: ${eur(r.ahorroAnual, 0)} al año, ${eur(r.en10, 0)} en 10 años y ${eur(r.en20, 0)} en 20, sin contar intereses.</p>` : '<p class="small muted" style="margin:10px 0 0">Pon tus ingresos para ver los porcentajes.</p>'}</div>
      ${cmp}</div>
    <div class="sm-col">${cats.map(bloqueHtml).join('')}<button class="btn" id="simucat">＋ Añadir categoría</button></div></div>`;

  C.$('#simuesc', el).onchange = (e) => { S.simuEsc = e.target.value; ls.set(S.simuEsc); viewSimu(C, el); };
  C.$('#simunew', el).onclick = () => nuevoEscenario();
  C.$('#simudup', el).onclick = () => nuevoEscenario(esc);
  C.$('#simued', el).onclick = () => C.formModal({ title: 'Escenario', fields: [{ key: 'nombre', label: 'Nombre', required: true }], values: { nombre: esc.concepto },
    onSave: async (d) => { await S.store.update('Simulador', [{ ...esc, concepto: String(d.nombre).trim() }]); await C.reload(); },
    onDelete: async () => { await S.store.update('Simulador', [esc, ...items].map((x) => ({ ...x, borrado: 1 }))); await C.reload(); S.simuEsc = null; } });

  const editar = (it, bloque) => {
    const nuevo = !it; const k = it?.bloque || bloque; const cat = catDe[k]; const nombreB = cat.nombre; const sug = sugerencias(C, cat.tipo);
    C.formModal({
      title: nuevo ? `Añadir a ${nombreB.toLowerCase()}` : it.concepto || nombreB, saveLabel: nuevo ? 'Añadir' : 'Guardar',
      fields: [{ key: 'concepto', label: 'Concepto', required: true }, { key: 'cantidad', label: 'Cantidad €', type: 'number' },
        { key: 'periodicidad', label: 'Cada cuánto', type: 'select', options: SIMU_PERIODOS.map(([v, l]) => [v, l]) },
        ...(cat.tipo === 'ingreso' || cat.tipo === 'ahorro' ? [] : [{ key: 'reparto', label: 'Esa cantidad es…', type: 'select', options: [['persona', 'Mi parte (lo que pago yo)'], ['total', 'El total, a repartir']] }, { key: 'personas', label: '¿Entre cuántos?', type: 'number', hint: 'Solo cuenta si es el total a repartir.' }])],
      values: { concepto: it?.concepto || '', cantidad: it ? it.cantidad : '', periodicidad: it?.periodicidad || 'mensual', reparto: it?.reparto || (k === 'casa' ? 'total' : 'persona'), personas: it?.personas || 2 },
      extra: `<div class="hint" id="simuprev" style="margin:-2px 0 8px"></div>${sug.length ? `<div class="field"><span class="lbl">Sugerencias de tus datos (media al mes)</span><div class="sm-sug">${sug.map((x, i) => `<button type="button" data-sug="${i}">${C.esc(x.nombre)} · ${eur(x.v, 0)}</button>`).join('')}</div><div class="hint">Toca una para copiar su importe. Son orientativas: aquí decides tú la cifra.</div></div>` : ''}`,
      onSave: async (d) => {
        const row = { ...(it || { id: uid(), escenario: esc.id, bloque: k, orden: items.filter((x) => x.bloque === k).length + 1 }), concepto: String(d.concepto).trim(), cantidad: round2(num(d.cantidad)), periodicidad: d.periodicidad || 'mensual', reparto: d.reparto || 'persona', personas: Math.max(1, Math.round(num(d.personas)) || 1) };
        if (nuevo) await S.store.add('Simulador', [row]); else await S.store.update('Simulador', [row]);
        await C.reload();
      },
      onDelete: nuevo ? undefined : async () => { await S.store.update('Simulador', [{ ...it, borrado: 1 }]); await C.reload(); },
    });
    // dentro del formulario: lo que supone al mes, y las sugerencias
    const m = document.querySelector('#modal-root form'); if (!m) return; const f = m.elements;
    const prev = () => { const v = simuMensual({ cantidad: num(f.cantidad.value), reparto: f.reparto?.value || 'persona', personas: num(f.personas?.value), periodicidad: f.periodicidad.value }); const p = m.querySelector('#simuprev'); if (p) p.textContent = v ? `Para ti, ${eur(v, v % 1 ? 2 : 0)} al mes.` : '';
      const fp = f.personas?.closest('.field'); if (fp) fp.hidden = f.reparto.value !== 'total'; };
    m.addEventListener('input', prev); m.addEventListener('change', prev); prev();
    m.querySelectorAll('[data-sug]').forEach((b) => { b.onclick = () => { const x = sug[Number(b.dataset.sug)]; if (!f.concepto.value.trim()) f.concepto.value = x.nombre; f.cantidad.value = String(x.v).replace('.', ','); f.periodicidad.value = 'mensual'; if (f.reparto) f.reparto.value = 'persona'; prev(); }; });
  };
  C.$$('[data-it]', el).forEach((li) => { li.onclick = () => editar(items.find((x) => String(x.id) === li.dataset.it)); });
  C.$$('[data-add]', el).forEach((b) => { b.onclick = () => editar(null, b.dataset.add); });

  // categorías: renombrar, cambiar de tipo, borrar o añadir. La primera vez se guardan todas (las de partida pasan a ser filas)
  const filasCat = () => cats.filter((c) => !c.row).map((c) => ({ id: c.id, escenario: '', bloque: '_blq', concepto: c.nombre, reparto: c.tipo, orden: c.orden }));
  const editarCat = (cat) => {
    const usos = cat ? filas(C).filter((x) => x.bloque === cat.id).length : 0; const unicoIngreso = cat && cat.tipo === 'ingreso' && cats.filter((c) => c.tipo === 'ingreso').length === 1;
    C.formModal({
      title: cat ? 'Categoría' : 'Nueva categoría', saveLabel: cat ? 'Guardar' : 'Añadir',
      fields: [{ key: 'nombre', label: 'Nombre', required: true, placeholder: 'Proyectos, Viajes, Hijos…' },
        { key: 'tipo', label: 'Tipo', type: 'select', options: SIMU_TIPOS.map(([v, l]) => [v, l]), hint: 'Decide dónde suma. En la regla 50 / 30 / 20, el gasto fijo son las necesidades y el variable, el gasto personal.' }],
      values: { nombre: cat?.nombre || '', tipo: cat?.tipo || 'personal' },
      extra: cat ? `<p class="small muted" style="margin-top:-4px">Las categorías son las mismas en todos tus escenarios.${usos ? ` Esta tiene ${usos} ${usos === 1 ? 'línea' : 'líneas'}; si la borras, se borran con ella.` : ''}</p>` : '',
      onSave: async (d) => {
        const nombre = String(d.nombre).trim(); const tipo = ORDEN_TIPO.includes(d.tipo) ? d.tipo : 'personal';
        if (unicoIngreso && tipo !== 'ingreso') throw new Error('Tiene que quedar al menos una categoría de ingresos.');
        const nuevas = filasCat(); // las de partida que aún no son filas
        if (!cat) nuevas.push({ id: uid(), escenario: '', bloque: '_blq', concepto: nombre, reparto: tipo, orden: Math.max(0, ...cats.map((c) => c.orden)) + 1 });
        else if (cat.row) await S.store.update('Simulador', [{ ...cat.row, concepto: nombre, reparto: tipo }]);
        else { const mia = nuevas.find((x) => x.id === cat.id); mia.concepto = nombre; mia.reparto = tipo; }
        if (nuevas.length) await S.store.add('Simulador', nuevas);
        await C.reload();
      },
      onDelete: !cat || unicoIngreso ? undefined : async () => {
        const nuevas = filasCat().filter((x) => x.id !== cat.id); // si era de partida, basta con no guardarla
        if (nuevas.length) await S.store.add('Simulador', nuevas);
        const fuera = [...(cat.row ? [cat.row] : []), ...filas(C).filter((x) => x.bloque === cat.id)];
        if (fuera.length) await S.store.update('Simulador', fuera.map((x) => ({ ...x, borrado: 1 })));
        await C.reload();
      },
    });
  };
  C.$$('[data-cat]', el).forEach((b) => { b.onclick = () => editarCat(catDe[b.dataset.cat]); });
  C.$('#simucat', el).onclick = () => editarCat(null);
}
