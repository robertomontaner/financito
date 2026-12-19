// Guía de Financito (ruta #/ayuda). Solo texto: qué hace cada parte y cómo se usa. Al cambiar una función, se actualiza aquí su guía.
let C = null;
export function initAyuda(ctx) { C = ctx; }

// captura de la app en modo demo (img/guia, se rehacen con tools/guia-capturas.cjs)
const fig = (n, pie) => `<figure class="ay-fig"><img loading="lazy" src="img/guia/${n}.jpg" alt="${pie}" width="390" height="700"><figcaption>${pie}</figcaption></figure>`;

export const GUIAS = [
  { id: 'empezar', e: '🚀', t: 'Empezar desde cero', html: `
    <p>Financito lleva tus cuentas con el método de los contables (cada movimiento sale de un sitio y va a otro), pero tú solo ves bancos, categorías y botones.</p>
    ${fig('inicio', 'Inicio: cómo va el mes de un vistazo')}
    <p>Una hoja nueva trae unos bancos y categorías básicos para que no empieces en blanco. Cámbialos por los tuyos:</p>
    <ol><li><strong>Tus bancos</strong>: en <a href="#/ajustes">Ajustes → Cuentas</a>, deja solo los que usas y añade los que falten. Marca cuál es la cuenta principal (donde cobras).</li>
    <li><strong>Saldos iniciales</strong>: en Ajustes → Datos, pon lo que tienes hoy en cada banco, lo que valen tus cosas y lo que debes. Desde ese día Financito sabe tu patrimonio.</li>
    <li><strong>Categorías</strong>: en Ajustes → Categorías, renombra, añade o esconde. Pocas y claras funcionan mejor que muchas.</li>
    <li><strong>Lo que se repite</strong>: nómina, alquiler, suscripciones… en Ajustes → Automático. Se apuntan solos cada mes y tú solo confirmas.</li></ol>
    <p>Para trastear sin miedo, entra primero con «Probar con datos de ejemplo» o usa el modo pruebas.</p>` },
  { id: 'apuntar', e: '➕', t: 'Apuntar un gasto, un ingreso o un traspaso', html: `
    <p>El botón <strong>+</strong> de abajo. Arriba eliges qué es:</p>
    ${fig('apuntar', 'Apuntar un gasto: importe, concepto, categoría y banco')}
    <ul><li><strong>Gasto</strong>: importe, concepto, categoría y con qué banco pagas.</li>
    <li><strong>Ingreso</strong>: lo que te entra y en qué banco.</li>
    <li><strong>Traspaso</strong>: mover dinero entre tus cuentas (ahorrar, invertir, sacar efectivo). No es gasto ni ingreso.</li>
    <li><strong>Compra de un bien</strong>: algo que conserva valor (coche, ordenador). No cuenta como gasto de golpe.</li></ul>
    <p><strong>Atajos</strong> (arriba, a la derecha): «★ Habituales» despliega lo que apuntas a menudo y lo rellena con un toque; al escribir el concepto salen solos los parecidos. «✨ Dímelo» despliega una caja donde escribes o dictas una frase como «ayer 23 € de cena con la Revolut» (con la IA activada). Abajo, «Compartir», «Pagar luego» y «Notas» se despliegan al tocarlos.</p>
    <p><strong>Casos especiales (en gasto):</strong></p>
    <ul><li><strong>Imprevisto</strong>: algo excepcional (una avería). Cuenta como gasto, pero aparte, para no estropearte la lectura del mes normal.</li>
    <li><strong>Compartir</strong>: si pagas tú y te devolverán una parte, o todo. Como gasto cuenta solo lo tuyo (nada, si te lo devuelven entero); el resto queda en «Te deben» y, cuando te lo den, lo cobras en Pendientes eligiendo dónde entra (efectivo o banco). No lo apuntes como ingreso: inflaría gastos e ingresos a la vez.</li>
    <li><strong>¿Aún no lo has pagado?</strong>: cuenta ya como gasto, pero no baja el banco hasta que lo des por pagado.</li>
    <li><strong>Pendientes</strong> (pestaña de Apuntar): todo lo que te queda por pagar, por cobrar y lo que te deben. ✓ lo liquida hoy; ✎ si fue otro importe, otro día u otro banco. Puedes hacerlo antes de que venza.</li></ul>
    <p>Tras guardar sale «Deshacer» unos segundos. Para corregir algo más tarde, tócalo en Movimientos.</p>` },
  { id: 'mes', e: '🗓️', t: 'Mes: el plan de tu dinero', html: `
    <p>En <a href="#/mes">Mes</a> decides qué haces con lo que entra: cuánto esperas ingresar, tus gastos fijos, cuánto apartas a cada cuenta («sobres») y cuánto ahorras o inviertes.</p>
    <div class="ay-flujo"><span>Ingresos</span><i>→</i><span class="p">Cuenta principal</span><i>→</i><div><span>Gastos fijos</span><span>Sobres para gastar</span><span>Ahorro e inversión</span></div></div>
    ${fig('mes', 'Mes: lo previsto, lo que ya ha pasado y lo que queda')}
    <ul><li>Cada mes tiene su plan. Uno nuevo se empieza copiando el anterior y los cambios solo afectan a ese mes.</li>
    <li><strong>Hacer el reparto</strong> apunta de una vez los traspasos del mes desde tu cuenta principal.</li>
    <li>En cada sobre ves cuánto llevas gastado y cuánto te queda.</li>
    <li><strong>Previsión</strong>: cuánto tendrá tu cuenta principal a fin de mes contando solo lo ya decidido (lo que falta por cobrar y por pagar). No adivina gastos.</li></ul>
    <p>Los <strong>límites por categoría</strong> («súper: 300 € al mes») se ponen en Informes y se ven en Inicio.</p>` },
  { id: 'campana', e: '🔔', t: 'La campanita: confirmar y avisos', html: `
    <p>Todo lo que Financito apunta solo (automáticos, cuotas de un préstamo) queda pendiente hasta que confirmas que pasó de verdad. Puedes confirmarlo, cambiarle el importe o descartarlo.</p>
    ${fig('campana', 'La campanita: lo que espera tu confirmación')}
    <p>También te avisa de: pagos o cobros pendientes que vencen, recordatorios tuyos, el reporte del mes anterior y el cierre de saldos mensual.</p>` },
  { id: 'importar', e: '⇪', t: 'Importar el extracto del banco', html: `
    <p>En Movimientos → «⇪ Importar». Eliges la cuenta y el archivo que descargas de tu banco (CSV o Excel casi siempre).</p>
    ${fig('importar', 'Importar: eliges el banco y subes el archivo')}
    <p>Financito compara cada línea con lo que ya tienes apuntado:</p>
    <ul><li>Lo que coincide se enlaza solo.</li><li>Lo parecido te lo pregunta («¿es este?»).</li><li>Lo nuevo te propone categoría y tú decides: añadir, cambiar o ignorar.</li></ul>
    <p>Nada se guarda hasta «Aplicar», y volver a subir el mismo archivo no duplica. Con «📌 Recordar siempre» creas una regla para ese concepto. Con la IA activada, un botón le pide categoría para los que la app no sabe clasificar.</p>` },
  { id: 'cierre', e: '🏦', t: 'Cierre de saldos: que cuadre con el banco', html: `
    <p>En <a href="#/diario">Movimientos</a> → pestaña Cierres. Pones el saldo real de cada cuenta y Financito te enseña la diferencia con lo apuntado. Antes de guardar ves a dónde irá cada diferencia: un descuadre (algo que se te olvidó apuntar) o, en inversiones, lo que ha subido o bajado el mercado.</p>
    ${fig('cierre', 'Cierres: escribes el saldo real de cada cuenta')}
    <p>Hazlo una vez al mes: es lo que mantiene los números fiables. Solo se revisan las cuentas que rellenes.</p>` },
  { id: 'informes', e: '📊', t: 'Informes y gráficos', html: `
    <div class="flowmap small"><span>Apuntar</span>→<span>Diario</span>→<span>Mayor</span>→<span>PyG</span>+<span>Balance</span></div>
    <ul><li><strong>PyG</strong>: ingresos (en verde) menos gastos (en amarillo, con un tono por bloque: fijos, variables, imprevistos). Con «⚙ Personalizar la tabla» eliges las columnas: comparar con el mes anterior, «En el año», todos los meses del año, comparar con el año anterior, y con qué vista se abre. Se guarda en tu hoja. Debajo, qué has hecho con tu ahorro y cómo han ido tus inversiones.</li>
    <li><strong>Balance</strong>: lo que tienes, lo que debes y tu patrimonio neto, mes a mes.</li>
    <li><strong>Reporte</strong>: resumen del mes (o del año) listo para imprimir.</li>
    <li><strong><a href="#/graficos">Gráficos</a></strong>: en qué se va el dinero y de dónde entra. Toca una categoría o un banco para verla con lupa.</li></ul>
    <p>El detalle contable está en <a href="#/diario">Movimientos</a>, en las pestañas de arriba: <strong>Diario</strong> (cada movimiento con la cuenta que recibe y la que entrega), <strong>Mayor</strong> (lo mismo, cuenta por cuenta, con su saldo) y <strong>Cierres</strong> (cuadrar con el banco).</p>
    ${fig('pyg', 'PyG: ingresos, gastos por bloques y ahorro')}
    ${fig('graficos', 'Gráficos: cómo se reparte lo que entra')}
    ${fig('mayor', 'Mayor de una cuenta: cada movimiento con su contrapartida')}
    <p>En Inicio, «Salud financiera» resume tasa de ahorro, colchón y patrimonio con un semáforo.</p>` },
  { id: 'metodo', e: '🧭', t: 'Las ideas del método', html: `
    <ul><li><strong>Invertir no es gastar</strong>: lo que metes a invertir es ahorro que cambia de sitio, un traspaso.</li>
    <li><strong>Lo que sube o baja el mercado va aparte</strong>: no es ingreso ni gasto tuyo, para que puedas leer tus hábitos sin ruido.</li>
    <li><strong>Los imprevistos, en su bloque</strong>: cuentan, pero no mezclados con el gasto corriente.</li>
    <li><strong>Mes es caja; Informes es contabilidad</strong>: en Mes ves movimientos de dinero entre cuentas; en Informes, gastos e ingresos de verdad.</li>
    <li><strong>Un gasto es del mes en que lo haces</strong>, aunque lo pagues después.</li></ul>` },
  { id: 'inversiones', e: '📈', t: 'Inversiones', html: `
    <p>La sección <a href="#/inversiones">Inversiones</a> es un seguimiento aparte: por cada inversión, cuándo entraste, cuánto pusiste y cuánto vale. Calcula beneficio y rentabilidad anual.</p>
    <ul><li><strong>A mano</strong>: «+ Nueva inversión», y «Actualizar valor» cuando te acuerdes.</li>
    <li><strong>Desde un extracto</strong> (Trade Republic o MyInvestor): junta las compras de cada fondo o acción; puedes ver cada compra, descartar las que no sean y corregir antes de añadir.</li></ul>
    <p>No toca tu contabilidad. Para que tu patrimonio refleje lo que valen, usa el cierre de saldos con tu cuenta de inversión.</p>` },
  { id: 'ia', e: '✨', t: 'Asistente con IA', html: `
    <p>Opcional. Funciona con <strong>tu propia clave</strong> de Anthropic (Claude) o de OpenAI (GPT); sin ella, el resto de la app funciona igual.</p>
    ${fig('asistente', 'El asistente: preguntas sobre tus números')}
    <p><strong>Activarlo:</strong></p>
    <ol><li>Crea una cuenta en console.anthropic.com (Claude) o usa la de platform.openai.com (GPT), con algo de saldo (con unos pocos dólares hay para mucho) y un límite de gasto mensual. La suscripción de ChatGPT o de Claude no vale: tiene que ser saldo de la API.</li>
    <li>Crea una clave de API solo para Financito.</li>
    <li>En <a href="#/ajustes">Ajustes → Datos → Asistente con IA</a>, pégala. Financito reconoce de quién es y elige solo el modelo barato más reciente; puedes cambiarlo. Para pasar de un proveedor a otro, pega la otra clave.</li></ol>
    <p><strong>Qué hace:</strong></p>
    <ul><li><strong>Preguntas sobre tus números</strong> (botón ✨ abajo a la derecha): comparar periodos, cuánto gastas en algo, «¿me lo puedo permitir?», que te explique el mes. Las cuentas las hace Financito; la IA las busca y te las cuenta. También usa las calculadoras: si le preguntas si puedes comprar algo, puede hacerte unas preguntas (cuánto lo necesitas, cuántos días llevas queriéndolo…) y pasarlo por el filtro anti-impulso.</li>
    <li><strong>Apuntar con una frase</strong>: «✨ Dímelo» en Apuntar. Rellena el formulario y tú pulsas Guardar.</li>
    <li><strong>Importador</strong>: propone categoría para lo que la app no reconoce. Tú validas.</li>
    <li><strong>Previsión de gastos</strong> (en Calculadoras): estima lo que te falta por gastar en cada categoría.</li></ul>
    <p>El asistente se abre <strong>a pantalla completa</strong>: el chat ocupa todo, la caja de escribir (y el micrófono) queda siempre abajo y sales con «‹ Salir», arriba a la izquierda.</p>
    <p><strong>Lo que conviene saber:</strong></p>
    <ul><li>La clave se guarda en tu hoja privada de Google, no en la app. No sale en las copias que descargas.</li>
    <li>Tu pregunta y los datos necesarios para responderla se envían al proveedor de tu clave (Anthropic u OpenAI).</li>
    <li>Coste orientativo con el modelo barato: un apunte, unos 0,0001 $; una pregunta, entre 0,0005 $ y 0,002 $. Con 1 $ hay para unas mil preguntas o diez mil apuntes. Cada vez te dice los tokens usados y el coste aproximado en dólares, como el panel de tu proveedor.</li>
    <li>Puede equivocarse al interpretar; por eso nunca guarda nada sola. No es un asesor financiero.</li></ul>` },
  { id: 'seguridad', e: '🛟', t: 'Copias, modo pruebas y sin conexión', html: `
    <ul><li><strong>Dónde están tus datos</strong>: en una hoja de Google Sheets tuya y privada. Financito no tiene servidor propio.</li>
    <li><strong>Copia de seguridad</strong> (Ajustes → Datos): un duplicado en tu Drive o un archivo para descargar. Hazla antes de cambios grandes.</li>
    <li><strong>Modo pruebas</strong>: trabajas sobre una copia en este navegador. Si te gusta el resultado, «Pasar a mi hoja»; si no, sales y no ha pasado nada.</li>
    <li><strong>Revisión de errores</strong>: busca duplicados, importes raros y descuadres grandes.</li>
    <li><strong>Sin conexión</strong>: la app abre con los últimos datos y deja apuntar; se envía solo al volver la red. Editar y borrar necesitan conexión.</li>
    <li><strong>Dos dispositivos</strong>: si cambias algo en uno mientras el otro está abierto, Financito avisa en vez de pisarlo.</li></ul>` },
  { id: 'calc', e: '🧮', t: 'Calculadoras', html: `
    <p>En Inicio → <a href="#/calc">Calculadoras</a>: ¿me lo puedo permitir?, filtro anti-compra impulsiva, amortizar hipoteca o invertir, interés compuesto, libertad financiera y previsión de gastos. Parten de tus datos, pero no escriben nada en tu hoja.</p>
    <p><strong>Simulador de mes</strong> (primera pestaña, y botón «🧮 Simular» en Mes): un mes «de papel» para probar cambios antes de que pasen, como una mudanza. Empieza con cinco categorías (ingresos, aporte a casa, necesidades propias, ahorro y variables) que puedes renombrar, borrar o ampliar con el ✎ de cada una y «＋ Añadir categoría»; al crearla eliges si cuenta como ingreso, necesidad, ahorro o gasto personal. En cada línea pones el concepto, la cantidad, cada cuánto se paga (mensual, trimestral, semestral, anual) y, si es un gasto de todos, el total y entre cuántos: Financito lo pasa a lo que te toca al mes. Arriba ves lo que te queda, el peso de cada bloque y la regla 50 / 30 / 20. Puedes tener varios <strong>escenarios</strong> («Ahora», «Cuando me mude»), duplicarlos y compararlos. Al añadir una línea salen sugerencias con tus medias reales, por si quieres copiarlas. Es la única calculadora que guarda datos: van a una pestaña aparte de tu hoja («Simulador») y no tocan tus movimientos.</p>
    <p><strong>Previsión de gastos:</strong> eliges qué prever (lo que queda de mes, este mes y los dos siguientes, o lo que queda de año) y en qué basarte (los 3 últimos meses, este año, los 12 últimos o todo). Debajo puedes <strong>basarte también en los mismos meses de otros años</strong> tocando uno o varios años: diciembre tendrá en cuenta también cómo fueron esos diciembres. Con «Solo los mismos meses de otros años», cuentan solo los años que marques. Financito te da lo que falta por gastar en cada categoría «por tu media»; con la IA activada, un botón le pide que lo afine mirando el ritmo del mes, la tendencia y la época del año. Es una estimación.</p>` },
];

