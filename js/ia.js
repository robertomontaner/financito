// Asistente con IA (ruta #/ia). Sin servidor: la llamada sale del navegador a la API de Anthropic con la clave del usuario,
// guardada en su hoja privada (Config `ia_clave`), nunca en el repositorio.
// La IA no hace cuentas con datos en bruto: pide lo que necesita con «herramientas» y Financito lo calcula (funciones puras de abajo).
import { round2, num, todayISO, ym, kindOf, esAj, AJ_REV, truthy } from './model.js';

let C = null;
export function initIA(ctx) { C = ctx; }

export const IA_MODELOS = [['claude-haiku-5-5', 'Haiku (rápido y barato)'], ['claude-sonnet-5-5', 'Sonnet (más fino, más caro)']];
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const okFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

// =====================================================================
// 1. Herramientas: lo que la IA puede preguntarle a Financito (puras, con pruebas)
// =====================================================================
// ingresos, gastos y ahorro de un periodo, por bloque y por categoría; opcionalmente mes a mes. Sin revalorizaciones ni descuadres (van aparte).
export function totales(L, { desde, hasta, por_mes = false } = {}) {
  if (!okFecha(desde) || !okFecha(hasta)) return { error: 'Fechas en formato AAAA-MM-DD' };
  const vacio = () => ({ ingresos: 0, gastos: 0, bloques: {}, cat: {}, fuentes: {}, aparteInv: 0, aparteDesc: 0 });
  const tot = vacio(); const meses = {};
  for (const r of L.activeRows) {
    if (r.fecha < desde || r.fecha > hasta) continue;
    const m = ym(r.fecha); const cubos = por_mes ? [tot, (meses[m] ??= vacio())] : [tot];
    for (const [code, side] of [[r.debe, 'd'], [r.haber, 'h']]) {
      if (esAj(code)) { const v = (side === 'h' ? 1 : -1) * r.importe; for (const b of cubos) b[AJ_REV.has(code) ? 'aparteInv' : 'aparteDesc'] += v; continue; }
      const t = L.tipo(code);
      if (t === 'ingreso') { const v = side === 'h' ? r.importe : -r.importe; for (const b of cubos) { b.ingresos += v; b.fuentes[code] = (b.fuentes[code] || 0) + v; } }
      if (t === 'gasto') { const v = side === 'd' ? r.importe : -r.importe; const blq = L.bloque(code, r.clase === 'imprevisto'); for (const b of cubos) { b.gastos += v; b.bloques[blq] = (b.bloques[blq] || 0) + v; b.cat[code] = (b.cat[code] || 0) + v; } }
    }
  }
  const lista = (o) => Object.entries(o).map(([c, v]) => ({ cuenta: L.nombre(c), total: round2(v) })).filter((x) => Math.abs(x.total) > 0.004).sort((a, b) => b.total - a.total);
  const fin = (b, detalle) => ({ ingresos: round2(b.ingresos), gastos: round2(b.gastos), ahorro: round2(b.ingresos - b.gastos),
    gastos_por_bloque: Object.fromEntries(Object.entries(b.bloques).map(([k, v]) => [k, round2(v)])),
    ...(detalle ? { gastos_por_categoria: lista(b.cat), ingresos_por_fuente: lista(b.fuentes) } : {}),
    aparte_variacion_inversiones: round2(b.aparteInv), aparte_descuadres: round2(b.aparteDesc) });
  const dias = Math.round((Date.parse(hasta) - Date.parse(desde)) / 864e5) + 1;
  return { desde, hasta, dias, ...fin(tot, true), invertido_dinero_nuevo: round2(L.invertido(ym(desde), ym(hasta))), nota_invertido: 'por meses completos',
    ...(por_mes ? { por_mes: Object.fromEntries(Object.keys(meses).sort().map((m) => [m, fin(meses[m], false)])) } : {}) };
}

