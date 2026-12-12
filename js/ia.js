// Asistente con IA (ruta #/ia). Sin servidor: la llamada sale del navegador a la API de Anthropic (Claude) o de OpenAI (GPT) con la clave del usuario;
// el proveedor se deduce de la clave (las de Anthropic empiezan por «sk-ant-»). Por dentro todo habla el formato de Anthropic y `llamar` lo traduce si hace falta. La clave está
// guardada en su hoja privada (Config `ia_clave`), nunca en el repositorio.
// La IA no hace cuentas con datos en bruto: pide lo que necesita con «herramientas» y Financito lo calcula (funciones puras de abajo).
import { dictar } from './voz.js';
import { round2, num, todayISO, ym, kindOf, esAj, AJ_REV, truthy } from './model.js';
import { puedoPermitirmelo, antiImpulso, amortizarHipoteca, interesCompuesto, libertadFinanciera, basePrevision } from './calcpuro.js';

let C = null;
export function initIA(ctx) { C = ctx; }

const MODELO_BASE = { anthropic: 'claude-haiku-5-5', openai: 'gpt-6-luna' };
export const proveedor = (clave) => (/^sk-ant-/.test(String(clave || '')) ? 'anthropic' : 'openai');
export const PROV_NOMBRE = { anthropic: 'Anthropic', openai: 'OpenAI' };
const LS_MODELOS = 'ia_modelos';
// Precios orientativos en dólares por millón de tokens [entrada, salida], por familia (vistos en 12/2026; el precio bueno está en la consola de la API)
const PRECIOS = { haiku: [0.10, 0.50], sonnet: [2, 10], luna: [0.10, 0.50] };
export function costeAprox(modelo, uso) { const p = Object.entries(PRECIOS).find(([k]) => String(modelo).includes(k))?.[1]; return p ? (uso.entrada * p[0] + uso.salida * p[1]) / 1e6 : null; }
// en dólares, como lo enseña el panel de uso del proveedor, para poder comparar (antes iba en céntimos y se leía mal)
const costeTxt = (modelo, uso) => { const c = costeAprox(modelo, uso); return c === null ? '' : ` · unos ${c.toLocaleString('es-ES', { minimumFractionDigits: c < 0.01 ? 4 : 2, maximumFractionDigits: c < 0.01 ? 4 : 2 })} $`; };
const cabeceras = (clave) => (proveedor(clave) === 'openai' ? { 'content-type': 'application/json', authorization: `Bearer ${clave}` }
  : { 'content-type': 'application/json', 'x-api-key': clave, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
const errorApi = (status, msg, modelo) => Object.assign(new Error(status === 401 ? 'La clave de la API no es válida.' : /insufficient_quota|credit|billing/i.test(msg) ? 'Tu cuenta de la API no tiene saldo.' : status === 429 ? 'Has llegado al límite de uso de tu clave. Prueba en un rato.' : status === 404 && modelo ? `El modelo «${modelo}» no existe para tu clave. Cámbialo en los ajustes del asistente.` : `La API ha respondido: ${msg}`), { status });
// modelos que ofrece la clave del usuario, del más nuevo al más viejo (en OpenAI, solo los de texto)
export async function cargarModelos(clave, fetchFn = fetch) {
  const oa = proveedor(clave) === 'openai';
  const res = await fetchFn(oa ? 'https://api.openai.com/v1/models' : 'https://api.anthropic.com/v1/models?limit=100', { headers: cabeceras(clave) }); const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 401 ? 'La clave de la API no es válida.' : `No he podido cargar los modelos (${data?.error?.message || res.status})`);
  const ls = (data.data || []).map((m) => ({ id: m.id, nombre: m.display_name || m.id, creado: oa ? String(m.created || 0).padStart(12, '0') : m.created_at || '' }));
  return (oa ? ls.filter((m) => /^gpt-/.test(m.id) && !/audio|image|realtime|transcribe|tts|embed|search|live|codex/.test(m.id)) : ls).sort((a, b) => String(b.creado).localeCompare(String(a.creado)));
}
// por defecto, el modelo barato más reciente de la lista: Haiku en Anthropic; en OpenAI, «luna» y, si no, un «mini» o «nano»
export function modeloPorDefecto(lista, prov = 'anthropic') {
  const ls = lista || []; const busca = (re) => ls.find((m) => re.test(m.id))?.id;
  // en OpenAI, el «luna» general (sin apellidos como -healthcare), y si no hay, un mini o nano general
  return (prov === 'openai' ? busca(/^gpt-[\d.]+-luna$/i) || busca(/^gpt-[\d.]+-(mini|nano)$/i) || busca(/luna/i) || busca(/mini|nano/i) || ls[0]?.id : busca(/haiku/i)) || MODELO_BASE[prov];
}
const modelosGuardados = () => { try { return JSON.parse(localStorage.getItem(LS_MODELOS) || '[]'); } catch { return []; } };
export const iaClave = () => String(C.S.libro.config.ia_clave || '').trim();
export const iaModelo = () => String(C.S.libro.config.ia_modelo || '') || modeloPorDefecto(modelosGuardados(), proveedor(iaClave()));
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
  // --- calculadoras (js/calcpuro.js): las mismas cuentas que la sección Calculadoras ---
  { name: 'puedo_permitirmelo', fn: (L, i) => puedoPermitirmelo(L, i), description: 'Calculadora «¿me lo puedo permitir?»: qué pasa este mes si compra algo de ese importe (límite de la categoría, ahorro del mes, colchón, a cuántos días de ahorro equivale). Úsala siempre que pregunte si puede comprar o permitirse algo.',
    input_schema: { type: 'object', required: ['importe'], properties: { importe: { type: 'number' }, categoria: { type: 'string', description: 'nombre o código de la categoría de gasto' }, imprevisto: { type: 'boolean', description: 'true si lo contaría como imprevisto' } } } },
  { name: 'filtro_anti_impulso', fn: (L, i) => antiImpulso(L, i), description: 'Calculadora anti-compra impulsiva: puntúa de 0 a 100 si una compra es razonada o un impulso. Necesita el precio y mejora con las respuestas del usuario; lo que no sepas, pregúntaselo antes (en una sola tanda) o déjalo sin poner.',
    input_schema: { type: 'object', required: ['precio'], properties: { precio: { type: 'number' }, tipo: { type: 'string', enum: ['necesidad', 'mejora', 'capricho'] }, extras: { type: 'number', description: 'costes extra en €' }, reventa: { type: 'number' },
      usos_mes: { type: 'number' }, anios: { type: 'number', description: 'años que espera conservarlo' }, usos_2_semanas: { type: 'number' }, frec: { type: 'integer', description: '1-5: cuánto usó cosas parecidas' }, necesidad: { type: 'integer', description: '1-5' }, satisf: { type: 'integer', description: '1-5' },
      dias_esperando: { type: 'number', description: 'días que lleva queriéndolo' }, minutos_comparando: { type: 'number' }, buscabas: { type: 'boolean' }, presion: { type: 'boolean', description: 'hay oferta con prisa' }, sin_precio_tachado: { type: 'boolean', description: 'lo compraría igual sin ver el «antes costaba»' },
      prefiere: { type: 'string', enum: ['producto', 'dinero'] }, sustituye: { type: 'boolean', description: 'sustituye algo que ya tiene y funciona' }, sitio: { type: 'boolean' }, cabe_presupuesto: { type: 'boolean' }, extras_asumibles: { type: 'boolean' } } } },
  { name: 'amortizar_hipoteca', fn: (L, i) => amortizarHipoteca(i), description: 'Calculadora de hipoteca: cuota e intereses que quedan y, si amortiza un importe, qué ahorra bajando cuota o plazo, frente a invertirlo. Pide al usuario el capital pendiente, el interés y los años si no los ha dicho.',
    input_schema: { type: 'object', required: ['capital', 'interes', 'anios'], properties: { capital: { type: 'number' }, interes: { type: 'number', description: '% anual' }, anios: { type: 'number' }, extra: { type: 'number', description: 'lo que amortizaría' }, comision: { type: 'number', description: '%' }, rentabilidad: { type: 'number', description: '% anual supuesto si lo invirtiera' } } } },
  { name: 'interes_compuesto', fn: (L, i) => interesCompuesto(i), description: 'Calculadora de interés compuesto: cuánto tendrá en N años con lo invertido hoy y una aportación mensual.',
    input_schema: { type: 'object', required: ['anios'], properties: { inicial: { type: 'number' }, mensual: { type: 'number' }, rentabilidad: { type: 'number', description: '% anual' }, anios: { type: 'number' }, inflacion: { type: 'number', description: '% anual' } } } },
  { name: 'libertad_financiera', fn: (L, i) => libertadFinanciera(L, i), description: 'Calculadora de libertad financiera (regla del 4 %): cuánto necesita invertido para vivir de ello y cuántos años le faltan. Sin datos, usa su gasto medio y lo que tiene invertido.',
    input_schema: { type: 'object', properties: { gasto_anual: { type: 'number' }, invertido: { type: 'number' }, mensual: { type: 'number', description: 'lo que invierte al mes' }, rentabilidad_real: { type: 'number', description: '% anual por encima de la inflación' }, retirada: { type: 'number', description: '% anual' } } } },
  { name: 'base_prevision_gastos', fn: (L, i) => basePrevision(L, i), description: 'Datos para prever los gastos que faltan: por categoría, lo gastado en los meses de referencia, lo que lleva este mes y una previsión sencilla por su media. horizonte: mes | 3m | anio. base: 3m | anio | 12m | todo | mismo (cada mes se compara con ese mismo mes de los `anios` años anteriores; útil para meses con estacionalidad, como diciembre o agosto). anios: cuántos años atrás mirar con base mismo (por defecto 3). incluir_anios: años concretos (uno o varios) cuyos mismos meses se tienen en cuenta; con las demás bases se suman a los meses de la base, con mismo son los únicos.',
    input_schema: { type: 'object', properties: { horizonte: { type: 'string', enum: ['mes', '3m', 'anio'] }, base: { type: 'string', enum: ['3m', 'anio', '12m', 'todo', 'mismo'] }, anios: { type: 'integer', minimum: 1 }, incluir_anios: { type: 'array', items: { type: 'integer' } } } } },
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
- Tienes las calculadoras de Financito como herramientas. Para «¿me lo puedo permitir?» usa siempre «puedo_permitirmelo». Si además es un capricho o una compra dudosa, puedes pasarla por «filtro_anti_impulso»: antes hazle al usuario, en un solo mensaje y numeradas, las 3 a 5 preguntas que más pesan (cuánto lo necesita de 1 a 5, cuántos días lleva queriéndolo, cuántas veces al mes lo usaría, si hay oferta con prisa, si ya lo estaba buscando) y espera su respuesta. Una sola tanda de preguntas: con lo que conteste, calcula y responde. Si el usuario no quiere preguntas, calcula con lo que haya.
- Para hipoteca, interés compuesto y libertad financiera, pide solo los datos imprescindibles que falten y usa la calculadora; no hagas esas cuentas a mano.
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
const SIN_ESFUERZO = new Set(); // modelos de OpenAI que no aceptan el parámetro reasoning_effort
// Una llamada al modelo. `cuerpo` va en formato Anthropic y la respuesta vuelve en ese formato, sea cual sea el proveedor.
async function llamar({ clave, cuerpo, fetchFn = fetch }) {
  const oa = proveedor(clave) === 'openai';
  const enviar = (c) => fetchFn(oa ? 'https://api.openai.com/v1/chat/completions' : 'https://api.anthropic.com/v1/messages', { method: 'POST', headers: cabeceras(clave), body: JSON.stringify(c) });
  let res; let data;
  if (oa) {
    // Los modelos de OpenAI que «razonan» solo admiten herramientas aquí con reasoning_effort «none»; los que no razonan rechazan ese parámetro.
    // Se prueba primero con él (salvo que ya se sepa que ese modelo no lo quiere) y, si lo rechaza, se repite sin él.
    const c = aOpenAI(cuerpo); const con = !SIN_ESFUERZO.has(cuerpo.model);
    res = await enviar(con ? { ...c, reasoning_effort: 'none' } : c); data = await res.json().catch(() => ({}));
    if (con && res.status === 400 && /reasoning[_ ]effort/i.test(data?.error?.message || '')) { SIN_ESFUERZO.add(cuerpo.model); res = await enviar(c); data = await res.json().catch(() => ({})); }
  } else { res = await enviar(cuerpo); data = await res.json().catch(() => ({})); }
  if (!res.ok) throw errorApi(res.status, data?.error?.message || `Error ${res.status}`, cuerpo.model);
  return oa ? deOpenAI(data) : data;
}
// traducción al formato de OpenAI (Chat Completions) y vuelta
export function aOpenAI(c) {
  const messages = [{ role: 'system', content: c.system }];
  for (const m of c.messages) {
    if (typeof m.content === 'string') { messages.push({ role: m.role, content: m.content }); continue; }
    if (m.role === 'user') { for (const b of m.content) messages.push(b.type === 'tool_result' ? { role: 'tool', tool_call_id: b.tool_use_id, content: b.content } : { role: 'user', content: b.text || '' }); continue; }
    const usos = m.content.filter((b) => b.type === 'tool_use'); const txt = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    messages.push({ role: 'assistant', content: txt || null, ...(usos.length ? { tool_calls: usos.map((u) => ({ id: u.id, type: 'function', function: { name: u.name, arguments: JSON.stringify(u.input || {}) } })) } : {}) });
  }
  return { model: c.model, messages, max_completion_tokens: Math.max(4000, c.max_tokens * 3), // margen: algunos modelos gastan tokens en razonar antes de contestar
    tools: (c.tools || []).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } })),
    ...(c.tool_choice ? { tool_choice: { type: 'function', function: { name: c.tool_choice.name } } } : {}) };
}
export function deOpenAI(d) {
  const m = d.choices?.[0]?.message || {}; const content = [];
  if (m.content) content.push({ type: 'text', text: m.content });
  for (const t of m.tool_calls || []) { let input = {}; try { input = JSON.parse(t.function?.arguments || '{}'); } catch { /* argumentos mal formados: se llama sin ellos */ } content.push({ type: 'tool_use', id: t.id, name: t.function?.name, input }); }
  return { content, stop_reason: (m.tool_calls || []).length ? 'tool_use' : 'end_turn', usage: { input_tokens: d.usage?.prompt_tokens || 0, output_tokens: d.usage?.completion_tokens || 0 } };
}
// una sola llamada que obliga a la IA a contestar rellenando una ficha (herramienta forzada)
async function ficha({ clave, modelo, system, texto, tool, fetchFn, max_tokens = 1200 }) {
  const data = await llamar({ clave, fetchFn, cuerpo: { model: modelo, max_tokens, system, tools: [tool], tool_choice: { type: 'tool', name: tool.name }, messages: [{ role: 'user', content: texto }] } });
  const u = (data.content || []).find((b) => b.type === 'tool_use');
  if (!u) throw Object.assign(new Error('La IA no ha devuelto una respuesta que pueda usar.'), { status: 200 });
  return { input: u.input || {}, uso: { entrada: data.usage?.input_tokens || 0, salida: data.usage?.output_tokens || 0 } };
}
const codigoDe = (L, v, vale) => { const t = String(v ?? '').trim(); if (!t) return ''; const c = L.byCode[t] || L.cuentas.find((x) => norm(x.nombre) === norm(t)) || L.cuentas.find((x) => vale(x) && norm(x.nombre).includes(norm(t))); return c && vale(c) ? c.codigo : ''; };
const viva = (c) => c.activa !== 0 && c.activa !== '0' && !esAj(c.codigo);
const listaCtas = (L, f) => L.cuentas.filter((c) => viva(c) && f(c)).map((c) => `${c.codigo} ${c.nombre}`).join(' | ');