const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function viewAyuda() {
  const { $, $$, view, esc, S } = C; S.ayudaAbierta ??= '';
  const pinta = (q = '') => {
    const nq = norm(q).trim(); const lista = nq ? GUIAS.filter((g) => norm(`${g.t} ${g.html.replace(/<[^>]+>/g, ' ')}`).includes(nq)) : GUIAS;
    $('#aylist').innerHTML = lista.map((g) => `<details class="card ayuda" data-g="${g.id}" ${nq && lista.length <= 2 || S.ayudaAbierta === g.id ? 'open' : ''}><summary><span class="pk-ic">${g.e}</span><strong>${esc(g.t)}</strong></summary><div class="ay-body">${g.html}</div></details>`).join('') || '<div class="empty">No hay ninguna guía con eso. Prueba con otra palabra.</div>';
    $$('#aylist details').forEach((d) => { d.ontoggle = () => { if (d.open) S.ayudaAbierta = d.dataset.g; else if (S.ayudaAbierta === d.dataset.g) S.ayudaAbierta = ''; }; });
  };
  view().innerHTML = `<p class="small muted" style="margin-top:0">Cómo se usa cada parte de Financito. Toca un tema para abrirlo.</p>
    <input id="ayq" type="search" placeholder="Buscar en la guía…" autocomplete="off" style="margin-bottom:10px" aria-label="Buscar en la guía"><div id="aylist"></div>`;
  $('#ayq').oninput = (e) => pinta(e.target.value);
  pinta();
}