// busca movimientos por texto, cuenta, fechas y tipo; devuelve cuántos, cuánto suman, el reparto por mes y una muestra
export function movimientos(L, { texto = '', cuenta = '', desde = '', hasta = '', tipo = '', limite = 30 } = {}) {
  const q = norm(texto).split(/\s+/).filter(Boolean); const cta = norm(cuenta);
  const codes = cta ? new Set(L.cuentas.filter((c) => String(c.codigo) === cuenta || norm(c.nombre).includes(cta)).map((c) => c.codigo)) : null;
  if (codes && !codes.size) return { error: `No hay ninguna cuenta que se llame «${cuenta}»` };
  const clase = (r) => { const d = L.tipo(r.debe); const h = L.tipo(r.haber); return d === 'gasto' || h === 'gasto' ? 'gasto' : d === 'ingreso' || h === 'ingreso' ? 'ingreso' : 'traspaso'; };
  const hit = L.activeRows.filter((r) => {
    if ((desde && r.fecha < desde) || (hasta && r.fecha > hasta)) return false;
    if (codes && !codes.has(r.debe) && !codes.has(r.haber)) return false;
    if (tipo && clase(r) !== tipo) return false;
    if (q.length) { const t = norm(`${r.concepto} ${r.notas || ''}`); if (!q.every((w) => t.includes(w))) return false; }
    return true;
  }).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const porMes = {}; let total = 0;
  for (const r of hit) { const m = ym(r.fecha); (porMes[m] ??= { n: 0, total: 0 }); porMes[m].n++; porMes[m].total = round2(porMes[m].total + r.importe); total += r.importe; }
  const lim = Math.max(1, Math.min(150, Number(limite) || 30));
  return { n: hit.length, total: round2(total), primera_fecha: hit.at(-1)?.fecha || null, ultima_fecha: hit[0]?.fecha || null, por_mes: porMes,
    muestra: hit.slice(0, lim).map((r) => ({ fecha: r.fecha, concepto: r.concepto, importe: r.importe, debe: L.nombre(r.debe), haber: L.nombre(r.haber), tipo: clase(r), ...(r.clase === 'imprevisto' ? { imprevisto: true } : {}) })),
    ...(hit.length > lim ? { aviso: `Solo van los ${lim} más recientes; n, total y por_mes cuentan todos.` } : {}) };
}

// saldos de bancos, inversiones, bienes y deudas a una fecha
export function saldos(L, { fecha = todayISO() } = {}) {
  if (!L.inicio) return { error: 'Aún no hay saldos iniciales: solo se conocen ingresos y gastos.' };
  const de = (f) => L.cuentas.filter(f).map((c) => ({ cuenta: c.nombre, saldo: round2(L.balanceToDate(c.codigo, fecha)), ...(c.notas ? { nota: c.notas } : {}) })).filter((x) => Math.abs(x.saldo) > 0.004);
  const bancos = de((c) => kindOf(c) === 'dinero' && !L.isInv(c.codigo)); const inversiones = de((c) => L.isInv(c.codigo));
  const bienes = de((c) => kindOf(c) === 'bien'); const deudas = de((c) => kindOf(c) === 'deuda').map((x) => ({ ...x, saldo: Math.abs(x.saldo) }));
  const s = (a) => round2(a.reduce((t, x) => t + x.saldo, 0));
  return { fecha, saldos_desde: L.inicio, bancos, total_bancos: s(bancos), inversiones, total_inversiones: s(inversiones), bienes, total_bienes: s(bienes), deudas, total_deudas: s(deudas),
    patrimonio_neto_aprox: round2(s(bancos) + s(inversiones) + s(bienes) - s(deudas)) };
}

// foto de hoy: mes en curso, límites y sobres, previsión de caja, salud financiera y pendientes
export function situacion(L, { hoy = todayISO() } = {}) {
  const m = ym(hoy); const real = L.realMes(m); const sa = L.salud(hoy); const pv = L.prevision(hoy);
  const pres = L.presupuesto(m).map((p) => ({ cuenta: p.nombre, es: L.tipo(p.code) === 'gasto' ? 'limite de categoria' : 'dinero para gastar en esa cuenta', asignado: p.asignado, gastado: p.real, queda: p.resto }));
  const pct = (v) => (v === null || v === undefined ? null : Math.round(v * 1000) / 10);
  return { hoy, mes: m, dia_del_mes: Number(hoy.slice(8)), ingresos_mes: round2(real.ing), gastos_mes: round2(real.gas), ahorro_mes: round2(real.ing - real.gas),
    gasto_corriente_mes_sin_imprevistos: L.gastoMes(m).total, limites_y_sobres: pres,
    prevision_fin_de_mes: pv ? { cuenta: pv.nombre, saldo_hoy: pv.saldo, saldo_previsto_fin_de_mes: pv.fin, falta_por_pasar: pv.items.map((i) => ({ que: i.label, importe: i.v, cuando: i.cuando })) } : null,
    salud_ultimos_meses: { meses_completos: sa.meses, ingreso_medio_mes: sa.ingresoMes, gasto_medio_mes: sa.gastoMes, ahorro_medio_mes: round2(sa.ingresoMes - sa.gastoMes), tasa_ahorro_pct: pct(sa.tasaAhorro), colchon_meses: sa.colchon === null ? null : Math.round(sa.colchon * 10) / 10,
      dinero_liquido: sa.liquido, gastos_fijos_sobre_ingresos_pct: pct(sa.fijos), deuda_sobre_activo_pct: pct(sa.deuda), invertido: sa.invertido, patrimonio_neto: sa.patrimonio, variacion_patrimonio: sa.patrimonioVar },
    pendientes_de_confirmar: L.porConfirmar(hoy).length };
}