// «ayer 23 € de cena con la Revolut» → ficha de apunte para rellenar el formulario (el usuario confirma)
export async function interpretarApunte(L, texto, { clave, modelo, hoy = todayISO(), bancoHabitual = '', fetchFn } = {}) {
  const dia = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][new Date(`${hoy}T12:00:00`).getDay()];
  const system = `Conviertes una frase en un apunte de contabilidad personal. Hoy es ${dia} ${hoy}. Usa solo cuentas de estas listas, por su código.
Bancos y cuentas de dinero: ${listaCtas(L, (c) => kindOf(c) === 'dinero')}
Categorías de gasto: ${listaCtas(L, (c) => kindOf(c) === 'gasto')}
Fuentes de ingreso: ${listaCtas(L, (c) => kindOf(c) === 'ingreso')}
${bancoHabitual ? `Si no dice con qué paga o dónde cobra, usa ${bancoHabitual}.` : ''}
tipo: gasto (paga algo), ingreso (le entra dinero) o traspaso (mueve dinero entre sus cuentas, también invertir). concepto: corto, como lo apuntaría él (p. ej. «Cena»). imprevisto solo si dice que es algo excepcional. Si falta el importe, pon 0.`;
  const tool = { name: 'apunte', description: 'El apunte entendido', input_schema: { type: 'object', required: ['tipo', 'importe', 'concepto', 'fecha'], properties: {
    tipo: { type: 'string', enum: ['gasto', 'ingreso', 'traspaso'] }, importe: { type: 'number' }, concepto: { type: 'string' }, fecha: { type: 'string', description: 'AAAA-MM-DD' },
    categoria: { type: 'string', description: 'código de la categoría de gasto o de la fuente de ingreso' }, banco: { type: 'string', description: 'código de la cuenta con la que paga, donde cobra o de la que sale el traspaso' },
    destino: { type: 'string', description: 'solo traspaso: código de la cuenta a la que va' }, imprevisto: { type: 'boolean' } } } };
  const { input: a, uso } = await ficha({ clave, modelo, system, texto, tool, fetchFn, max_tokens: 300 });
  const tipo = ['gasto', 'ingreso', 'traspaso'].includes(a.tipo) ? a.tipo : 'gasto'; const dinero = (c) => ['dinero', 'deuda'].includes(kindOf(c));
  return { uso, apunte: { tipo, importe: round2(Math.abs(num(a.importe))), concepto: String(a.concepto || '').slice(0, 80), fecha: okFecha(a.fecha) ? a.fecha : hoy,
    categoria: tipo === 'traspaso' ? '' : codigoDe(L, a.categoria, (c) => kindOf(c) === (tipo === 'gasto' ? 'gasto' : 'ingreso')),
    banco: codigoDe(L, a.banco, dinero), destino: tipo === 'traspaso' ? codigoDe(L, a.destino, dinero) : '', imprevisto: tipo === 'gasto' && a.imprevisto === true } };
}

