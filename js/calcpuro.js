// Calculadoras sin pantalla: las mismas cuentas que js/calc.js, pero como funciones puras que devuelven datos.
// Las usa el asistente (herramientas de js/ia.js) y la calculadora «Previsión de gastos». Si cambias una fórmula en calc.js, cámbiala aquí (y al revés).
import { round2, num, todayISO, ym, addMonths, kindOf, esAj, lastDay } from './model.js';

const r1 = (v) => (v === null || v === undefined || !isFinite(v) ? null : Math.round(v * 10) / 10);
const pct = (v) => (v === null || v === undefined || !isFinite(v) ? null : Math.round(v * 1000) / 10);
const norm = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const diasDe = (m) => lastDay(Number(m.slice(0, 4)), Number(m.slice(5))); const finDe = (m) => `${m}-${String(diasDe(m)).padStart(2, '0')}`;
const cuentaDe = (L, v, kind) => { const t = norm(v); if (!t) return null; return L.byCode[String(v)] && kindOf(L.byCode[String(v)]) === kind ? L.byCode[String(v)] : L.cuentas.find((c) => kindOf(c) === kind && norm(c.nombre) === t) || L.cuentas.find((c) => kindOf(c) === kind && norm(c.nombre).includes(t)) || null; };

// 1. ¿Me lo puedo permitir?
export function puedoPermitirmelo(L, { importe, categoria = '', imprevisto = false } = {}, hoy = todayISO()) {
  const x = num(importe); if (!(x > 0)) return { error: 'Falta el importe' };
  const mes = ym(hoy); const s = L.salud(hoy); const cat = cuentaDe(L, categoria, 'gasto');
  const P = cat && !imprevisto ? L.presupuesto(mes).find((p) => p.code === cat.codigo) : null;
  const { ing, gas } = L.realMes(mes); const antes = ing - gas; const desp = antes - x; const medio = s.ingresoMes - s.gastoMes;
  const colDesp = s.liquido !== null && s.gastoMes > 0 ? (s.liquido - x) / s.gastoMes : null;
  const cabe = P ? P.resto - x >= 0 : null;
  const veredicto = desp < 0 && (colDesp === null || colDesp < 3) ? 'Mejor no este mes: deja el mes en negativo y el colchón por debajo de 3 meses.'
    : cabe === false ? `Se puede, pero se pasa ${round2(x - Math.max(0, P.resto))} € del límite de ${P.nombre} este mes.`
      : desp < 0 ? 'Se puede, pero este mes gastaría más de lo que ingresa: saldría de lo ahorrado.' : 'Sí: cabe en el mes sin tocar el colchón.';
  return { importe: x, categoria: cat ? cat.nombre : (categoria ? `no encuentro la categoría «${categoria}»` : 'sin categoría'), veredicto,
    limite_categoria: P ? { queda_antes: P.resto, queda_despues: round2(P.resto - x), limite: P.asignado } : (imprevisto ? 'no le afecta (imprevisto)' : 'esa categoría no tiene límite este mes'),
    ahorro_del_mes: { antes: round2(antes), despues: round2(desp) }, tasa_ahorro_mes_pct: ing > 0 ? { antes: pct(antes / ing), despues: pct(desp / ing) } : null,
    colchon_meses: { antes: r1(s.colchon), despues: r1(colDesp) }, equivale_a_dias_de_ahorro_medio: medio > 0 ? Math.round(x / (medio / 30)) : null,
    pct_del_ingreso_mensual_medio: s.ingresoMes > 0 ? pct(x / s.ingresoMes) : null,
    contexto: { ingresos_mes: round2(ing), gastos_mes: round2(gas), ingreso_medio: s.ingresoMes, gasto_medio: s.gastoMes, meses_de_media: s.meses }, nota: 'No cuenta gastos futuros aún sin apuntar.' };
}