export const HERRAMIENTAS = [
  { name: 'totales', fn: totales, description: 'Ingresos, gastos y ahorro entre dos fechas, con gastos por bloque (fijos, variables, imprevistos, financieros) y por categoría, e ingresos por fuente. Con por_mes=true añade el desglose mes a mes. Úsala para comparar periodos (una llamada por periodo).',
    input_schema: { type: 'object', properties: { desde: { type: 'string', description: 'AAAA-MM-DD' }, hasta: { type: 'string', description: 'AAAA-MM-DD' }, por_mes: { type: 'boolean' } }, required: ['desde', 'hasta'] } },
  { name: 'movimientos', fn: movimientos, description: 'Busca movimientos concretos. texto: palabras del concepto (p. ej. «aliexpress»). cuenta: nombre o código de una categoría o banco. tipo: gasto, ingreso o traspaso. Devuelve cuántos son, cuánto suman, reparto por mes y los más recientes.',
    input_schema: { type: 'object', properties: { texto: { type: 'string' }, cuenta: { type: 'string' }, desde: { type: 'string' }, hasta: { type: 'string' }, tipo: { type: 'string', enum: ['gasto', 'ingreso', 'traspaso'] }, limite: { type: 'integer' } } } },
  { name: 'saldos', fn: saldos, description: 'Saldo de cada banco, inversión, bien y deuda a una fecha (por defecto hoy) y patrimonio neto.',
    input_schema: { type: 'object', properties: { fecha: { type: 'string', description: 'AAAA-MM-DD' } } } },
  { name: 'situacion', fn: situacion, description: 'Foto de hoy: cómo va el mes en curso, límites por categoría y sobres, previsión de caja a fin de mes, medias de los últimos meses (ahorro, colchón, tasa de ahorro) y patrimonio. Úsala para «¿me lo puedo permitir?» y para explicar el mes.',
    input_schema: { type: 'object', properties: {} } },
];
export function ejecutar(L, nombre, input) {
  const h = HERRAMIENTAS.find((x) => x.name === nombre);
  if (!h) return { error: `No existe la herramienta ${nombre}` };
  try { return h.fn(L, input || {}); } catch (e) { return { error: String(e.message || e) }; }
}

export function sistema(L, hoy = todayISO()) {
  const grupo = (k) => L.cuentas.filter((c) => kindOf(c) === k && !truthy(c.borrado) && !esAj(c.codigo)).map((c) => `${c.nombre}${c.activa === 0 || c.activa === '0' ? ' (cerrada)' : ''}`).join(', ');
  return `Eres el asistente de Financito, la app de contabilidad personal de este usuario. Hablas en castellano de España, de tú, cercano y directo.

Hoy es ${hoy}. ${L.inicio ? `Los saldos se llevan desde ${L.inicio}; de antes solo hay ingresos y gastos.` : ''} El primer mes con datos es ${L.firstMonth}.

REGLAS
- Los números salen SIEMPRE de las herramientas. No sumes de memoria ni inventes cifras; si te falta un dato, pídelo con una herramienta o di que no lo tienes.
- Calcula tú las fechas de «este trimestre», «últimos 50 días», etc. a partir de hoy. Para comparar periodos, llama a «totales» una vez por periodo. Si un periodo está sin terminar, dilo y compara con cuidado (mismo tramo o media diaria).
- Respuesta corta: primero la conclusión con su cifra, luego 2-5 datos que la sostienen. Importes en euros con formato español (1.234,56 €). Sin tablas; listas breves si ayudan. Di de qué fechas son los datos.
- Cuando opines («¿cuánto debería…?», «¿me lo puedo permitir?»), separa los hechos de tu opinión, da dos o tres perspectivas (sobre o límite de esa categoría, ahorro del mes y medio, colchón, a cuántos días de ahorro equivale) y deja la decisión al usuario. No sermonees.
- No eres asesor financiero ni fiscal: no recomiendes productos de inversión concretos.

CÓMO ESTÁN LOS DATOS
- Gasto e ingreso no incluyen traspasos entre cuentas propias ni lo que se mete a invertir (eso es ahorro que se invierte).
- «Imprevistos» son gastos excepcionales: cuentan como gasto, pero van en su bloque y no en el gasto corriente ni en los límites.
- La subida o bajada de las inversiones y los descuadres del cierre van APARTE: no son ingreso ni gasto.
- Bancos: ${grupo('dinero') || '—'}.
- Categorías de gasto: ${grupo('gasto') || '—'}.
- Fuentes de ingreso: ${grupo('ingreso') || '—'}.
- Bienes: ${grupo('bien') || '—'}. Deudas: ${grupo('deuda') || '—'}.`;
}