// importador: propone a qué cuenta va cada movimiento del extracto que no se ha sabido clasificar (el usuario valida)
export async function proponerCategorias(L, filas, banco, { clave, modelo, fetchFn } = {}) {
  const otras = (c) => kindOf(c) === 'dinero' && c.codigo !== String(banco);
  const system = `Clasificas movimientos de un extracto bancario de la cuenta «${L.nombre(banco)}» de una persona en España. Para cada uno eliges UNA cuenta por su código.
Importe negativo = sale dinero: una categoría de gasto, o una cuenta propia si es un traspaso. Importe positivo = entra dinero: una fuente de ingreso, o una cuenta propia si es un traspaso.
Categorías de gasto: ${listaCtas(L, (c) => kindOf(c) === 'gasto')}
Fuentes de ingreso: ${listaCtas(L, (c) => kindOf(c) === 'ingreso')}
Otras cuentas propias (traspasos): ${listaCtas(L, otras)}
Si no lo ves claro, no lo incluyas: mejor sin propuesta que una mala. motivo: muy corto (máx. 8 palabras), p. ej. «supermercado» o «bizum de un amigo, no sé de qué».`;
  const tool = { name: 'proponer', description: 'Cuenta propuesta para cada movimiento', input_schema: { type: 'object', required: ['propuestas'], properties: { propuestas: { type: 'array', items: { type: 'object', required: ['i', 'cuenta'], properties: { i: { type: 'integer' }, cuenta: { type: 'string' }, motivo: { type: 'string' } } } } } } };
  const out = []; const uso = { entrada: 0, salida: 0 };
  for (let k = 0; k < filas.length; k += 50) {
    const lote = filas.slice(k, k + 50); const texto = lote.map((f) => `${f.i} | ${f.fecha} | ${String(f.importe).replace('.', ',')} € | ${String(f.concepto).slice(0, 120)}`).join('\n');
    const r = await ficha({ clave, modelo, system, texto, tool, fetchFn, max_tokens: 2500 }); uso.entrada += r.uso.entrada; uso.salida += r.uso.salida;
    for (const p of r.input.propuestas || []) {
      const f = lote.find((x) => x.i === Number(p.i)); if (!f) continue;
      const vale = (c) => viva(c) && (otras(c) || kindOf(c) === (f.importe < 0 ? 'gasto' : 'ingreso'));
      const cuenta = codigoDe(L, p.cuenta, vale); if (cuenta) out.push({ i: f.i, cuenta, motivo: String(p.motivo || '').slice(0, 80) });
    }
  }
  return { propuestas: out, uso };
}