// 2. Filtro anti-compra impulsiva (misma puntuación que la calculadora)
export function antiImpulso(L, p = {}) {
  const precio = num(p.precio); if (!(precio > 0)) return { error: 'Falta el precio' };
  const d = { tipo: 'mejora', frec: 3, necesidad: 3, satisf: 3, sustituye: false, sitio: true, buscabas: false, presion: false, sin_precio_tachado: true, prefiere: 'producto', cabe_presupuesto: true, extras_asumibles: true };
  const s = { ...d, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '')) };
  const coste = round2(precio + num(s.extras) - num(s.reventa)); const usos = Math.round(num(s.usos_mes) * 12 * num(s.anios));
  const espera = precio < 50 ? 2 : precio < 150 ? 7 : precio < 500 ? 14 : precio < 1500 ? 30 : 60; const comparar = precio < 50 ? 10 : precio < 150 ? 20 : precio < 500 ? 45 : precio < 1500 ? 90 : 180;
  const esperado = Math.max(0, Math.round(num(s.dias_esperando))); const e15 = (v) => (Math.max(1, Math.min(5, Number(v) || 3)) - 1) / 4;
  const partes = [['Necesidad real', e15(s.necesidad) * 20, 20], ['Satisfacción esperada', e15(s.satisf) * 10, 10], ['Historial de uso con cosas parecidas', e15(s.frec) * 10, 10], ['Usos concretos en 2 semanas', Math.min(1, num(s.usos_2_semanas) / 2) * 5, 5],
    ['Ha esperado lo recomendado', Math.min(1, esperado / espera) * 15, 15], ['Ha comparado lo recomendado', Math.min(1, num(s.minutos_comparando) / comparar) * 5, 5],
    ['Ya lo estaba buscando', s.buscabas ? 5 : 0, 5], ['Sin presión de oferta', s.presion ? 0 : 5, 5], ['Lo compraría sin el precio tachado', s.sin_precio_tachado ? 5 : 0, 5], ['Prefiere el producto al dinero', s.prefiere === 'producto' ? 5 : 0, 5],
    ['Cabe en su presupuesto', s.cabe_presupuesto ? 10 : 0, 10], ['Tiene sitio', s.sitio ? 5 : 0, 5]];
  let punt = partes.reduce((t, x) => t + x[1], 0); if (!s.extras_asumibles) punt -= 10; if (s.sustituye) punt -= 5; punt = Math.max(0, Math.min(100, Math.round(punt)));
  const imp = [esperado < espera, !!s.presion, !s.buscabas, !s.sin_precio_tachado, s.prefiere === 'dinero'].filter(Boolean).length;
  const sa = L.salud(); const ahorroDia = (sa.ingresoMes - sa.gastoMes) / 30;
  return { puntuacion_sobre_100: punt, indice_impulso_sobre_5: imp, veredicto: punt >= 75 && imp <= 1 ? 'Compra razonada' : punt >= 55 && imp <= 2 ? `Esperar${esperado < espera ? ` ${espera - esperado} días más` : ''} y volver a mirarlo` : 'Huele a impulso: mejor dejarlo pasar',
    coste_real: coste, usos_totales_previstos: usos || null, coste_por_uso: usos > 0 ? round2(coste / usos) : null,
    espera_recomendada_dias: espera, dias_esperados: esperado, comparacion_recomendada_min: comparar, dias_de_ahorro_medio: ahorroDia > 0 ? Math.max(1, Math.round(coste / ahorroDia)) : null,
    lo_que_mas_resta: partes.filter((x) => x[1] < x[2] * 0.5).sort((a, b) => (b[2] - b[1]) - (a[2] - a[1])).slice(0, 4).map((x) => x[0]),
    supuestos: 'Lo que no se ha indicado se ha tomado como neutro (3 de 5, sin presión de oferta, cabe en presupuesto).' };
}