// =====================================================================
// 2. Conversación con la API (bucle de herramientas)
// =====================================================================
export async function preguntar({ L, clave, modelo, mensajes, alUsar, fetchFn = fetch, maxVueltas = 8 }) {
  const uso = { entrada: 0, salida: 0 }; const hist = [...mensajes];
  for (let i = 0; i < maxVueltas; i++) {
    const res = await fetchFn('https://api.anthropic.com/v1/messages', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': clave, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: modelo, max_tokens: 1500, system: sistema(L), tools: HERRAMIENTAS.map(({ name, description, input_schema }) => ({ name, description, input_schema })), messages: hist }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `Error ${res.status}`;
      const e = new Error(res.status === 401 ? 'La clave de la API no es válida.' : res.status === 429 ? 'Has llegado al límite de uso de tu clave. Prueba en un rato.' : res.status === 404 ? `El modelo «${modelo}» no existe para tu clave. Cámbialo en ⚙.` : /credit|billing/i.test(msg) ? 'Tu cuenta de la API no tiene saldo.' : `La API ha respondido: ${msg}`);
      e.status = res.status; throw e;
    }
    uso.entrada += data.usage?.input_tokens || 0; uso.salida += data.usage?.output_tokens || 0;
    hist.push({ role: 'assistant', content: data.content });
    const usos = (data.content || []).filter((b) => b.type === 'tool_use');
    if (data.stop_reason !== 'tool_use' || !usos.length) return { texto: (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(), mensajes: hist, uso };
    hist.push({ role: 'user', content: usos.map((u) => { alUsar?.(u.name, u.input); return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(ejecutar(L, u.name, u.input)) }; }) });
  }
  return { texto: 'Me he liado consultando datos. Prueba a preguntarlo de forma más concreta.', mensajes: hist, uso };
}

// =====================================================================
// 3. Pantalla
// =====================================================================
const SUGERENCIAS = ['Explícame cómo va este mes', 'Compara este trimestre con el mismo del año pasado', '¿Cuánto llevo gastado este año y a cuánto sale al mes?', '¿Cómo han sido mis ingresos este año sin contar la nómina?', 'Me quiero comprar algo de 300 €: ¿encaja este mes?'];
const QUE = { totales: (i) => `sumando del ${i.desde} al ${i.hasta}`, movimientos: (i) => `buscando ${i.texto ? `«${i.texto}»` : i.cuenta || 'movimientos'}`, saldos: () => 'mirando saldos', situacion: () => 'mirando cómo va el mes' };
// texto de la IA → HTML sencillo (negritas, listas y párrafos); todo escapado antes
const aHtml = (t) => {
  const esc = C.esc; const out = []; let lista = false;
  for (const ln of String(t).split('\n')) {
    const l = esc(ln).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/^#+\s*(.*)$/, '<strong>$1</strong>');
    const m = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (m) { if (!lista) { out.push('<ul>'); lista = true; } out.push(`<li>${m[1]}</li>`); continue; }
    if (lista) { out.push('</ul>'); lista = false; }
    if (l.trim()) out.push(`<p>${l}</p>`);
  }
  if (lista) out.push('</ul>');
  return out.join('');
};

