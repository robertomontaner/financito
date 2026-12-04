// Revisión: busca errores probables en los datos (duplicados, automáticos que se pisan con lo apuntado a mano,
// cuentas que no existen, saldos negativos…). No toca el DOM ni guarda nada: devuelve una lista de hallazgos.
import { round2, truthy, todayISO, kindOf, ym, eur } from './model.js';

const dias = (a, b) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / 864e5);
const masDias = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const palabras = (s) => new Set(norm(s).split(' ').filter((w) => w.length > 2));
const parecido = (a, b) => { const A = palabras(a); const B = palabras(b); if (!A.size || !B.size) return false; for (const w of A) if (B.has(w)) return true; return false; };
const esAuto = (r) => /^(rec|pres|amort):/.test(r.origen || '');
const esManual = (r) => !r.origen || /^(manual|importado|ext:)/.test(r.origen);

export const NIVEL = { error: ['Error', 'neg'], aviso: ['Revisa', 'warn'], info: ['Para saber', ''] };

export function revisar(L, hoy = todayISO()) {
  const out = []; const rows = L.activeRows; const inicio = L.inicio || '';
  const kind = (c) => kindOf(L.byCode[c] || null);
  const dinero = (r) => [r.debe, r.haber].filter((c) => kind(c) === 'dinero');
  const add = (f) => out.push({ ...f, key: `${f.tipo}:${(f.clave || [...f.ids].sort().join(','))}` });
  const recNombre = (origen) => { const id = String(origen || '').split(':')[1]; return (L.db.Recurrentes || []).find((x) => String(x.id) === id)?.nombre || (L.db.Prestamos || []).find((x) => String(x.id) === id)?.nombre || 'una automatización'; };
  const cerrada = (c) => { const x = L.byCode[c]; return !!x && (x.activa === 0 || x.activa === '0'); };

  // 1. cuentas que no existen en el plan
  const falta = new Map();
  for (const r of rows) for (const c of [r.debe, r.haber]) if (c && !L.byCode[c]) { if (!falta.has(c)) falta.set(c, []); falta.get(c).push(r.id); }
  for (const [c, ids] of falta) add({ tipo: 'sincuenta', nivel: 'error', clave: c, ids, titulo: `La cuenta ${c} no existe`, texto: `${ids.length} movimiento${ids.length > 1 ? 's usan' : ' usa'} un código que no está en tu plan de cuentas, así que no sale bien en informes ni saldos. Edítalo y elige la cuenta buena, o crea la cuenta ${c} en Ajustes.` });

  // 2. datos imposibles en un movimiento
  for (const r of L.rows) if (!truthy(r.borrado) && !r.fecha) add({ tipo: 'sinfecha', nivel: 'error', ids: [r.id], titulo: 'Movimiento sin fecha', texto: 'Sin fecha no cuenta en nada (ni saldos ni informes).' });
  for (const r of rows) {
    if (!(r.importe > 0)) add({ tipo: 'importe', nivel: 'error', ids: [r.id], titulo: r.importe < 0 ? 'Importe negativo' : 'Importe a cero', texto: r.importe < 0 ? 'Los importes van siempre en positivo; el sentido lo da qué cuenta recibe y cuál entrega. Ahora mismo resta donde debería sumar.' : 'Un movimiento de 0 € no hace nada. ¿Falta el importe o sobra el movimiento?' });
    else if (Math.abs(round2(r.importe) - r.importe) > 1e-6) add({ tipo: 'decimales', nivel: 'aviso', ids: [r.id], titulo: 'Importe con más de 2 decimales', texto: `Pone ${r.importe}. Los bancos van al céntimo, así que acabará descuadrando por poco.` });
    if (r.debe && r.debe === r.haber) add({ tipo: 'mismacuenta', nivel: 'error', ids: [r.id], titulo: 'Sale y entra en la misma cuenta', texto: `Va de ${L.nombre(r.debe)} a ${L.nombre(r.debe)}: no mueve nada. Seguramente una de las dos cuentas está mal.` });
    if (r.fecha > masDias(hoy, 31)) add({ tipo: 'futuro', nivel: 'aviso', ids: [r.id], titulo: 'Fecha muy en el futuro', texto: `Tiene fecha ${r.fecha}. ¿Un año mal escrito?` });
    if (r.fecha < '2000-01-01') add({ tipo: 'antiguo', nivel: 'aviso', ids: [r.id], titulo: 'Fecha muy antigua', texto: `Tiene fecha ${r.fecha}. ¿Un año mal escrito?` });
  }

  // 3. duplicados probables: mismas dos cuentas, mismo importe, 3 días como mucho
  const vistos = new Set();
  const porImporte = new Map();
  for (const r of rows) { if (r.clase === 'apertura' || !(r.importe > 0)) continue; const k = `${r.debe}|${r.haber}|${round2(r.importe)}`; if (!porImporte.has(k)) porImporte.set(k, []); porImporte.get(k).push(r); }
  for (const lista of porImporte.values()) {
    if (lista.length < 2) continue; lista.sort((a, b) => a.fecha.localeCompare(b.fecha));
    for (let i = 0; i < lista.length; i++) {
      for (let j = i + 1; j < lista.length && dias(lista[i].fecha, lista[j].fecha) <= 3; j++) {
        const a = lista[i]; const b = lista[j];
        if (a.asiento && a.asiento === b.asiento) continue;
        if (a.conciliado && b.conciliado && a.conciliado !== b.conciliado) continue; // el banco confirma que son dos
        if (esAuto(a) && esAuto(b) && a.origen !== b.origen && a.origen.split(':')[1] !== b.origen.split(':')[1]) continue; // dos automatizaciones distintas: se ve en el punto 6
        vistos.add(`${a.id}|${b.id}`);
        const mismo = norm(a.concepto) === norm(b.concepto);
        add({ tipo: 'duplicado', nivel: mismo || dias(a.fecha, b.fecha) === 0 ? 'aviso' : 'info', ids: [a.id, b.id], borrables: true, titulo: `¿Duplicado? ${eur(a.importe)} de ${L.nombre(a.haber)} a ${L.nombre(a.debe)}`, texto: `Dos movimientos iguales con ${dias(a.fecha, b.fecha) ? `${dias(a.fecha, b.fecha)} día${dias(a.fecha, b.fecha) > 1 ? 's' : ''} de diferencia` : 'la misma fecha'}${mismo ? ' y el mismo concepto' : ''}. Si de verdad fueron dos (dos cafés, dos recibos), márcalo como correcto.` });
      }
    }
  }

  // 4. lo apuntado a mano que pisa un automático (mismo banco, importe parecido, fechas cercanas)
  const autos = rows.filter((r) => /^(rec|pres):/.test(r.origen || ''));
  const manuales = rows.filter(esManual);
  for (const a of autos) {
    const ban = dinero(a); if (!ban.length) continue;
    const contra = a.debe === ban[0] ? a.haber : a.debe; const sentido = a.debe === ban[0] ? 1 : -1;
    for (const m of manuales) {
      if (m.id === a.id || vistos.has(`${a.id}|${m.id}`) || vistos.has(`${m.id}|${a.id}`)) continue;
      const d = Math.abs(dias(a.fecha, m.fecha)); if (d > 12) continue;
      const enBanco = m.debe === ban[0] ? 1 : m.haber === ban[0] ? -1 : 0; if (enBanco !== sentido) continue;
      if (Math.abs(m.importe - a.importe) > Math.max(3, a.importe * 0.15)) continue;
      const otra = m.debe === ban[0] ? m.haber : m.debe;
      if (otra !== contra && !parecido(m.concepto, a.concepto) && !parecido(m.concepto, recNombre(a.origen))) continue;
      vistos.add(`${a.id}|${m.id}`);
      add({ tipo: 'pisa', nivel: 'aviso', ids: [a.id, m.id], borrables: true, titulo: `¿Apuntado dos veces? «${a.concepto || recNombre(a.origen)}»`, texto: `Lo genera sola la automatización «${recNombre(a.origen)}», y además hay uno apuntado a mano o importado${m.importe !== a.importe ? ` por ${eur(m.importe)}` : ''} ${d ? `${d} día${d > 1 ? 's' : ''} ${m.fecha < a.fecha ? 'antes' : 'después'}` : 'el mismo día'}. Si es el mismo pago, quédate con uno (si borras el automático, no se vuelve a generar este mes).` });
    }
  }

  // 5. el mismo automático o la misma línea del extracto dos veces
  const porOrigen = new Map(); const porConc = new Map();
  for (const r of rows) {
    if (esAuto(r)) { if (!porOrigen.has(r.origen)) porOrigen.set(r.origen, []); porOrigen.get(r.origen).push(r); }
    for (const t of String(r.conciliado || '').split(/\s+/).filter(Boolean)) { if (!porConc.has(t)) porConc.set(t, []); porConc.get(t).push(r); }
  }
  for (const [o, l] of porOrigen) if (l.length > 1) add({ tipo: 'autodoble', nivel: 'error', clave: o, ids: l.map((r) => r.id), borrables: true, titulo: `Automático repetido: «${l[0].concepto || recNombre(o)}»`, texto: `El mismo automático del mes ${o.split(':').pop()} está ${l.length} veces. Suele pasar si dos dispositivos lo generan a la vez. Borra los que sobren.` });
  for (const [h, l] of porConc) if (l.length > 1) add({ tipo: 'concdoble', nivel: 'error', clave: h, ids: l.map((r) => r.id), borrables: true, titulo: 'Dos movimientos enlazados con la misma línea del banco', texto: 'Al conciliar un extracto, dos movimientos quedaron unidos al mismo cargo del banco. Uno de los dos sobra (o es de otra cuenta).' });

  // 6. automatizaciones que se pisan entre sí o usan cuentas cerradas
  const recs = (L.db.Recurrentes || []).filter((r) => truthy(r.activo));
  for (let i = 0; i < recs.length; i++) {
    const a = recs[i];
    for (const c of [a.debe, a.haber]) {
      if (c && !L.byCode[String(c)]) add({ tipo: 'recsincta', nivel: 'error', clave: a.id, ids: [], rec: a.id, titulo: `La automatización «${a.nombre}» usa una cuenta que no existe (${c})`, texto: 'Cada mes genera un movimiento que no cuadra en ningún sitio. Edítala en Ajustes → Automatizaciones.' });
      else if (cerrada(String(c)) && (!a.hasta || a.hasta >= ym(hoy))) add({ tipo: 'reccerrada', nivel: 'error', clave: `${a.id}:${c}`, ids: [], rec: a.id, titulo: `«${a.nombre}» sigue usando ${L.nombre(String(c))}, que está cerrada`, texto: 'Cada mes apunta en una cuenta que ya no usas, y te descuadra. Cámbiale la cuenta o ponle fecha de fin.' });
    }
    for (let j = i + 1; j < recs.length; j++) {
      const b = recs[j];
      if (String(a.debe) !== String(b.debe) || String(a.haber) !== String(b.haber)) continue;
      const ia = Number(a.importe) || 0; const ib = Number(b.importe) || 0;
      if (Math.abs(ia - ib) > Math.max(3, ia * 0.15)) continue;
      const solapan = (!a.hasta || !b.desde || a.hasta >= b.desde) && (!b.hasta || !a.desde || b.hasta >= a.desde);
      if (!solapan) continue;
      add({ tipo: 'recdoble', nivel: 'aviso', clave: [a.id, b.id].sort().join(','), ids: [], rec: a.id, rec2: b.id, titulo: `Dos automatizaciones parecidas: «${a.nombre}» y «${b.nombre}»`, texto: `Las dos van de ${L.nombre(String(a.haber))} a ${L.nombre(String(a.debe))} por un importe parecido (${eur(ia)} y ${eur(ib)}) y en las mismas fechas, así que ese gasto cuenta dos veces cada mes. Si no son dos cosas distintas, desactiva una.` });
    }
  }
  for (const p of (L.db.Prestamos || []).filter((x) => truthy(x.activo))) {
    const c = String(p.cuenta_banco || ''); if (cerrada(c)) add({ tipo: 'prescerrada', nivel: 'error', clave: p.id, ids: [], titulo: `El préstamo «${p.nombre}» se paga desde ${L.nombre(c)}, que está cerrada`, texto: 'Cada cuota baja el saldo de una cuenta que ya no usas. Cámbialo en Ajustes → Préstamos.' });
  }

  // 7. cuentas cerradas que aún tienen saldo
  for (const c of L.cuentas) {
    if (!cerrada(c.codigo) || !['dinero', 'deuda'].includes(kindOf(c))) continue;
    const s = L.balanceToDate(c.codigo, hoy);
    if (Math.abs(s) >= 0.01) {
      const ult = rows.filter((r) => r.debe === c.codigo || r.haber === c.codigo).sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 3);
      add({ tipo: 'cerradasaldo', nivel: 'aviso', clave: `${c.codigo}:${s}`, ids: ult.map((r) => r.id), titulo: `${c.nombre} está cerrada pero en Financito le quedan ${eur(s)}`, texto: 'Si la cerraste de verdad, falta apuntar un traspaso del resto, o hay algo apuntado en ella por error después de cerrarla (abajo, sus últimos movimientos).' });
    }
  }

  // 8. bancos que se quedan en negativo (suele faltar un ingreso o un traspaso, o hay un gasto en el banco equivocado)
  if (inicio) {
    for (const c of L.cuentas) {
      if (kindOf(c) !== 'dinero' || L.isInv(c.codigo)) continue;
      const mov = L.balRows.filter((r) => r.debe === c.codigo || r.haber === c.codigo).sort((a, b) => a.fecha.localeCompare(b.fecha));
      if (!mov.length) continue;
      let s = 0; let peor = null;
      for (let i = 0; i < mov.length; i++) {
        const r = mov[i]; s = round2(s + (r.debe === c.codigo ? r.importe : -r.importe));
        if (i < mov.length - 1 && mov[i + 1].fecha === r.fecha) continue; // saldo al final del día
        if (s < -1 && (!peor || s < peor.s)) peor = { s, fecha: r.fecha };
      }
      if (peor) {
        const ids = mov.filter((r) => r.fecha === peor.fecha).map((r) => r.id);
        add({ tipo: 'negativo', nivel: 'aviso', clave: c.codigo, ids, titulo: `${c.nombre} llega a estar en negativo (${eur(peor.s)} el ${peor.fecha})`, texto: 'Un banco normal no puede bajar de cero. Suele faltar un ingreso o un traspaso hacia esa cuenta antes de esa fecha, o hay un gasto apuntado en el banco que no era. Abajo, lo de ese día.' });
      }
    }
  }

  // 9. apuntado con fecha anterior a la apertura (no cuenta en los saldos)
  if (inicio) {
    const ant = rows.filter((r) => r.fecha < inicio && r.clase !== 'historico' && (r.origen === 'manual' || /^ext:/.test(r.origen || '')) && r.creado && String(r.creado).slice(0, 10) >= inicio && dinero(r).length);
    if (ant.length) add({ tipo: 'preapertura', nivel: 'aviso', clave: ant.map((r) => r.id).sort().join(','), ids: ant.map((r) => r.id), titulo: `${ant.length} movimiento${ant.length > 1 ? 's' : ''} con fecha anterior a tu apertura (${inicio})`, texto: 'Se apuntaron después de empezar con Financito pero tienen una fecha anterior, así que no mueven los saldos de los bancos. Si la fecha está mal, corrígela; si ya estaban dentro de tus saldos iniciales, bórralos o márcalos como correctos.' });
  }

  // 10. automáticos viejos sin confirmar
  const viejos = L.porConfirmar(hoy).filter((r) => dias(r.fecha, hoy) > 15);
  if (viejos.length) add({ tipo: 'sinconfirmar', nivel: 'aviso', clave: viejos.map((r) => r.id).sort().join(','), ids: viejos.map((r) => r.id), confirmar: true, titulo: `${viejos.length} automático${viejos.length > 1 ? 's' : ''} sin confirmar desde hace más de 15 días`, texto: 'No has dicho si pasaron de verdad. Si alguno no llegó a cobrarse (o fue otro importe), está descuadrando tus saldos.' });

  // 11. clases que no encajan con las cuentas
  for (const r of rows) {
    const kd = kind(r.debe); const kh = kind(r.haber);
    if (r.clase === 'traspaso' && (['gasto', 'ingreso'].includes(kd) || ['gasto', 'ingreso'].includes(kh))) add({ tipo: 'clase', nivel: 'info', ids: [r.id], titulo: 'Marcado como traspaso, pero es un gasto o un ingreso', texto: `Usa ${L.nombre(kd === 'gasto' || kd === 'ingreso' ? r.debe : r.haber)}. Cuenta en la PyG igualmente, pero el filtro de traspasos lo esconde.` });
    else if (r.clase === 'imprevisto' && kd !== 'gasto') add({ tipo: 'clase', nivel: 'info', ids: [r.id], titulo: 'Marcado como imprevisto, pero no es un gasto', texto: 'Solo los gastos pueden ser imprevistos. Este no cuenta en ese bloque.' });
    else if (kh === 'gasto' && kd === 'dinero' && r.clase !== 'ajuste') add({ tipo: 'alreves', nivel: 'info', ids: [r.id], titulo: '¿Devolución o al revés?', texto: `Entra dinero en ${L.nombre(r.debe)} desde la categoría ${L.nombre(r.haber)}. Está bien si es una devolución; si era un gasto, sale y entra están intercambiados y resta en vez de sumar.` });
    else if (kd === 'ingreso' && kh === 'dinero' && r.clase !== 'ajuste') add({ tipo: 'alreves', nivel: 'info', ids: [r.id], titulo: '¿Ingreso al revés?', texto: `Sale dinero de ${L.nombre(r.haber)} hacia ${L.nombre(r.debe)}. Si era un cobro, sale y entra están intercambiados.` });
  }

  // 12. correcciones grandes del cierre (esconden algo sin apuntar)
  for (const r of rows) {
    if (r.clase !== 'ajuste' && r.origen !== 'cuadre') continue;
    if (![r.debe, r.haber].some((c) => c === '659' || c === '759') || r.importe < 50) continue;
    add({ tipo: 'descuadre', nivel: 'info', ids: [r.id], titulo: `Corrección de ${eur(r.importe)} en el cierre de ${L.nombre(dinero(r)[0] || r.debe)}`, texto: 'Un descuadre así de grande suele ser un movimiento sin apuntar o uno apuntado en otra cuenta. Si lo encuentras, apúntalo y borra esta corrección.' });
  }

  const orden = { error: 0, aviso: 1, info: 2 };
  return out.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
}