// Previsión de gastos con IA: parte de la base calculada por Financito (basePrevision) y devuelve, por categoría, lo que cree que falta por gastar y por qué.
export async function preverGastos(L, base, { clave, modelo, fetchFn } = {}) {
  const TXT = { mes: 'lo que queda de este mes', '3m': 'lo que queda de este mes y los dos meses siguientes', anio: 'lo que queda de año' };
  const system = `Eres analista de las finanzas personales de un usuario en España. Con los datos que te da su app, prevé cuánto le falta por gastar en cada categoría en ${TXT[base.horizonte]} (del ${base.desde} al ${base.hasta}).
Datos: por categoría, lo gastado cada mes de referencia, la media mensual, lo que lleva gastado este mes, lo del mismo periodo hace un año si existe y una previsión sencilla «por su media» que te sirve de punto de partida.
Cómo razonar: los gastos fijos se repiten casi igual (si este mes ya está pagado, no lo cuentes otra vez); en los variables, mira el ritmo de este mes, la tendencia de los últimos meses y la época del año (vacaciones, Navidad, vuelta al cole) si el periodo la incluye; no cuentes imprevistos. Si un dato es escaso o irregular, quédate cerca de la media y dilo.
Devuelve una cifra en euros por categoría (0 si no espera gasto) con un motivo de menos de 12 palabras, y un comentario final de 2 o 3 frases con lo más importante. Es una estimación: no la presentes como algo seguro.`;
  const tool = { name: 'prevision', description: 'Previsión de gastos por categoría', input_schema: { type: 'object', required: ['categorias', 'comentario'], properties: { comentario: { type: 'string' },
    categorias: { type: 'array', items: { type: 'object', required: ['codigo', 'previsto'], properties: { codigo: { type: 'string' }, previsto: { type: 'number' }, motivo: { type: 'string' } } } } } } };
  const { input, uso } = await ficha({ clave, modelo, system, tool, fetchFn, max_tokens: 2000, texto: JSON.stringify({ ...base, categorias: base.categorias.map(({ codigo, cuenta, bloque, media_mensual, gastado_este_mes, por_mes, mismo_periodo_hace_un_anio, previsto_por_media }) => ({ codigo, cuenta, bloque, media_mensual, gastado_este_mes, por_mes, mismo_periodo_hace_un_anio, previsto_por_media })) }) });
  const por = Object.fromEntries((input.categorias || []).map((c) => [String(c.codigo), c]));
  const categorias = base.categorias.map((c) => { const p = por[c.codigo]; const v = p ? num(p.previsto) : NaN; return { ...c, previsto_ia: p && v >= 0 ? round2(v) : null, motivo: p ? String(p.motivo || '').slice(0, 120) : '' }; });
  return { categorias, total_ia: round2(categorias.reduce((t, c) => t + (c.previsto_ia ?? c.previsto_por_media), 0)), comentario: String(input.comentario || '').slice(0, 600), uso };
}