export function viewIA() {
  const { S, $, $$, esc, view } = C; const L = S.libro;
  const st = (S.ia ??= { chat: [], hist: [], uso: { entrada: 0, salida: 0 }, ocupado: false, estado: '' });
  const clave = () => String(L.config.ia_clave || '').trim(); const modelo = () => String(L.config.ia_modelo || IA_MODELOS[0][0]);
  const pinta = () => {
    view().innerHTML = `<div class="ia">
      <div class="row between" style="gap:8px;margin-bottom:8px"><span class="small muted">${clave() ? `Con tu clave · ${esc((IA_MODELOS.find(([k]) => k === modelo()) || [modelo(), modelo()])[1].split(' ')[0])}` : 'Aún sin clave de la API'}</span>
        <span class="row" style="gap:6px">${st.chat.length ? '<button class="btn sm" id="ianew">Nueva conversación</button>' : ''}<button class="btn sm" id="iacfg" aria-label="Ajustes del asistente">⚙</button></span></div>
      <div class="ia-chat" id="iachat">${st.chat.length ? st.chat.map((m) => `<div class="ia-msg ${m.rol}">${m.rol === 'yo' ? `<p>${esc(m.texto)}</p>` : m.rol === 'error' ? `<p>⚠️ ${esc(m.texto)}</p>` : aHtml(m.texto)}</div>`).join('') : `<div class="ia-vacio"><div class="t">Pregúntame por tus números</div><div class="small muted">Las cuentas las hace Financito; yo las busco, las comparo y te las cuento.</div>
          <div class="ia-sug">${SUGERENCIAS.map((s) => `<button type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`}
        ${st.ocupado ? `<div class="ia-msg ia"><p class="muted">… ${esc(st.estado || 'pensando')}</p></div>` : ''}</div>
      <form class="ia-form" id="iaform"><textarea id="iatxt" rows="2" placeholder="Escribe tu pregunta…" ${st.ocupado ? 'disabled' : ''}></textarea><button class="btn primary" ${st.ocupado ? 'disabled' : ''}>Enviar</button></form>
      <p class="small muted" style="margin-top:6px">Tu pregunta y los datos necesarios para responderla se envían a Anthropic con tu clave. ${st.uso.entrada ? `Esta conversación: ${C.fmt(st.uso.entrada + st.uso.salida, 0)} tokens.` : ''}</p></div>`;
    const chat = $('#iachat'); chat.scrollTop = chat.scrollHeight;
    $('#iacfg').onclick = () => config();
    if ($('#ianew')) $('#ianew').onclick = () => { S.ia = null; viewIA(); };
    $$('[data-sug]').forEach((b) => { b.onclick = () => enviar(b.dataset.sug); });
    $('#iaform').onsubmit = (e) => { e.preventDefault(); enviar($('#iatxt').value); };
    $('#iatxt').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar($('#iatxt').value); } };
  };
  const config = (luego) => C.formModal({
    title: 'Asistente con IA',
    fields: [
      { key: 'ia_clave', label: 'Clave de la API de Anthropic', placeholder: 'sk-ant-…', hint: 'Se guarda en tu hoja privada de Google (pestaña Config), no en el código de la app. Créala en console.anthropic.com, solo para Financito y con un límite de gasto mensual bajo. Déjala vacía para quitarla.' },
      { key: 'ia_modelo', label: 'Modelo', type: 'select', options: IA_MODELOS },
    ],
    values: { ia_clave: clave(), ia_modelo: modelo() }, saveLabel: 'Guardar',
    onSave: async (d) => {
      const k = String(d.ia_clave || '').trim();
      if (k && !/^sk-ant-/.test(k)) throw new Error('Esa clave no parece de Anthropic: empieza por «sk-ant-»');
      if (k !== clave()) await C.setConfig('ia_clave', k);
      if (d.ia_modelo !== modelo()) await C.setConfig('ia_modelo', d.ia_modelo);
      await C.reload(); if (luego && k) luego(); else viewIA();
    },
  });
  const enviar = async (texto) => {
    const t = String(texto || '').trim(); if (!t || st.ocupado) return;
    if (!clave()) { config(() => { viewIA(); S.iaEnviar(t); }); return; } // la pide la primera vez que se va a usar
    st.chat.push({ rol: 'yo', texto: t }); st.ocupado = true; st.estado = ''; pinta();
    try {
      const r = await preguntar({ L: S.libro, clave: clave(), modelo: modelo(), mensajes: [...st.hist, { role: 'user', content: t }],
        alUsar: (n, i) => { st.estado = (QUE[n] || (() => 'consultando'))(i || {}); if (location.hash === '#/ia') pinta(); } });
      st.hist = r.mensajes; st.uso.entrada += r.uso.entrada; st.uso.salida += r.uso.salida; st.chat.push({ rol: 'ia', texto: r.texto || '(sin respuesta)' });
    } catch (e) {
      st.chat.push({ rol: 'error', texto: e.status ? e.message : 'No he podido conectar con la API. Comprueba la conexión.' });
    }
    st.ocupado = false; if (location.hash === '#/ia') pinta();
  };
  S.iaEnviar = enviar;
  pinta();
}