// 3. Amortizar hipoteca
const cuotaDe = (cap, iMes, n) => (iMes === 0 ? cap / n : (cap * iMes) / (1 - (1 + iMes) ** -n));
export function amortizarHipoteca({ capital, interes, anios, extra = 0, comision = 0, rentabilidad = 4 } = {}) {
  const cap = num(capital); const n = Math.round(num(anios) * 12); const i = num(interes) / 100 / 12; const x = num(extra);
  if (!(cap > 0) || !(n > 0)) return { error: 'Faltan el capital pendiente y los años que quedan' };
  const cuota = cuotaDe(cap, i, n); const intTot = cuota * n - cap; const out = { cuota_mensual: round2(cuota), intereses_que_quedan: round2(intTot), total_por_pagar: round2(cuota * n) };
  if (x > 0 && x < cap) {
    const cap2 = cap - x; const com = x * num(comision) / 100; const cuotaB = cuotaDe(cap2, i, n); const intB = cuotaB * n - cap2;
    const nC = i === 0 ? Math.ceil(cap2 / cuota) : Math.ceil(-Math.log(1 - (cap2 * i) / cuota) / Math.log(1 + i)); const intC = cuota * nC - cap2; const r = num(rentabilidad) / 100;
    out.si_amortiza = { importe: x, comision: round2(com), bajando_cuota: { cuota_nueva: round2(cuotaB), baja_al_mes: round2(cuota - cuotaB), ahorro_intereses: round2(intTot - intB - com) },
      bajando_plazo: { anios_nuevos: r1(nC / 12), cuotas_menos: n - nC, ahorro_intereses: round2(intTot - intC - com) },
      si_lo_invirtiera: { rentabilidad_supuesta_pct: num(rentabilidad), ganancia_antes_de_impuestos: round2(x * (1 + r) ** (n / 12) - x), aviso: 'La rentabilidad es una suposición, no un dato; amortizar es un ahorro seguro.' } };
  }
  return out;
}

// 4. Interés compuesto
export function interesCompuesto({ inicial = 0, mensual = 0, rentabilidad = 5, anios, inflacion = 2 } = {}) {
  const P = num(inicial); const m = num(mensual); const n = Math.round(num(anios)); const r = num(rentabilidad) / 100; const inf = num(inflacion) / 100;
  if (!(n > 0) || (!P && !m)) return { error: 'Faltan los años y lo que tiene o aporta' };
  const rm = (1 + r) ** (1 / 12) - 1; let v = P; const porAnio = {};
  for (let a = 1; a <= n; a++) { for (let k = 0; k < 12; k++) v = v * (1 + rm) + m; if (a === n || a % Math.max(1, Math.ceil(n / 4)) === 0) porAnio[a] = Math.round(v); }
  const aportado = P + m * 12 * n;
  return { valor_final: Math.round(v), aportado: Math.round(aportado), puesto_por_el_interes: Math.round(v - aportado), en_euros_de_hoy: Math.round(v / (1 + inf) ** n), por_anio: porAnio, aviso: 'Supone la misma rentabilidad todos los años; sin impuestos ni comisiones.' };
}

// 5. Libertad financiera
export function libertadFinanciera(L, { gasto_anual, invertido, mensual = 0, rentabilidad_real = 4, retirada = 4 } = {}) {
  const s = L.salud(); const g = num(gasto_anual) || round2(s.gastoMes * 12); const P = invertido === undefined || invertido === '' ? num(s.invertido) : num(invertido);
  const m = num(mensual); const r = num(rentabilidad_real) / 100; const w = num(retirada) / 100;
  if (!(g > 0) || !(w > 0)) return { error: 'Falta el gasto anual' };
  const objetivo = g / w; const rm = (1 + r) ** (1 / 12) - 1; let v = P; let meses = 0;
  while (v < objetivo && meses < 1200 && (m > 0 || rm > 0)) { v = v * (1 + rm) + m; meses++; }
  return { gasto_anual: Math.round(g), objetivo: Math.round(objetivo), invertido_hoy: Math.round(P), llevas_pct: pct(Math.min(1, P / objetivo)), anios_que_faltan: v >= objetivo ? r1(meses / 12) : null,
    hoy_cubriria_al_mes: Math.round(P * w / 12), aviso: 'En euros de hoy. La regla del 4 % es orientativa; sin impuestos.' };
}

