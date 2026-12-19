// Calculadoras (ruta #/calc). No guardan nada en la hoja: solo leen tus datos para rellenar valores de partida.
// La excepción es el Simulador de mes (js/simu.js), que guarda sus ítems en la pestaña «Simulador».
// Lo que escribes se recuerda en este navegador (localStorage `calc`).
import { round2, num, todayISO, ym, eur, fmt, kindOf } from './model.js';
import { basePrevision, HORIZONTES, BASES } from './calcpuro.js';
import { viewSimu } from './simu.js';

let C = null;
export function initCalc(ctx) { C = ctx; }

const LS_KEY = 'calc';
const mem = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; } };
const save = (k, v) => { try { const m = mem(); m[k] = v; localStorage.setItem(LS_KEY, JSON.stringify(m)); } catch { /* sin almacenamiento */ } };
const dias = (a, b) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / 864e5);
const pc = (v, d = 0) => `${fmt(v * 100, d)} %`;

// id, nombre y nombre corto (el corto es el del móvil: las seis caben en dos filas, sin deslizar)
const CALCS = [['simulador', 'Simulador de mes', 'Simulador'], ['permitir', '¿Me lo puedo permitir?', '¿Puedo?'], ['impulso', 'Filtro anti-impulso', 'Anti-impulso'], ['hipoteca', 'Amortizar hipoteca', 'Hipoteca'], ['compuesto', 'Interés compuesto', 'Compuesto'], ['libertad', 'Libertad financiera', 'Libertad'], ['prevision', 'Previsión de gastos', 'Previsión']];