export async function preguntar({ L, clave, modelo, mensajes, alUsar, fetchFn = fetch, maxVueltas = 8 }) {
  const uso = { entrada: 0, salida: 0 }; const hist = [...mensajes];
  for (let i = 0; i < maxVueltas; i++) {
    const data = await llamar({ clave, fetchFn, cuerpo: { model: modelo, max_tokens: 1500, system: sistema(L), tools: HERRAMIENTAS.map(({ name, description, input_schema }) => ({ name, description, input_schema })), messages: hist } });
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
const QUE = { puedo_permitirmelo: () => 'calculando si cabe', filtro_anti_impulso: () => 'pasando el filtro anti-impulso', amortizar_hipoteca: () => 'calculando la hipoteca', interes_compuesto: () => 'calculando el interés compuesto', libertad_financiera: () => 'calculando la libertad financiera', base_prevision_gastos: () => 'mirando tus gastos de referencia', totales: (i) => `sumando del ${i.desde} al ${i.hasta}`, movimientos: (i) => `buscando ${i.texto ? `«${i.texto}»` : i.cuenta || 'movimientos'}`, saldos: () => 'mirando saldos', situacion: () => 'mirando cómo va el mes' };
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
  const clave = iaClave; const modelo = iaModelo;
  const R = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition); // dictado del navegador: no gasta tokens
  const pinta = () => {
    // Pantalla completa (decisión del usuario): sin cabecera ni barra de la app; arriba, «‹» para salir; el chat ocupa todo y la caja de escribir queda siempre abajo.
    view().innerHTML = `<div class="ia" id="iafull"><div class="ia-in">
      <div class="ia-top"><button class="btn sm ia-salir" id="iasalir" aria-label="Salir del asistente">‹ Salir</button><span class="small muted grow ia-modelo">${clave() ? esc((modelosGuardados().find((m) => m.id === modelo()) || { nombre: modelo() }).nombre) : 'Sin clave de la API'}</span>
        ${st.chat.length ? '<button class="btn sm" id="ianew">Nueva</button>' : ''}<button class="btn sm" id="iacfg" aria-label="Ajustes del asistente">⚙</button></div>
      <div class="ia-chat" id="iachat">${st.chat.length ? st.chat.map((m) => `<div class="ia-msg ${m.rol}">${m.rol === 'yo' ? `<p>${esc(m.texto)}</p>` : m.rol === 'error' ? `<p>⚠️ ${esc(m.texto)}</p>` : aHtml(m.texto)}</div>`).join('') : `<div class="ia-vacio"><div class="t">Pregúntame por tus números</div><div class="small muted">Las cuentas las hace Financito; yo las busco, las comparo y te las cuento.</div>
          <div class="ia-sug">${SUGERENCIAS.map((s) => `<button type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`}
        ${st.ocupado ? `<div class="ia-msg ia"><p class="muted">… ${esc(st.estado || 'pensando')}</p></div>` : ''}
        <p class="ia-nota" id="ianota">Tu pregunta y los datos necesarios para responderla se envían a ${PROV_NOMBRE[proveedor(clave())]} con tu clave. ${st.uso.entrada ? `Esta conversación: ${C.fmt(st.uso.entrada + st.uso.salida, 0)} tokens${costeTxt(modelo(), st.uso)} (aprox.).` : ''}</p></div>
      <form class="ia-form" id="iaform"><textarea id="iatxt" rows="1" placeholder="Tu pregunta…" ${st.ocupado ? 'disabled' : ''}></textarea>${R ? `<button type="button" class="btn ia-mic" id="iamic" aria-label="Dictar la pregunta" ${st.ocupado ? 'disabled' : ''}>🎤</button>` : ''}<button class="btn primary ia-send" ${st.ocupado ? 'disabled' : ''}>Enviar</button></form></div></div>`;
    const chat = $('#iachat'); const caja = $('#iafull'); const txt = $('#iatxt');
    // La pantalla del chat mide lo que mide la parte visible (con el teclado del móvil abierto, lo que queda encima de él) y la sigue si el navegador la desplaza.
    const ajustar = () => {
      if (!caja.isConnected) return; const vv = window.visualViewport;
      caja.style.height = `${Math.round(vv ? vv.height : window.innerHeight)}px`; caja.style.top = `${Math.round(vv ? vv.offsetTop : 0)}px`;
      chat.scrollTop = chat.scrollHeight;
    };
    if (S.iaAjuste) { window.visualViewport?.removeEventListener('resize', S.iaAjuste); window.visualViewport?.removeEventListener('scroll', S.iaAjuste); window.removeEventListener('resize', S.iaAjuste); }
    S.iaAjuste = ajustar; window.visualViewport?.addEventListener('resize', ajustar); window.visualViewport?.addEventListener('scroll', ajustar); window.addEventListener('resize', ajustar);
    ajustar();
    txt.addEventListener('focus', () => [0, 150, 400, 800].forEach((ms) => setTimeout(ajustar, ms))); // el teclado tarda en abrirse
    // la caja crece con el texto hasta unas 5 líneas; a partir de ahí, se desplaza por dentro
    const crecer = () => { txt.style.height = 'auto'; txt.style.height = `${Math.min(132, txt.scrollHeight + 2)}px`; chat.scrollTop = chat.scrollHeight; };
    txt.addEventListener('input', crecer); crecer();
    $('#iasalir').onclick = () => { location.hash = S.iaVolver && S.iaVolver !== '#/ia' ? S.iaVolver : '#/inicio'; };
    const mic = $('#iamic');
    // lo dictado se escribe en la caja (se ve mientras se habla) y no se envía solo: se repasa y se pulsa Enviar
    if (mic) mic.onclick = () => dictar({ mic, campo: txt, toast: C.toast, alTerminar: () => { crecer(); } });
    $('#iacfg').onclick = () => configIA(() => viewIA(), true);
    if ($('#ianew')) $('#ianew').onclick = () => { S.ia = null; viewIA(); };
    $$('[data-sug]').forEach((b) => { b.onclick = () => enviar(b.dataset.sug); });
    $('#iaform').onsubmit = (e) => { e.preventDefault(); enviar($('#iatxt').value); };
    $('#iatxt').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar($('#iatxt').value); } };
  };
  const enviar = async (texto) => {
    const t = String(texto || '').trim(); if (!t || st.ocupado) return;
    if (!clave()) { configIA(() => { viewIA(); S.iaEnviar(t); }); return; } // la pide la primera vez que se va a usar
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

// Clave y modelo. La clave se pide la primera vez que hace falta y se guarda en la hoja privada del usuario (Config `ia_clave`).
// `luego` se llama al guardar si hay clave; con `siempre`, también si se quita.
export function configIA(luego, siempre = false) {
  const lista = modelosGuardados(); const actual = iaModelo();
  const opciones = (ls) => { const o = ls.map((m) => [m.id, m.nombre]); if (!o.some(([id]) => id === actual)) o.unshift([actual, actual]); return o; };
  C.formModal({
    title: 'Asistente con IA',
    fields: [
      { key: 'ia_clave', label: 'Clave de la API (Anthropic u OpenAI)', placeholder: 'sk-…', hint: 'Vale una clave de Anthropic (Claude, console.anthropic.com) o de OpenAI (GPT, platform.openai.com); Financito sabe cuál es por cómo empieza. Se guarda en tu hoja privada de Google (pestaña Config), no en el código de la app. Créala solo para Financito y con un límite de gasto bajo. Para cambiar de una a otra, pega la nueva. Déjala vacía para quitarla.' },
      { key: 'ia_modelo', label: 'Modelo', type: 'select', options: opciones(lista), hint: lista.length ? 'Lista cargada de tu clave. Por defecto, el modelo barato más reciente.' : 'Al guardar la clave se carga la lista de modelos disponibles y se elige el barato más reciente.' },
    ],
    values: { ia_clave: iaClave(), ia_modelo: actual }, saveLabel: 'Guardar',
    extra: iaClave() ? '<button type="button" class="btn sm" id="iamods" style="margin-bottom:10px">↻ Actualizar la lista de modelos</button>' : '',
    onSave: async (d) => {
      const k = String(d.ia_clave || '').trim(); const nueva = k !== iaClave();
      if (k && !/^sk-/.test(k)) throw new Error('Eso no parece una clave de API: las de Anthropic y OpenAI empiezan por «sk-»');
      let mod = d.ia_modelo;
      if (k && (nueva || !modelosGuardados().length)) { // primera vez: se cargan los modelos y se elige el Haiku más reciente
        try { const ls = await cargarModelos(k); localStorage.setItem(LS_MODELOS, JSON.stringify(ls)); if (nueva || !C.S.libro.config.ia_modelo) mod = modeloPorDefecto(ls, proveedor(k)); } catch (e) { if (/no es válida/.test(e.message)) throw e; if (nueva) mod = MODELO_BASE[proveedor(k)]; } // sin lista (p. ej. sin red): el modelo barato conocido de ese proveedor
      }
      if (nueva) await C.setConfig('ia_clave', k);
      if (mod !== String(C.S.libro.config.ia_modelo || '')) await C.setConfig('ia_modelo', mod);
      await C.reload(); if (k || siempre) luego?.();
    },
  });
  const b = C.$('#iamods'); if (b) b.onclick = async () => {
    try { b.disabled = true; b.textContent = 'Cargando…'; const ls = await cargarModelos(iaClave()); localStorage.setItem(LS_MODELOS, JSON.stringify(ls)); C.closeModal(); configIA(luego, siempre); C.toast(`${ls.length} modelos cargados`); } catch (e) { b.disabled = false; b.textContent = '↻ Actualizar la lista de modelos'; C.toast(e.message, 4000); }
  };
}
export { costeTxt };