// 6. Base para prever los gastos que faltan: lo que se ha gastado por categoría en los meses de referencia y una previsión sencilla «por tu media».
// horizonte: 'mes' (lo que queda de este mes), '3m' (lo que queda de este mes y los dos siguientes), 'anio' (lo que queda de año).
// base: '3m' (los 3 últimos meses completos), 'anio' (los meses completos de este año), '12m' (los 12 últimos), 'todo',
// o 'mismo': cada mes que se prevé se compara con ese mismo mes de los `anios` años anteriores (estacionalidad: diciembre con otros diciembres).
// incluir_anios: años concretos (uno o varios) cuyos mismos meses se tienen en cuenta. Con las demás bases se SUMAN a los meses de la base
// (acumulativo: «los 3 últimos meses + diciembre de 2024 y de 2025»); con 'mismo' son los únicos que cuentan (sin lista: los `anios` últimos).
// Si de un mes no hay ningún año anterior apuntado, para ese mes se usa la media de los 3 últimos meses completos y se avisa.
export const HORIZONTES = [['mes', 'Lo que queda de este mes'], ['3m', 'Este mes y los dos siguientes'], ['anio', 'Lo que queda de año']];
export const BASES = [['3m', 'Los 3 últimos meses'], ['anio', 'Este año'], ['12m', 'Los 12 últimos meses'], ['todo', 'Todo lo apuntado'], ['mismo', 'Solo los mismos meses de otros años']];
export function basePrevision(L, { horizonte = 'mes', base = '3m', anios = 3, incluir_anios = null, hoy = todayISO() } = {}) {
  const mes = ym(hoy); const anio = hoy.slice(0, 4); const primero = L.firstMonth;
  const mismo = base === 'mismo'; const nAnios = Math.max(1, Math.round(Number(anios)) || 3);
  const lista = [...new Set((Array.isArray(incluir_anios) ? incluir_anios : []).map(Number).filter((y) => y > 1900 && y < Number(anio)))].sort(); const suma = !mismo && lista.length > 0;
  let meses = base === 'anio' ? Array.from({ length: Number(mes.slice(5)) - 1 }, (_, i) => `${anio}-${String(i + 1).padStart(2, '0')}`)
    : Array.from({ length: base === '3m' ? 3 : base === '12m' ? 12 : 240 }, (_, i) => addMonths(mes, -(i + 1))).reverse();
  meses = meses.filter((m) => m >= primero && m < mes);
  if (mismo) meses = [1, 2, 3].map((i) => addMonths(mes, -i)).reverse().filter((m) => m >= primero); // respaldo para los meses sin años anteriores
  let aviso = ''; if (!meses.length && !mismo) { meses = [1, 2, 3].map((i) => addMonths(mes, -i)).reverse().filter((m) => m >= primero); aviso = 'No hay meses completos en esa base: uso los últimos disponibles.'; }
  const dia = Number(hoy.slice(8)); const diasMes = diasDe(mes); const fraccion = Math.max(0, (diasMes - dia) / diasMes);
  const completos = horizonte === 'mes' ? 0 : horizonte === '3m' ? 2 : 12 - Number(mes.slice(5)); const hasta = finDe(addMonths(mes, completos));
  // en 'mismo': por cada mes que se prevé (el actual y los completos que siguen), ese mes en los años anteriores que haya apuntados
  const objetivos = Array.from({ length: completos + 1 }, (_, i) => addMonths(mes, i));
  const refDe = {}; const sinRef = [];
  if (mismo || suma) { for (const t of objetivos) { refDe[t] = (lista.length ? lista.map((y) => `${y}-${t.slice(5)}`) : Array.from({ length: Math.min(nAnios, 40) }, (_, k) => addMonths(t, -12 * (k + 1)))).filter((m) => m >= primero && m < mes).sort(); if (!refDe[t].length) sinRef.push(t); }
    if (sinRef.length && suma) aviso = `De ${sinRef.join(', ')} no hay nada apuntado en ${lista.length > 1 ? 'esos años' : 'ese año'}: ${sinRef.length > 1 ? 'esos meses van' : 'ese mes va'} solo con la base.`;
    else if (sinRef.length) aviso = sinRef.length === objetivos.length ? 'No hay apuntado ningún año anterior para esos meses: uso la media de los 3 últimos meses.' : `De ${sinRef.join(', ')} no hay ningún año anterior apuntado: para ${sinRef.length > 1 ? 'esos meses' : 'ese mes'} uso la media de los 3 últimos meses.`; }
  const refMismo = [...new Set(Object.values(refDe).flat())].sort(); const enRef = new Set([...meses, ...refMismo]);
  const periodoPasado = [addMonths(mes, -12), addMonths(mes, completos - 12)]; // mismos meses, un año antes
  const cats = {}; let impBase = 0;
  const de = (code) => (cats[code] ??= { codigo: code, cuenta: L.nombre(code), bloque: L.bloque(code, false), por_mes: {}, gastado_este_mes: 0, pasado: 0 });
  for (const r of L.activeRows) {
    if (r.clase === 'amortizacion' || r.clase === 'ajuste') continue; const m = ym(r.fecha);
    for (const [code, signo] of [[r.debe, 1], [r.haber, -1]]) {
      if (L.tipo(code) !== 'gasto' || esAj(code)) continue; const v = signo * r.importe;
      if (r.clase === 'imprevisto') { if ((mismo && refMismo.length ? refMismo : meses).includes(m)) impBase += v; continue; }
      const c = de(code);
      if (enRef.has(m)) c.por_mes[m] = round2((c.por_mes[m] || 0) + v);
      if (m === mes) c.gastado_este_mes += v; // todo lo apuntado en el mes, también lo que lleva una fecha posterior a hoy (automáticos ya generados), igual que la PyG
      if (m >= periodoPasado[0] && m <= periodoPasado[1]) c.pasado += v;
    }
  }
  const n = meses.length || 1; const mediaDe = (c, ms) => ms.reduce((t, m) => t + (c.por_mes[m] || 0), 0) / (ms.length || 1);
  const categorias = Object.values(cats).map((c) => {
    const general = mediaDe(c, meses); // lo esperado para un mes concreto: con 'mismo', ese mes en los años elegidos; sumando años, la base más ese mes en esos años, todo a una media
    const de1 = (t) => (mismo ? (refDe[t].length ? mediaDe(c, refDe[t]) : general) : mediaDe(c, [...new Set([...meses, ...refDe[t]])]));
    const media = mismo || suma ? de1(mes) : general; const siguientes = mismo || suma ? objetivos.slice(1).reduce((t, m) => t + de1(m), 0) : general * completos;
    // lo que queda de este mes: en los fijos, lo que falta hasta su media (si ya se pagó, nada); en lo demás, la media por los días que quedan
    const restoMes = c.bloque === 'fijos' ? Math.max(0, media - c.gastado_este_mes) : media * fraccion;
    return { codigo: c.codigo, cuenta: c.cuenta, bloque: c.bloque, media_mensual: round2(media), gastado_este_mes: round2(c.gastado_este_mes), por_mes: c.por_mes,
      mismo_periodo_hace_un_anio: round2(c.pasado) || null, previsto_por_media: round2(Math.max(0, restoMes + siguientes)) };
  }).filter((c) => c.media_mensual > 0.5 || c.gastado_este_mes > 0.5).sort((a, b) => b.previsto_por_media - a.previsto_por_media);
  const pv = L.prevision(hoy);
  return { hoy, horizonte, desde: hoy, hasta, dias_que_quedan_de_mes: diasMes - dia, meses_completos_despues: completos, base, ...(mismo && !lista.length ? { anios: nAnios } : {}), ...(lista.length ? { anios_incluidos: lista } : {}), ...(mismo || suma ? { referencia_por_mes: refDe } : {}),
    anios_disponibles: Array.from({ length: Math.max(0, Number(anio) - Number(primero.slice(0, 4))) }, (_, i) => Number(anio) - 1 - i),
    meses_de_referencia: suma ? [...new Set([...meses, ...refMismo])].sort() : mismo && refMismo.length ? (sinRef.length ? [...new Set([...refMismo, ...meses])].sort() : refMismo) : meses, ...(aviso ? { aviso } : {}),
    categorias, total_previsto_por_media: round2(categorias.reduce((t, c) => t + c.previsto_por_media, 0)), imprevistos_media_mensual: round2(impBase / ((mismo && refMismo.length ? refMismo.length : n) || 1)),
    pagos_automaticos_que_faltan_este_mes: pv ? pv.items.filter((i) => i.v < 0).map((i) => ({ que: i.label, importe: -i.v })) : [] };
}