// ---------- piezas de formulario ----------
const inNum = (k, label, v, hint = '') => `<div class="field"><label class="lbl" for="c_${k}">${label}</label><input type="text" inputmode="decimal" id="c_${k}" data-k="${k}" value="${v === '' || v === undefined || v === null ? '' : String(v).replace('.', ',')}" autocomplete="off">${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
const inTxt = (k, label, v) => `<div class="field"><label class="lbl" for="c_${k}">${label}</label><input type="text" id="c_${k}" data-k="${k}" data-txt value="${C.esc(v || '')}" autocomplete="off"></div>`;
const inDate = (k, label, v) => `<div class="field"><label class="lbl" for="c_${k}">${label}</label><input type="date" id="c_${k}" data-k="${k}" data-txt value="${C.esc(v || '')}"></div>`;
const inSel = (k, label, v, opts) => `<div class="field"><label class="lbl" for="c_${k}">${label}</label><select id="c_${k}" data-k="${k}" data-txt>${opts.map(([val, l]) => `<option value="${val}" ${String(v) === String(val) ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
const SN = [['si', 'Sí'], ['no', 'No']]; const E15 = [1, 2, 3, 4, 5].map((n) => [n, String(n)]);
const kpi = (l, v, sub = '', cls = '') => `<div class="kpi"><div class="lbl">${l}</div><div class="val ${cls}">${v}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
const fila = (l, v, cls = '') => `<li><div class="grow">${l}</div><strong class="${cls}">${v}</strong></li>`;

// ---------- 1. ¿Me lo puedo permitir? ----------
function permitir(st) {
  const L = C.S.libro; const hoy = todayISO(); const mes = ym(hoy); const s = L.salud();
  const gastos = L.cuentas.filter((c) => kindOf(c) === 'gasto' && c.activa !== 0 && c.activa !== '0');
  st.cat ??= gastos[0]?.codigo || '';
  const form = `${inNum('importe', '¿Cuánto cuesta? €', st.importe)}${inSel('cat', 'Categoría', st.cat, gastos.map((c) => [c.codigo, C.esc(c.nombre)]))}${inSel('tipo', '¿Cómo lo contarías?', st.tipo || 'corriente', [['corriente', 'Gasto normal del mes'], ['imprevisto', 'Imprevisto (no cuenta en los límites)']])}`;
  const x = num(st.importe);
  if (!(x > 0)) return { form, res: '<p class="muted small">Pon un importe y te digo de dónde saldría y qué cambia.</p>' };
  const P = L.presupuesto(mes).find((p) => p.code === st.cat);
  const { ing: ingMes, gas: gasMes } = L.realMes(mes); // sin revalorizaciones ni descuadres
  const ahorroAntes = ingMes - gasMes; const ahorroDesp = ahorroAntes - x;
  const ahorroMedio = s.ingresoMes - s.gastoMes; // €/mes de media
  const diasAhorro = ahorroMedio > 0 ? x / (ahorroMedio / 30) : null;
  const colAntes = s.colchon; const colDesp = s.liquido !== null && s.gastoMes > 0 ? (s.liquido - x) / s.gastoMes : null;
  let veredicto; let cls;
  const cabeSobre = st.tipo !== 'imprevisto' && P ? P.resto - x >= 0 : null;
  if (ahorroDesp < 0 && (colDesp === null || colDesp < 3)) { veredicto = 'Mejor no este mes: te deja el mes en negativo y el colchón por debajo de 3 meses.'; cls = 'neg'; }
  else if (cabeSobre === false || ahorroDesp < 0) { veredicto = cabeSobre === false ? `Se puede, pero te pasas ${eur(x - Math.max(0, P.resto))} del límite de ${C.esc(P.nombre)} este mes.` : 'Se puede, pero este mes gastarías más de lo que ingresas: saldría de lo ahorrado.'; cls = 'warn'; }
  else { veredicto = 'Sí: cabe en el mes sin tocar el colchón.'; cls = 'pos'; }
  const res = `<div class="banner ${cls === 'neg' ? 'warn' : ''}"><strong>${veredicto}</strong></div>
    <ul class="list">
      ${P && st.tipo !== 'imprevisto' ? fila(`Límite de ${C.esc(P.nombre)} este mes`, `${eur(P.resto)} → ${eur(P.resto - x)}`, P.resto - x < 0 ? 'neg' : '') : fila('Límite de esa categoría', st.tipo === 'imprevisto' ? 'no le afecta (imprevisto)' : 'no tiene límite este mes')}
      ${fila('Ahorro de este mes (ingresos − gastos hasta hoy)', `${eur(ahorroAntes, 0)} → ${eur(ahorroDesp, 0)}`, ahorroDesp < 0 ? 'neg' : '')}
      ${ingMes > 0 ? fila('Tasa de ahorro del mes', `${pc(ahorroAntes / ingMes)} → ${pc(ahorroDesp / ingMes)}`) : ''}
      ${colAntes !== null ? fila('Colchón (bancos y efectivo ÷ gasto medio)', `${fmt(colAntes, 1)} → ${fmt(colDesp, 1)} meses`, colDesp < 3 ? 'neg' : '') : ''}
      ${diasAhorro !== null ? fila('Equivale a', `${fmt(diasAhorro, 0)} días de tu ahorro medio`) : ''}
      ${s.ingresoMes > 0 ? fila('Y a', `${pc(x / s.ingresoMes, 1)} de lo que ingresas en un mes`) : ''}
    </ul>
    <p class="small muted">Con tus datos de hoy: el mes va por ${eur(ingMes, 0)} de ingresos y ${eur(gasMes, 0)} de gastos; tu media de los últimos ${s.meses} meses es ${eur(s.ingresoMes, 0)} y ${eur(s.gastoMes, 0)}. No cuentan los cambios de valor de las inversiones ni los descuadres del cierre. No tiene en cuenta gastos futuros que aún no has apuntado.</p>`;
  return { form, res };
}

// ---------- 2. Filtro anti-compra impulsiva ----------
function impulso(st) {
  const d = { tipo: 'mejora', usosMes: '', anios: '', usos2s: '', frec: 3, necesidad: 3, satisf: 3, sustituye: 'no', sitio: 'si', diasEsp: '', minutos: '', buscabas: 'no', presion: 'no', sinPvp: 'si', efectivo: 'producto', presupuesto: 'si', extrasOk: 'si' };
  for (const [k, v] of Object.entries(d)) st[k] ??= v;
  const form = `<h3>📦 Compra</h3>${inTxt('producto', 'Producto', st.producto)}
    <div class="two">${inNum('precio', 'Precio €', st.precio)}${inSel('tipo', 'Tipo', st.tipo, [['necesidad', 'Necesidad'], ['mejora', 'Mejora'], ['capricho', 'Capricho']])}</div>
    <div class="two">${inNum('extras', 'Costes extra totales €', st.extras, 'Accesorios, consumibles, envío…')}${inNum('reventa', 'Valor de reventa estimado €', st.reventa)}</div>
    <h3>🔁 Uso real</h3>
    <div class="two">${inNum('usosMes', 'Usos previstos al mes', st.usosMes)}${inNum('anios', 'Años que esperas conservarlo', st.anios)}</div>
    ${inNum('usos2s', 'Usos concretos en las próximas 2 semanas', st.usos2s, 'Si no se te ocurre ninguno, mala señal.')}
    <div class="two">${inSel('frec', 'Con cosas parecidas, ¿las usaste? (1 nada · 5 mucho)', st.frec, E15)}${inSel('necesidad', 'Necesidad real (1-5)', st.necesidad, E15)}</div>
    <div class="two">${inSel('satisf', 'Satisfacción esperada (1-5)', st.satisf, E15)}${inSel('sustituye', '¿Sustituye algo que ya tienes y funciona?', st.sustituye, SN)}</div>
    ${inSel('sitio', '¿Tiene un sitio definido en casa?', st.sitio, SN)}
    <h3>🧠 Impulso y decisión</h3>
    <div class="two">${inNum('diasEsp', 'Días que llevas queriéndolo', st.diasEsp, 'Desde que lo viste por primera vez.')}${inNum('minutos', 'Minutos dedicados a comparar', st.minutos)}</div>
    <div class="two">${inSel('buscabas', '¿Ya estabas buscando algo así?', st.buscabas, SN)}${inSel('presion', '¿Hay oferta con prisa o presión?', st.presion, SN)}</div>
    <div class="two">${inSel('sinPvp', '¿Lo comprarías igual sin ver el «antes costaba»?', st.sinPvp, SN)}${inSel('efectivo', 'Si te dieran ese dinero en mano, ¿qué elegirías?', st.efectivo, [['producto', 'El producto'], ['dinero', 'El dinero']])}</div>
    <div class="two">${inSel('presupuesto', '¿Cabe cómodamente en tu presupuesto?', st.presupuesto, SN)}${inSel('extrasOk', '¿Los costes extra son asumibles?', st.extrasOk, SN)}</div>`;
  const precio = num(st.precio);
  if (!(precio > 0)) return { form, res: '<p class="muted small">Rellena al menos el precio. Cuanto más sincero seas, mejor filtra.</p>' };
  const coste = round2(precio + num(st.extras) - num(st.reventa));
  const usos = Math.round(num(st.usosMes) * 12 * num(st.anios)); const porUso = usos > 0 ? coste / usos : null;
  const espera = precio < 50 ? 2 : precio < 150 ? 7 : precio < 500 ? 14 : precio < 1500 ? 30 : 60;
  const comparar = precio < 50 ? 10 : precio < 150 ? 20 : precio < 500 ? 45 : precio < 1500 ? 90 : 180;
  const esperado = st.diasEsp !== '' && st.diasEsp !== undefined ? Math.max(0, Math.round(num(st.diasEsp))) : (st.visto ? Math.max(0, dias(st.visto, todayISO())) : 0); // `visto`: lo guardado con la versión anterior
  const si = (k) => st[k] === 'si';
  // puntuación sobre 100: necesidad y uso (45), haber esperado y comparado (20), señales de decisión propia (20), encaje (15)
  const partes = [
    ['Necesidad real', (Number(st.necesidad) - 1) / 4 * 20, 20], ['Satisfacción esperada', (Number(st.satisf) - 1) / 4 * 10, 10],
    ['Historial de uso con cosas parecidas', (Number(st.frec) - 1) / 4 * 10, 10], ['Usos concretos en 2 semanas', Math.min(1, num(st.usos2s) / 2) * 5, 5],
    ['Has esperado lo recomendado', Math.min(1, esperado / espera) * 15, 15], ['Has comparado lo recomendado', Math.min(1, num(st.minutos) / comparar) * 5, 5],
    ['Ya lo estabas buscando', si('buscabas') ? 5 : 0, 5], ['Sin presión de oferta', si('presion') ? 0 : 5, 5], ['Lo comprarías sin el precio tachado', si('sinPvp') ? 5 : 0, 5], ['Prefieres el producto al dinero', st.efectivo === 'producto' ? 5 : 0, 5],
    ['Cabe en tu presupuesto', si('presupuesto') ? 10 : 0, 10], ['Tiene sitio', si('sitio') ? 5 : 0, 5],
  ];
  let punt = partes.reduce((t, p) => t + p[1], 0);
  const pen = [];
  if (!si('extrasOk')) { punt -= 10; pen.push('los costes extra no son asumibles (−10)'); }
  if (si('sustituye')) { punt -= 5; pen.push('sustituye algo que ya funciona (−5)'); }
  if (st.tipo === 'capricho' && Number(st.necesidad) >= 4) pen.push('dices que es un capricho pero con necesidad alta: revisa cuál de las dos es verdad');
  punt = Math.max(0, Math.min(100, Math.round(punt)));
  const imp = [esperado < espera, si('presion'), !si('buscabas'), !si('sinPvp'), st.efectivo === 'dinero'].filter(Boolean).length;
  const [ver, cls] = punt >= 75 && imp <= 1 ? ['🟢 Compra razonada', 'pos'] : punt >= 55 && imp <= 2 ? [`🟡 Espera${esperado < espera ? ` ${espera - esperado} día${espera - esperado === 1 ? '' : 's'} más` : ''} y vuelve a mirarlo`, 'warn'] : ['🔴 Huele a impulso: déjalo pasar', 'neg'];
  const flojas = partes.filter((p) => p[1] < p[2] * 0.5).sort((a, b) => (b[2] - b[1]) - (a[2] - a[1])).slice(0, 4);
  const s = C.S.libro.salud(); const ahorroDia = (s.ingresoMes - s.gastoMes) / 30;
  const res = `<div class="banner ${cls === 'neg' ? 'warn' : ''}"><strong>${ver} · ${punt}/100</strong></div>
    <div class="kpis g3">${kpi('Puntuación', `${punt}/100`, '', cls)}${kpi('Índice de impulso', `${imp}/5`, 'cuanto más bajo, mejor', imp >= 3 ? 'neg' : '')}${kpi('Coste real', eur(coste), 'precio + extras − reventa')}</div>
    <ul class="list" style="margin-top:10px">
      ${fila('Usos totales previstos', usos ? fmt(usos, 0) : '—')}
      ${fila('Coste por uso', porUso !== null ? eur(porUso) : '—')}
      ${fila('Espera recomendada', `${espera} días (llevas ${esperado})`, esperado < espera ? 'neg' : 'pos')}
      ${fila('Comparación recomendada', `${comparar} min (llevas ${fmt(num(st.minutos), 0)})`, num(st.minutos) < comparar ? 'neg' : 'pos')}
      ${ahorroDia > 0 ? fila('En tu ahorro', `${fmt(Math.max(1, coste / ahorroDia), 0)} día(s) de lo que ahorras de media`) : ''}
    </ul>
    ${flojas.length || pen.length ? `<p class="small"><strong>Lo que más le resta:</strong> ${[...flojas.map((p) => `${p[0].toLowerCase()} (${fmt(p[1], 0)} de ${p[2]})`), ...pen].join(' · ')}.</p>` : ''}
    <p class="small muted">La puntuación pesa necesidad y uso (45), haber esperado y comparado (20), que la decisión sea tuya y no de la oferta (20) y que encaje en presupuesto y casa (15). Es una ayuda para pensar, no una norma.</p>`;
  return { form, res };
}

// ---------- 3. Amortizar hipoteca ----------
const cuotaDe = (cap, iMes, n) => (iMes === 0 ? cap / n : (cap * iMes) / (1 - (1 + iMes) ** -n));
function hipoteca(st) {
  st.rentab ??= 4; st.comision ??= 0;
  const form = `${inNum('capital', 'Capital pendiente €', st.capital, 'Si la hipoteca es compartida, pon el total o tu parte, pero todo con el mismo criterio.')}
    <div class="two">${inNum('interes', 'Interés anual %', st.interes)}${inNum('anios', 'Años que quedan', st.anios)}</div>
    ${inNum('extra', 'Cuánto amortizarías ahora €', st.extra)}${inNum('comision', 'Comisión por amortizar % (si la hay)', st.comision)}
    ${inNum('rentab', 'Rentabilidad anual que crees que sacarías invirtiéndolo %', st.rentab, 'Para comparar amortizar con invertir. Es una suposición tuya, no un dato.')}`;
  const cap = num(st.capital); const n = Math.round(num(st.anios) * 12); const i = num(st.interes) / 100 / 12; const x = num(st.extra);
  if (!(cap > 0) || !(n > 0)) return { form, res: '<p class="muted small">Pon capital, interés y años que quedan.</p>' };
  const cuota = cuotaDe(cap, i, n); const intTot = cuota * n - cap;
  let extraHtml = '';
  if (x > 0 && x < cap) {
    const cap2 = cap - x; const com = x * num(st.comision) / 100;
    const cuotaB = cuotaDe(cap2, i, n); const intB = cuotaB * n - cap2;
    const nC = i === 0 ? Math.ceil(cap2 / cuota) : Math.ceil(-Math.log(1 - (cap2 * i) / cuota) / Math.log(1 + i)); const intC = cuota * nC - cap2;
    const r = num(st.rentab) / 100; const invertido = x * (1 + r) ** (n / 12) - x;
    extraHtml = `<h3>Si amortizas ${eur(x, 0)}</h3>
      <div class="kpis g2">${kpi('Bajando la cuota', `${eur(cuotaB)} /mes`, `${eur(cuota - cuotaB)} menos al mes · ahorras ${eur(intTot - intB - com, 0)} de intereses`)}${kpi('Bajando el plazo', `${fmt(nC / 12, 1)} años`, `${n - nC} cuotas menos · ahorras ${eur(intTot - intC - com, 0)} de intereses`, 'pos')}</div>
      <ul class="list" style="margin-top:10px">${com ? fila('Comisión por amortizar', eur(com)) : ''}
        ${fila(`Si en vez de amortizar lo invirtieras al ${fmt(num(st.rentab), 1)} % durante ${fmt(n / 12, 1)} años`, `ganarías ${eur(invertido, 0)} (antes de impuestos)`)}</ul>
      <p class="small muted">Reducir plazo ahorra más intereses; reducir cuota te da más aire cada mes. Invertir puede rendir más que el interés de la hipoteca, pero no está garantizado y tributa; amortizar es un ahorro seguro. No tiene en cuenta deducciones ni cambios de un tipo variable.</p>`;
  }
  const res = `<div class="kpis g3">${kpi('Cuota', `${eur(cuota)} /mes`)}${kpi('Intereses que quedan', eur(intTot, 0))}${kpi('Total por pagar', eur(cuota * n, 0))}</div>${extraHtml}`;
  return { form, res };
}

// ---------- 4. Interés compuesto ----------
function compuesto(st) {
  const s = C.S.libro.salud();
  st.inicial ??= s.invertido ? Math.round(s.invertido) : ''; st.anios ??= 15; st.rentab ??= 5; st.inflacion ??= 2;
  const form = `${inNum('inicial', 'Lo que tienes invertido hoy €', st.inicial, s.invertido ? 'Relleno con tus cuentas de inversión.' : '')}${inNum('mensual', 'Aportación al mes €', st.mensual)}
    <div class="two">${inNum('rentab', 'Rentabilidad anual %', st.rentab)}${inNum('anios', 'Años', st.anios)}</div>${inNum('inflacion', 'Inflación anual %', st.inflacion, 'Para ver el resultado en euros de hoy.')}`;
  const P = num(st.inicial); const m = num(st.mensual); const n = Math.round(num(st.anios)); const r = num(st.rentab) / 100; const inf = num(st.inflacion) / 100;
  if (!(n > 0) || (!P && !m)) return { form, res: '<p class="muted small">Pon lo que tienes o lo que aportas, y los años.</p>' };
  const rm = (1 + r) ** (1 / 12) - 1; const pts = []; let v = P;
  for (let a = 1; a <= n; a++) { for (let k = 0; k < 12; k++) v = v * (1 + rm) + m; pts.push(v); }
  const aportado = P + m * 12 * n; const real = v / (1 + inf) ** n; const max = pts[pts.length - 1] || 1;
  const hitos = [...new Set([Math.ceil(n / 4), Math.ceil(n / 2), Math.ceil((3 * n) / 4), n])].filter((a) => a >= 1);
  const res = `<div class="kpis g3">${kpi(`En ${n} años`, eur(v, 0), '', 'pos')}${kpi('Habrás aportado', eur(aportado, 0))}${kpi('Lo pone el interés', eur(v - aportado, 0), aportado > 0 ? `${pc((v - aportado) / v)} del total` : '')}</div>
    <div class="cbars">${pts.map((x, k) => `<span title="Año ${k + 1}: ${eur(x, 0)}" style="height:${Math.max(3, (x / max) * 100)}%"><i style="height:${Math.min(100, ((P + m * 12 * (k + 1)) / x) * 100)}%"></i></span>`).join('')}</div>
    <p class="small muted" style="margin-top:4px">Cada barra es un año: lo oscuro es lo que has puesto tú y lo claro, lo que ha crecido.</p>
    <ul class="list">${hitos.map((a) => fila(`Año ${a}`, eur(pts[a - 1], 0))).join('')}${fila(`En euros de hoy (inflación ${fmt(num(st.inflacion), 1)} %)`, eur(real, 0))}</ul>
    <p class="small muted">Supone la misma rentabilidad todos los años, cosa que en la realidad no pasa: sirve para ver el orden de magnitud, no para prometer nada. Sin impuestos ni comisiones.</p>`;
  return { form, res };
}

// ---------- 5. Libertad financiera ----------
function libertad(st) {
  const s = C.S.libro.salud();
  st.gasto ??= s.gastoMes ? Math.round(s.gastoMes * 12) : ''; st.invertido ??= s.invertido ? Math.round(s.invertido) : ''; st.rentab ??= 4; st.retirada ??= 4;
  const form = `${inNum('gasto', 'Lo que gastas al año €', st.gasto, s.gastoMes ? `Relleno con tu media de los últimos ${s.meses} meses.` : '')}${inNum('invertido', 'Lo que tienes invertido €', st.invertido)}${inNum('mensual', 'Lo que inviertes al mes €', st.mensual)}
    <div class="two">${inNum('rentab', 'Rentabilidad anual por encima de la inflación %', st.rentab)}${inNum('retirada', 'Retirada anual %', st.retirada, 'La regla habitual es el 4 %.')}</div>`;
  const g = num(st.gasto); const P = num(st.invertido); const m = num(st.mensual); const r = num(st.rentab) / 100; const w = num(st.retirada) / 100;
  if (!(g > 0) || !(w > 0)) return { form, res: '<p class="muted small">Pon tu gasto anual.</p>' };
  const objetivo = g / w; const rm = (1 + r) ** (1 / 12) - 1; let v = P; let meses = 0;
  while (v < objetivo && meses < 1200 && (m > 0 || rm > 0)) { v = v * (1 + rm) + m; meses++; }
  const llega = v >= objetivo;
  const res = `<div class="kpis g3">${kpi('Necesitas', eur(objetivo, 0), `${fmt(1 / w, 0)} veces tu gasto anual`)}${kpi('Llevas', pc(Math.min(1, P / objetivo)), `${eur(P, 0)} invertidos`)}${kpi('Te faltan', llega && meses ? `${fmt(meses / 12, 1)} años` : P >= objetivo ? '¡ya!' : '—', llega && meses ? `hacia ${new Date().getFullYear() + Math.ceil(meses / 12)}` : '', 'pos')}</div>
    <div class="bar" style="margin:12px 0"><span style="width:${Math.min(100, (P / objetivo) * 100)}%"></span></div>
    <ul class="list">${fila('Hoy, tus inversiones cubrirían', `${eur(P * w / 12, 0)} al mes (${pc(Math.min(9.99, (P * w) / g))} de tu gasto)`)}
      ${m > 0 ? fila('Con 100 € más al mes llegarías', (() => { let v2 = P; let k = 0; while (v2 < objetivo && k < 1200) { v2 = v2 * (1 + rm) + m + 100; k++; } return `${fmt((meses - k) / 12, 1)} años antes`; })()) : ''}
      ${fila('Gastando un 10 % menos, el objetivo baja a', eur(objetivo * 0.9, 0))}</ul>
    <p class="small muted">Todo en euros de hoy (por eso la rentabilidad va «por encima de la inflación»). La regla del 4 % es orientativa y viene de estudios históricos de mercados; no garantiza nada. Sin impuestos.</p>`;
  return { form, res };
}

// ---------- 6. Previsión de gastos (con IA) ----------
// Financito calcula la base (lo gastado por categoría en los meses de referencia y una previsión «por tu media»); la IA, si se le pide, la afina.
let prevIA = null; // { clave, res } de la última previsión pedida a la IA (no se guarda)
const BLQ = { fijos: 'Fijos', variables: 'Del día a día', financieros: 'Financieros', imprevistos: 'Imprevistos' };
function prevision(st) {
  st.horizonte ??= 'mes'; st.base ??= '3m'; st.incluir = Array.isArray(st.incluir) ? st.incluir : []; const mismo = st.base === 'mismo';
  const arg = { horizonte: st.horizonte, base: st.base, incluir_anios: st.incluir };
  const form = `${inSel('horizonte', '¿Qué quieres prever?', st.horizonte, HORIZONTES)}${inSel('base', 'Basándome en…', st.base, BASES)}<div class="field" id="prevanios"></div>
    <p class="small muted" style="margin:0 0 10px">La columna «Te falta» la calcula Financito con tu media. La IA parte de ahí y la ajusta mirando el ritmo de este mes, la tendencia y la época del año. Es una estimación, no un dato.</p>`;
  const b = basePrevision(C.S.libro, arg); const clave = `${st.horizonte}|${st.base}|${st.incluir.join('+')}|${b.hoy}`;
  const ia = prevIA && prevIA.clave === clave ? prevIA.res : null; const cats = ia ? ia.categorias : b.categorias;
  if (!cats.length) return { form, res: '<p class="muted small">Aún no hay gastos apuntados en esos meses para hacer una previsión.</p>' };
  const fecha = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  const grupos = [...new Set(cats.map((c) => c.bloque))];
  const res = `<div class="kpis ${ia ? 'g2' : ''}">${kpi('Te falta por gastar, por tu media', eur(b.total_previsto_por_media, 0), `del ${fecha(b.desde)} al ${fecha(b.hasta)}`)}${ia ? kpi('Según la IA', eur(ia.total_ia, 0), 'estimación', 'pos') : ''}</div>
    ${ia && ia.comentario ? `<div class="banner" style="margin-top:10px">✨ ${C.esc(ia.comentario)}</div>` : ''}
    <div class="tablewrap" style="margin-top:10px"><table class="rep prev-t"><tr><th>Categoría</th><th>${mismo ? 'Otros años' : 'Media'}</th><th>Llevas</th><th>Te falta</th>${ia ? '<th>IA</th>' : ''}</tr>
      ${grupos.map((g) => `<tr class="dim"><td colspan="${ia ? 5 : 4}">${BLQ[g] || g}</td></tr>${cats.filter((c) => c.bloque === g).map((c) => `<tr><td>${C.esc(c.cuenta)}${ia && c.motivo ? `<div class="small muted">${C.esc(c.motivo)}</div>` : ''}</td><td class="n">${fmt(c.media_mensual, 0)}</td><td class="n">${fmt(c.gastado_este_mes, 0)}</td><td class="n">${c.bloque === 'fijos' && c.previsto_por_media < 0.5 && c.gastado_este_mes > 0.5 ? '<span class="small muted">ya pagado</span>' : fmt(c.previsto_por_media, 0)}</td>${ia ? `<td class="n"><strong>${c.previsto_ia === null ? '—' : fmt(c.previsto_ia, 0)}</strong></td>` : ''}</tr>`).join('')}`).join('')}
    </table></div>
    <button class="btn primary block" id="previa" type="button" style="margin-top:12px">${ia ? '✨ Volver a pedir la previsión' : '✨ Pedir la previsión a la IA'}</button>
    <p class="small muted" style="margin-top:8px">Meses de referencia: ${!b.meses_de_referencia.length ? '—' : mismo || st.incluir.length ? b.meses_de_referencia.join(', ') : `${b.meses_de_referencia[0]} a ${b.meses_de_referencia.at(-1)} (${b.meses_de_referencia.length})`}.${mismo ? ' Cada mes se compara con ese mismo mes de otros años.' : st.incluir.length ? ` Cada mes se basa también en ese mismo mes de ${st.incluir.join(', ')}.` : ''}${b.aviso ? ` ${C.esc(b.aviso)}` : ''} «Media» es lo normal en un mes y «Llevas», lo de este. En los fijos, «Te falta» es lo que queda hasta su media del mes; en lo demás, la media por los días que quedan. Sin imprevistos${b.imprevistos_media_mensual > 0 ? ` (de media, ${eur(b.imprevistos_media_mensual, 0)} al mes)` : ''}.${ia ? ` ${ia.usoTxt}` : ''}</p>`;
  return { form, res, clave, base: b };
}
// botón de la IA: se enlaza cada vez que se pinta el resultado
function bindPrevision(st, pintar) {
  // años cuyos mismos meses se tienen en cuenta: uno o varios, se van sumando a la base (o son lo único, con «Solo los mismos meses…»)
  const fa = C.$('#prevanios');
  if (fa) {
    const disp = basePrevision(C.S.libro, { horizonte: st.horizonte, base: st.base }).anios_disponibles;
    fa.hidden = !disp.length;
    fa.innerHTML = `<span class="lbl">${st.base === 'mismo' ? '¿De qué años?' : 'También basarme en los mismos meses de…'}</span><div class="prev-anios">${disp.map((y) => `<button type="button" data-anio="${y}" class="${st.incluir.includes(y) ? 'on' : ''}" aria-pressed="${st.incluir.includes(y)}">${y}</button>`).join('')}</div>
      <div class="hint">${st.base === 'mismo' ? (st.incluir.length ? 'Solo cuentan esos años.' : 'Sin marcar ninguno, miro los 3 últimos.') : (st.incluir.length ? 'Cuentan junto con lo de arriba: todo entra en la misma media.' : 'Opcional. Toca uno o varios años para tener en cuenta cómo fue este mismo mes entonces.')}</div>`;
    C.$$('[data-anio]', fa).forEach((x) => { x.onclick = () => { const y = Number(x.dataset.anio); st.incluir = st.incluir.includes(y) ? st.incluir.filter((v) => v !== y) : [...st.incluir, y].sort(); save('prevision', st); pintar(true); }; });
  }
  const bt = C.$('#previa'); if (!bt) return;
  bt.onclick = async () => {
    const ia = C.ia; if (!ia.iaClave()) { ia.configIA(() => { viewCalc(); }); return; }
    const b = basePrevision(C.S.libro, { horizonte: st.horizonte, base: st.base, incluir_anios: st.incluir });
    bt.disabled = true; bt.textContent = '✨ Pensando…';
    try {
      const r = await ia.preverGastos(C.S.libro, b, { clave: ia.iaClave(), modelo: ia.iaModelo() });
      prevIA = { clave: `${st.horizonte}|${st.base}|${st.incluir.join('+')}|${b.hoy}`, res: { ...r, usoTxt: `(${fmt(r.uso.entrada + r.uso.salida, 0)} tokens${ia.costeTxt(ia.iaModelo(), r.uso)})` } };
      pintar(true);
    } catch (e) { bt.disabled = false; bt.textContent = '✨ Reintentar'; C.toast(e.status ? e.message : 'No he podido conectar con la IA.', 4000); }
  };
}

const FN = { permitir, impulso, hipoteca, compuesto, libertad, prevision };
const BIND = { prevision: bindPrevision };

export function viewCalc() {
  const m = mem(); C.S.calc ??= m._tab || 'permitir'; const k = C.S.calc; const st = m[k] || {};
  const tabs = `<div class="calc-tabs siete">${CALCS.map(([id, l, c]) => `<button data-calc="${id}" class="${id === k ? 'on' : ''}" aria-label="${l}"><span class="largo">${l}</span><span class="corto">${c}</span></button>`).join('')}</div>`;
  const bindTabs = () => C.$$('[data-calc]').forEach((b) => { b.onclick = () => { C.S.calc = b.dataset.calc; save('_tab', C.S.calc); viewCalc(); scrollTo(0, 0); }; });
  if (m._tab !== k) save('_tab', k); // también si se llega desde un atajo (el botón de Mes)
  if (k === 'simulador') { C.view().innerHTML = `${tabs}<div id="simu" style="margin-top:12px"></div>`; bindTabs(); viewSimu(C, C.$('#simu')); return; }
  const pintar = (soloRes) => {
    const { form, res } = FN[k](st);
    if (!soloRes) {
      C.view().innerHTML = `${tabs}
        <div class="calc"><div class="card" id="cform">${form}<button class="btn sm" id="creset" type="button">Vaciar</button></div><div class="card" id="cres">${res}</div></div>`;
      bindTabs();
      C.$('#creset').onclick = () => { save(k, {}); viewCalc(); };
      C.$$('#cform [data-k]').forEach((x) => { const h = () => { st[x.dataset.k] = x.value; save(k, st); pintar(true); }; x.addEventListener('input', h); x.addEventListener('change', h); });
    } else C.$('#cres').innerHTML = res;
    BIND[k]?.(st, pintar);
  };
  pintar(false);
}