// ---------- Simulador de mes ----------
// Presupuesto «de papel»: ingresos − lo que pones en casa − tus fijos − ahorros − variables = lo que te queda. Todo pasado a €/mes y a tu parte.
// Categorías (bloques) de partida: id, nombre, icono y tipo. El usuario puede renombrarlas, borrarlas o añadir más; lo que manda en las cuentas es el `tipo`:
// ingreso (lo que entra) · necesidad (fijos: cuentan como «necesidades» en el 50/30/20) · ahorro (lo que se aparta) · personal (variables: «gasto personal»).
export const SIMU_BLOQUES = [['ingresos', 'Ingresos', '💶', 'ingreso'], ['casa', 'Aporte a casa', '🏠', 'necesidad'], ['propias', 'Necesidades propias', '🧾', 'necesidad'], ['ahorro', 'Ahorro', '🐖', 'ahorro'], ['variables', 'Variables', '🎈', 'personal']];
// nombres que ve el usuario (los pidió así, sin «necesidades» ni «gasto personal»); las claves internas no cambian
export const SIMU_TIPOS = [['ingreso', 'Ingresos', '💶'], ['necesidad', 'Gasto fijo', '🧾'], ['personal', 'Gasto variable', '🎈'], ['ahorro', 'Ahorro', '🐖']];
const BLOQUES_DEF = SIMU_BLOQUES.map(([id, nombre, icono, tipo]) => ({ id, nombre, icono, tipo }));
export const SIMU_PERIODOS = [['mensual', 'Mensual', 1], ['trimestral', 'Trimestral', 3], ['semestral', 'Semestral', 6], ['anual', 'Anual', 12]];
const mesesDe = (p) => (SIMU_PERIODOS.find(([k]) => k === p) || SIMU_PERIODOS[0])[2];
// lo que supone un ítem para ti cada mes: cantidad ÷ personas (si es un total a repartir) ÷ meses del periodo
export function simuMensual(it) {
  const personas = it.reparto === 'total' ? Math.max(1, Math.round(num(it.personas)) || 1) : 1;
  return num(it.cantidad) / personas / mesesDe(it.periodicidad);
}
export function simularMes(items = [], bloques = BLOQUES_DEF) {
  const tot = Object.fromEntries(bloques.map((b) => [b.id, 0])); const tipoDe = Object.fromEntries(bloques.map((b) => [b.id, b.tipo]));
  const lineas = items.filter((it) => it.bloque in tot).map((it) => { const mensual = simuMensual(it); tot[it.bloque] += mensual; return { ...it, mensual: round2(mensual) }; });
  for (const k of Object.keys(tot)) tot[k] = round2(tot[k]);
  const suma = (tipo) => round2(bloques.filter((b) => b.tipo === tipo).reduce((t, b) => t + tot[b.id], 0));
  const porTipo = { ingreso: suma('ingreso'), necesidad: suma('necesidad'), ahorro: suma('ahorro'), personal: suma('personal') };
  const ing = porTipo.ingreso; const fijos = porTipo.necesidad;
  const netos = round2(ing - fijos); const trasAhorro = round2(netos - porTipo.ahorro); const resultado = round2(trasAhorro - porTipo.personal);
  const pct = (v) => (ing > 0 ? v / ing : null);
  // regla 50 / 30 / 20: necesidades = fijos; gasto personal = variables; ahorro = lo apartado más lo que sobra (si falta, resta)
  const ahorroReal = round2(porTipo.ahorro + resultado);
  return { lineas, totales: tot, tipoDe, porTipo, ingresos: ing, fijos, netos, trasAhorro, resultado,
    pct: { ...Object.fromEntries(bloques.map((b) => [b.id, pct(tot[b.id])])), fijos: pct(fijos), resultado: pct(resultado) },
    regla: { necesidades: pct(fijos), personal: pct(porTipo.personal), ahorro: pct(ahorroReal) },
    ahorroReal, ahorroAnual: round2(ahorroReal * 12), en10: round2(ahorroReal * 120), en20: round2(ahorroReal * 240) };
}
