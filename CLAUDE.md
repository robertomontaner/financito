# Financito: notas para seguir desarrollando

Este documento sirve para que una sesión nueva (persona o Claude) retome el proyecto sin releer el historial. Léelo entero antes de tocar código.

> El repositorio es **público**. Nunca subas datos personales (movimientos reales, saldos, nombres de terceros, importes de nóminas). Los ficheros de migración van fuera del repo; `.gitignore` ya excluye `*.tsv`, `migracion*.json` y `libro-*.json`.

## Qué es

Webapp de contabilidad personal de doble partida, al estilo del PGC español, con estos grupos:
- 1: patrimonio y deudas
- 2: bienes
- 5: bancos
- 6: gastos
- 7: ingresos

Cómo está montada:
- **Sin servidor y sin build.** Es HTML, CSS y JS (módulos ES) servidos por GitHub Pages: <https://robertomontaner.github.io/financito/>.
- **Datos:** una hoja de Google Sheets privada del usuario, a la que se accede con OAuth de Google. El scope es `drive.file`, y la hoja se localiza por la appProperty `financito`.
- **Uso:** sustituye a la base de gastos que el usuario tenía en Notion. Es a la vez formulario para apuntar y visualización.
- **Idioma:** todo en castellano, también los mensajes y comentarios del código.

## Ficheros

| Fichero | Qué hay |
|---|---|
| `index.html` | Esqueleto: topbar, `#view`, barra inferior (Inicio, Mes, +, Movimientos, Informes), `#modal-root`, `#picker-root`, `#toast` |
| `js/config.js` | `GOOGLE_CLIENT_ID` (público por diseño) |
| `js/store.js` | `auth` (OAuth implícito por redirección), `SheetsStore` (API v4 de Sheets), `LocalStore` (modo demo en localStorage `demo_db`) y `seedDemo` |
| `js/model.js` | Esquema `TABLES`, plan de cuentas inicial y la clase `Libro`, con todos los cálculos contables. No toca el DOM |
| `js/app.js` | Toda la interfaz (≈2000 líneas, por secciones; ver mapa abajo) |
| `js/importar.js` | Importadores (ruta `#/importar`): extractos bancarios y asistente «con Claude». Recibe las utilidades de app.js con `initImport(ctx)`; ver sección abajo |
| `css/app.css` | Estilos con tokens en `:root` y modo oscuro por `prefers-color-scheme`. Incluye los estilos de impresión del reporte |
| `js/revision.js`, `js/calc.js` | Motor de la revisión de errores y calculadoras |
| `js/invext.js`, `js/ia.js` | Inversiones desde extractos de bróker y asistente con IA |
| `sw.js` | Service worker: red primero con `cache: 'no-cache'` y caché de respaldo. **Sube el número de `CACHE` (`financito-vN`) y `VERSION` en app.js en cada cambio publicado** |

### Mapa de `js/app.js`

Las líneas son aproximadas. Busca por el nombre de la función.

- **Utilidades:** `$`, `$$`, `esc`, `toast`, `fail`, `cls`
- **Selector de cuentas:**
  - `pickerField`, `bindPickers` y `openPicker`: hoja con buscador, «más usadas» y «Crear «x»».
  - `emojiFor`: emoji según la cuenta.
- **Datos y formularios:**
  - `reload({automations})` recarga la hoja y rehace `S.libro`. Si se pide, genera las automatizaciones pendientes.
  - `setConfig`, `newEntry(fields)` (fila de Diario), `migrar()`.
  - `formModal`, `fieldHtml`, `readForm`, `openModal`, `closeModal`.
- **Arranque y sesión:**
  - `boot`: si el token ha caducado y ya hubo login, hace un login silencioso con `prompt=none`.
  - `keepSession`: renueva el token 5 minutos antes de caducar si el usuario no está escribiendo, y al volver a la pestaña. Guarda `login_hint` a partir de Drive `about`.
- **Router:** `ROUTES` y `render()`. Las rutas son `inicio`, `mes`, `apuntar`, `diario`, `informes`, `ajustes`, `graficos`, `inversiones` e `importar` (esta última se abre desde Movimientos «⇪ Importar» y desde Ajustes → Datos).
  - Las tres últimas cuelgan de iconos de la topbar.
  - `#view.wide` (1180 px) se usa en informes, gráficos e inversiones.
  - En escritorio (≥ 1000 px), Inicio, Mes y Ajustes van a dos columnas: `colsLayout` (un MutationObserver sobre `#view`) mete las tarjetas en `.cols2` (CSS `columns: 2`) y deja arriba, a todo el ancho, la cabecera (`.periodbar`, banners, `.mes-estado`, `.kpis`, `h1`); cada `h2` viaja con su tarjeta. En el móvil no se toca nada.
- **Inicio:** `viewInicio`.
- **Apuntar:** `viewApuntar` con plantillas de gasto (con casilla «Imprevisto»), ingreso, traspaso, compra de activo y libre. `editEntry` sirve para editar.
- **Mes (plan de caja):** los ingresos automáticos (recurrentes con haber 7xx) salen en Ingresos como previstos (devengados) aunque aún no hayan llegado (`planMes` los añade con `auto: true`). Si el plan tiene además una línea manual de esa fuente, esa línea se toma como la estimación total y solo conserva lo que exceda de los automáticos («Otros de …»); si no queda nada, se oculta. Se tocan igual que un fijo (`fijoMes`). En los sobres, «gastado» no cuenta imprevistos ni correcciones del cierre (`ajuste`). La línea del sobre lo explica con frase completa («de los X € de este mes llevas Y gastados · te quedan Z · saldo en la cuenta») y una ayuda bajo «Para gastar». `viewMes`, `fijoMes` (importe especial solo para un mes), `copiarPlan`, `juntarRepetidas`, `editLinea`, `cfgMes`, `hacerReparto` y `deshacerReparto`. Arriba sale el estado de los traspasos del mes (`planMes().estado`: `hecho`, `pendiente`, `sin` o `previo`); los meses que empiezan antes de `inicio` se dan por hechos, porque se repartieron fuera de la app.
- **Movimientos:** `viewDiario`, con cuatro pestañas arriba (`MOV_TABS`, `S.movTab`; decisión del usuario, v68): **Movimientos** (la lista), **Diario** (`infLibro`), **Mayor** (`infMayor`, `mayorCuenta`) y **Cierres** (`infCuadre`, el cierre de saldos; todo lo que antes iba a Informes → Bancos pone `S.movTab = 'cuadre'` y va a `#/diario`). Ya no están en Informes; se pintan en `#inf` igual que antes. Desde el Balance, tocar una cuenta lleva a Movimientos → Libro mayor.
- **Informes** (`INFORMES` = PyG, Balance, Reporte; ayuda plegable `INF_HELP`). Las funciones `infLibro`, `infMayor` e `infCuadre` de abajo viven ahora en Movimientos:
  - `infLibro`: libro diario; cada asiento es una fila: [fecha + concepto] | debe | haber, con etiqueta Balance o PyG y el sentido del movimiento (sin número de asiento, decisión del usuario).
  - `infMayor`:
    - Vista por defecto: «Sumas y saldos», con emoji, nombre y código del plan en cada cuenta (decisión del usuario).
    - Alternativa: «Cuentas en T», con las cuentas agrupadas por tipo; al tocar un apunte se iluminan sus dos mitades.
  - `mayorCuenta(code)`, el mayor de una cuenta:
    - Vista por defecto «Con su pareja»: cada movimiento con la cuenta del debe y la del haber, con la cuenta propia resaltada. Es lo que el usuario quería.
    - Alternativa: «T clásica». Cada línea lleva su contrapartida («a Revolut Ana» / «de Nómina», `.t-contra`; el usuario no quiere un mayor sin contrapartidas). Debajo de la T, «La otra mitad de estos movimientos, por cuenta» (`enfrente`): las contrapartidas sumadas por cuenta, cada una en su lado (pedido del usuario: ver de dónde resta).
    - Debajo, tabla con saldo acumulado.
  - `asientoTip` y `bindTips`: tooltip ⓘ con el asiento completo, marcando Balance o PyG y el sentido (`AREA`, `MOVE`).
  - `infPyG`: bloques fijos, variables, imprevistos y financieros, más la fila «Ahorro sin imprevistos». Debajo, «Qué has hecho con tu ahorro» (`aplicacionHtml`, con `Libro.aplicacion(from, to)`): el resultado repartido en inversiones, fondo, bancos, bienes, deudas y sin banco. Cuadra siempre con ingresos − gastos; si el resultado es negativo, la línea de bancos sale en negativo (sale de ahorros anteriores).
  - `infBalance`: arriba el balance de situación en dos mitades (`balanceSheetHtml`): activo | pasivo + patrimonio neto, con bloques por grupo y el desglose de cada cuenta (el PN se desglosa en patrimonio inicial y ahorro acumulado). Tocar una cuenta abre su mayor. Debajo, la tabla mes a mes.
  - PyG y Balance llevan € y la cruz de lectura `crosshair` al pasar el ratón.
  - **Invertido:** las cuentas con grupo «Inversiones» (`Libro.isInv`; se marcan en Ajustes → cuenta → Tipo «Inversión») cuentan como inversión. `Libro.invertido(from, to)` suma el dinero nuevo traspasado a ellas, sin revalorizaciones. Sale en Inicio, PyG, Gráficos y el reporte. Lo que se mete a invertir es un traspaso, nunca un gasto.
  - `infCuadre`: «Cierre de saldos». Por defecto a hoy, contra todo lo apuntado (decisión del usuario: es un «refresco» de descuadres, no un cierre de fin de mes). Se puede poner otra fecha («saldos a fecha de», `S.cuadreFecha`) y es parcial: solo se revisan las cuentas que se rellenan (`S.cuadreVals` guarda lo escrito al cambiar la fecha). Las cuentas cerradas (`activa` 0, ojo: en la hoja llega como texto «0») no salen salvo que tengan saldo. Avisa de los automáticos sin confirmar con fecha hasta el cierre (descuadran si aún no pasaron). «Traspasos que no apuntaste» (`S.cuadreTras`): se añaden a mano o aceptando la sugerencia (una cuenta con falta y otra, preferentemente de inversión, con sobra), se apuntan como traspaso antes de calcular las diferencias; típico: efectivo de Trade → invertido. El usuario mete el saldo real de cada banco, ve antes de guardar a qué cuenta irá cada diferencia (659/759, o 663/763 en inversiones) y se crea el asiento de corrección. Debajo, «Cierres hechos» (`cierresHechos`, `cierreHtml`): por fecha, Financito vs banco, diferencia y a dónde fue (enlace al movimiento).
  - `infReporteAnual` (selector Mes | Año de la barra de periodo dentro de Reporte; decisión del usuario: sin pestaña nueva): 2 páginas A4 con KPIs del año, tabla mes a mes por bloques, «Tus inversiones» del año, gastos e ingresos por categoría frente al año anterior y «Para contrastar con la renta» (solo listado de lo apuntado: intereses y dividendos, intereses de hipoteca, dinero metido/sacado de inversiones; no calcula nada fiscal).
  - `infReporte`: reporte de 3 páginas A4 (resumen · el mes en detalle: PyG con mes, mes anterior, media 12 m y año, imprevistos dentro y «Aparte» con inversiones y descuadres · evolución y patrimonio), impreso con `window.print()` y estilos `@media print`.
- **Gráficos** (`viewGraficos`), en dos modos (decisión del usuario: que todo sume y sea conexo):
  - Barra común: rangos en `RANGOS` con ‹ ›, «🔍 Categoría», «🔍 Banco» y «Con imprevistos» (**desactivado por defecto**; solo afecta a la composición del gasto, no al ahorro). También «Con variación de inversiones» (`g.rev`, desactivado por defecto): mete las revalorizaciones 663/763 como gasto/ingreso; los descuadres 659/759 van siempre aparte.
  - **Panorama** (sin filtros), una sola historia que cuadra:
    - indicadores: ingresos, gastos (todos, diciendo cuánto son imprevistos), ahorro = ingresos − gastos y «de ello, invertido». Se comparan con la media de los 12 meses anteriores escalada al periodo (`gRefs`, `cmp`).
    - «Cómo se reparte lo que entra»: cascada en HTML (`.wf-*`): ingresos − cada bloque (`BLQ_DEF`) = ahorro, y debajo a dónde fue ese ahorro con `Libro.aplicacion` (`APL_DEF`), que suma lo mismo. Tocar un tramo de gasto filtra «En qué se va» por ese bloque (`g.blq`).
    - «Entra y sale» siempre por meses (decisión del usuario): los del periodo y, si son menos de 6, los anteriores en tono claro para dar contexto; ingresos frente a gastos apilados por bloque con los mismos colores, «En qué se va», «De dónde entra», ahorro acumulado («Repartido por días» por defecto, `g.rep`), «Desde dónde pagas», imprevistos y patrimonio.
    - Revalorizaciones y descuadres del cierre (659/759/663/763, `AJ` y `gMovsReal`) no entran en ingresos, gastos, «En qué se va», «De dónde entra» ni «Entra y sale»: en la cascada van como tramos aparte después del ahorro («± Variación de inversiones», «± Descuadres» → «= Resultado total», que es lo que suma `Libro.aplicacion`).
    - Tocar una categoría o un banco entra en lupa.
  - **Lupa** (`g.cat` y/o `g.banco`): franja «Viendo solo…» con «✕ Quitar lupa»; indicadores (gastado, frente a la media de 12 meses, hace un año, límite del mes o saldo del banco); barras de los últimos 12 meses con media y límite; «Dónde se va» agrupado por concepto (`conceptoKey`); desde qué banco se paga (o en qué categorías, si es lupa de banco); lista de movimientos.
  - Cubetas (`gBuckets`): por día hasta 14 días, por semana hasta 130, luego por mes.
  - Paleta categórica fija en `VIZ`, validada para daltonismo. Chart.js 4.4.1 se carga desde cdnjs.
- **Cambio de banco** (`cambioBanco`): asistente que hace el traspaso del saldo y mueve a la cuenta nueva:
  - recurrentes y préstamos;
  - RepartoMes desde ese mes, la plantilla de Reparto y Presupuesto;
  - la cuenta principal o de fondo en Config.

  Al final oculta la cuenta antigua.
- **Inversiones** (`viewInversiones`, `invCalc`, `xirr`, `invTotals`, `editInversion`, `invQuick`): seguimiento aparte de la contabilidad, con t0, v0 y el valor actual o de venta.
  - Calcula beneficio, rentabilidad, CAGR y TIR (XIRR por bisección) de abiertas, cerradas y el total.
  - **Desde un extracto** (botón «⇪ Desde un extracto», `invDesdeExtracto` en app.js; motor puro en `js/invext.js`: `operacionesDeTabla`, `posiciones`, `cruzar`, `filaInversion`): lee compras, ventas y dividendos del CSV de Trade Republic (columnas `type`, `shares`, `price`, `amount`, `fee`, `tax`) o de los movimientos de la cuenta de MyInvestor («NOMBRE @ títulos»; no distingue venta de dividendo: se supone por importe, < 20 % del mayor = dividendo, y el usuario lo corrige). Junta por valor con coste medio: una fila «vendida» (todo lo vendido) y otra «abierta» (lo que queda, con valor = títulos × precio de la última operación si el extracto trae precio). Fecha de entrada = media de las compras ponderada por importe. Dividendos netos solo en notas. Si faltan compras anteriores al extracto (`faltan`), el usuario pone invertido y fecha. Columna `Inversiones.origen = ext:<broker>:<isin o nombre>:a|c`: al volver a subir no duplica; propone actualizar (desmarcado por defecto) sin pisar nombre, tipo, cuenta ni un valor actual más reciente. No toca el Diario. **MyInvestor, afinado con un extracto real de 2021-2025 (v61):** el concepto viene cortado a 30 letras, así que los títulos solo valen si el concepto mide menos de 30; los fondos se reconocen por «@» o por el nombre (mayúsculas, ≥ 28 letras y palabra de `FONDO`; se descartan si no tienen ninguna compra) y se siguen **por importe** (`sinTit`: las aportaciones suman y una venta se toma como venta de todo); las clases «INS»/«INV» del mismo fondo se juntan; depósitos = «APERTURA DEP.: nº» + «INTERESES DEP.: nº» (vuelve capital + intereses) → posición cerrada tipo depósito. Los demás cargos se ofrecen en «¿Falta alguna?» (`otros`, `incluir`) para marcarlos como inversión (cripto, crowdfunding). Sin probar: reembolsos de fondos (no había ninguno en la muestra). **Vista previa «en vivo» (v62, pedido del usuario: contrastar con la app del banco antes de dar de alta):** cada tarjeta despliega sus movimientos (fecha, tipo, títulos y precio si los hay, importe) con casilla para descartar los que no sean de esa inversión (`st.fuera`; las posiciones se recalculan), y deja corregir invertido, fecha de entrada y «valor hoy» antes de añadir (`st.man`; vacío = lo del extracto). Si se desmarcan todos, queda una fila «Restaurar».
- **Ajustes** (`viewAjustes`): pestañas `AJ_TABS` (Cuentas, Automático, Categorías, Datos; la última abierta se recuerda en `aj_tab`). En Cuentas, en el móvil sale una cuadrícula (`AJ_SECS`: Bancos, Inversiones, Lo que tengo, Lo que debo) y al tocar se abre esa sección (`S.ajSec`, «‹ Cuentas»); en escritorio (`DESK`) salen las cuatro a dos columnas. «Cambiar de banco» y «Cuenta principal» solo en Bancos; activos amortizables dentro de Lo que tengo y préstamos dentro de Lo que debo. Datos: copia de seguridad (`copiaSeguridad('drive'|'xlsx'|'json')`; Drive usa `SheetsStore.copiaDrive`, que duplica la hoja con appProperty `financito: '0'` para que la app no la abra; guarda Config `ultima_copia` y Inicio avisa si pasan 30 días), importar, revisión, modo pruebas, saldos iniciales y sesión. Icono de la topbar: reguladores en SVG (decisión del usuario, opción A). Qué hay en cada sitio:
  - **Cuentas:** Mis cuentas (con «⇄ Cambiar de banco…» y «★ Cuenta principal…», que abre `cfgMes`; la principal y la de fondo llevan su chip) y Categorías.
  - **Automatizaciones:** `editRecurrente`.
  - **Activos y préstamos:** `editActivo` y `editPrestamo` (este último con `participacion`, la parte del usuario en una hipoteca compartida).
  - **Datos:**
    - `apertura`: saldos iniciales, que fijan Config `inicio`;
    - plan contable avanzado (`editCuenta`);
    - importar y exportar JSON (`importar`, `exportar`). El JSON de importación admite `Cuentas`, `Diario`, `Activos`, `Inversiones`, `Recurrentes` (por id: actualiza o añade) y `Config` (objeto clave → valor).
- **Recordatorios** (pestaña `Recordatorios`: `id, texto, fecha, repetir, notas, hecho, borrado`; `editRecordatorio`, `siguienteFecha`, `calendarUrl`, `notificarRecordatorios`): en Ajustes. Salen en la campanita el día que toca (✓ avanza a la siguiente fecha si se repite, «+1 día» pospone). Avisos del sistema con la Notification API al abrir/volver a la app (no hay servidor, así que no hay push real); para avisos con la app cerrada, botón 📅 que crea el evento en Google Calendar con RRULE.
- **Modo pruebas** (`PruebaStore` en store.js; `entrarPrueba`, `pintarFranjaPrueba`, `verCambiosPrueba`, `aplicarPrueba` en app.js): copia de los datos en localStorage (`prueba_base` = foto inicial, `prueba_db` = copia de trabajo, `prueba` = marca). `boot` entra en él si está activo (no necesita token). Franja fija `#prueba-bar` con nº de cambios, «Ver», «Pasar a mi hoja» y «Salir» (descarta). `PruebaStore.cambios()` compara tabla a tabla por posición; `aplicar(real)` busca cada fila cambiada por su clave (`id`, `codigo` en Cuentas, `clave` en Config) y no la pisa si en la hoja real cambió mientras tanto (conflicto); las nuevas se añaden. Se entra desde Ajustes → Datos o desde el importador.
- **Revisión** (Ajustes → Datos → Revisión, ruta `#/revision`: `viewRevision` + `infRevision`; motor puro en `js/revision.js`, `revisar(L)`): hallazgos con nivel `error`/`aviso`/`info` y `key` estable: cuentas que no existen, sin fecha, importe ≤ 0 o con más de 2 decimales, misma cuenta en debe y haber, fechas imposibles, duplicados (mismas cuentas e importe, ≤ 3 días; no si ambos están conciliados con líneas distintas), manual/importado que pisa un automático (mismo banco y sentido, importe ± máx(3 €, 15 %), ≤ 12 días, misma contrapartida o concepto parecido), automático u extracto repetido, recurrentes parecidos solapados o con cuentas cerradas/inexistentes, préstamos desde cuenta cerrada, cuentas cerradas con saldo, bancos en negativo (peor saldo de fin de día), apuntes manuales con fecha anterior a `inicio`, automáticos sin confirmar > 15 días, clases incoherentes / ¿al revés?, correcciones del cierre ≥ 50 €. «No es un error» guarda la `key` en Config `revision_ok` (una por línea). Aviso en Inicio si hay errores o avisos.
- **Conflictos y deshacer:** `SheetsStore.load` guarda una foto de cada fila (`_snap`, `firma`); `update` relee las filas que va a escribir y, si alguna no coincide con la foto, lanza `ConflictError` sin guardar nada. `fail` lo trata recargando y avisando. Al volver a la pestaña tras más de 1 minuto se recargan los datos (solo en Inicio, Mes, Movimientos y Gráficos, sin modal abierto ni campo enfocado). `toastUndo(msg, fn)`: aviso con «Deshacer» durante 8 s al apuntar, editar o borrar un movimiento (`editEntry`, Apuntar y Revisión).
- **Sin conexión** (`cacheDb`, `cola`, `OfflineStore` en store.js; `startOffline`, `sinRed`, `pintarFranjaOffline`, `sincronizarColaAntes` en app.js): cada `reload` en modo Google guarda una copia en localStorage (`cache_db`). Si al arrancar no hay red (o falla la carga), la app abre con esa copia (`S.store.kind === 'offline'`, franja `#offline-bar`): se puede apuntar (va a la `cola`, solo altas de Diario y Cuentas) y se ve al instante; editar, borrar y ajustes dan error claro. Sin automáticos mientras tanto. Al volver la red (evento `online` → recarga), `cola.enviar` manda lo pendiente antes de la primera carga, sin duplicar por id. Si la red cae justo al guardar en Apuntar, pasa a la cola.
- **Habituales en Apuntar** (`habituales(tipo)`, `gestionarHabituales`; gasto e ingreso): se aprenden del historial manual de 6 meses agrupando por `conceptoKey|debe|haber` (≥ 2 veces), puntuando por recencia y por el mismo día de la semana. Un toque rellena concepto, categoría, banco y el último importe (seleccionado para cambiarlo). Al escribir el concepto salen los «Parecidos». Fijar/ocultar en Config `fav_fijos` / `fav_ocultos` (claves, una por línea).
- **Salud financiera** (`Libro.salud()`, `saludHtml` en Inicio): tasa de ahorro, colchón (líquido ÷ gasto medio), gastos fijos ÷ ingresos, deuda ÷ activo, libertad financiera (4 % de lo invertido ÷ gasto anual) y variación del patrimonio, sobre los últimos meses completos (hasta 12), sin 659/759/663/763. Semáforo orientativo y explicación al tocar.
- **Informe del mes en la campanita** (`reportePendiente`): desde el día 1 avisa de que el reporte del mes anterior está listo, hasta que se abre (Config `reporte_visto`).
- **Gastos compartidos** (cuenta puente `CTA.meDeben` = 440): en Apuntar → gasto, «¿Lo compartes?» con «Me devolverán €» (y «La mitad»). Se guardan dos filas con el mismo `asiento`: el gasto por tu parte y 440 ← banco (clase traspaso) por lo que te deben. Inicio enseña «Te deben X» (`pendientesHtml`) con «Me lo han devuelto» (`cobrarMeDeben`: banco ← 440). En el importador, 440 se puede elegir como contrapartida de un cobro.
- **Automáticos «cuando lo confirme»** (`Recurrentes.modo = 'confirmar'`, solo gasto e ingreso; por defecto vacío = como siempre): `Libro.pendientes` genera el devengo contra `CTA.pagar` (411, pasivo) o `CTA.cobrar` (431, activo) en vez del banco. Al dar ✓ en la campanita, `Libro.liquidacion(r)` crea el pago/cobro real con fecha de hoy (`origen liq:<id>`, clase traspaso) contra el banco de la automatización. Las tres cuentas puente son `kindOf = 'contable'` (grupo «Pendientes»; no salen en listas, cierres ni colchón) y se crean solas con `asegurarCuentas`.
- **Gasto o ingreso «más adelante»** (manual, con vencimiento): en Apuntar → gasto/ingreso, «¿Aún no lo has pagado/cobrado?» con fecha. La fila se devenga contra 411/431 con `origen = pdte:<vencimiento>:<banco>`. `Libro.porConfirmar` la incluye al vencer y `pendientesFuturos` antes (la campanita las lista en «Aún no vencen»); al ✓, `liquidacion` paga/cobra desde ese banco. No se combina con «¿Lo compartes?».
- **Tus inversiones, sitio fijo aparte** (`Libro.invEvol(from, to)`, `invEvolHtml`): Valían + Has metido ± El mercado = Valen, con detalle por cuenta. Sale bajo la PyG, bajo la cascada de Gráficos y en el Reporte.
- **Previsión de caja** (`Libro.prevision()`, `previsionHtml` en Mes, solo el mes en curso): saldo de la cuenta principal a fin de mes = saldo hoy + automáticos sin generar + pendientes de pago/cobro que vencen este mes + traspasos del reparto sin hacer + ingresos del plan aún no entrados. No estima gastos variables (el usuario no quiere «inventos»).
- **Reglas de importación** (Config `reglas_imp`: «texto<TAB>cuenta» por línea; `reglasImp`, `reglasTxt`, `aprendido` en importar.js; `reglasHtml`, `editRegla` en Ajustes → Automático): si el concepto contiene el texto, `sugerir` propone esa cuenta antes que el historial (`src = 'regla'`). En el importador, «📌 Recordar siempre…» crea la regla desde un movimiento. Ajustes enseña también lo aprendido solo, con «Fijar o cambiar».
- **Criterio de fechas de los pendientes:** el gasto/ingreso es del mes en que se apunta (devengo: PyG, límites por categoría); el banco y los sobres de Mes se mueven el mes en que se confirma (caja). Entre medias, el balance lo enseña en Pendiente de pago (pasivo) o de cobro (activo).
- **Calculadoras** (`js/calc.js`, ruta `#/calc`, enlace en Inicio): ¿Me lo puedo permitir? (sobre de la categoría, ahorro y tasa del mes, colchón, días de ahorro), filtro anti-compra impulsiva (puntuación /100, índice de impulso /5, espera y comparación recomendadas según precio; basada en una hoja del usuario), amortizar hipoteca (cuota frente a plazo, frente a invertir), interés compuesto y libertad financiera. No escriben en la hoja; recuerdan lo tecleado en localStorage `calc`.
- **Calculadoras como funciones** (`js/calcpuro.js`, v72): `puedoPermitirmelo`, `antiImpulso`, `amortizarHipoteca`, `interesCompuesto`, `libertadFinanciera` y `basePrevision`, puras y con pruebas. **Duplican las fórmulas de `js/calc.js`** (que mezcla cuenta y HTML): si cambias una fórmula, cámbiala en los dos sitios. El asistente las tiene como herramientas (`puedo_permitirmelo`, `filtro_anti_impulso`, `amortizar_hipoteca`, `interes_compuesto`, `libertad_financiera`, `base_prevision_gastos`) y el prompt le deja hacer **una sola tanda** de 3 a 5 preguntas antes del filtro anti-impulso (pedido del usuario). **Calculadora «Previsión de gastos»** (pestaña `prevision` en calc.js; el usuario la pidió expresamente con IA, aunque en Mes no quiere estimaciones): selectores de horizonte (`HORIZONTES`: mes, 3m, anio) y de base (`BASES`: 3m, anio, 12m, todo); `basePrevision` da por categoría media mensual, lo gastado este mes y `previsto_por_media` («lo gastado este mes» cuenta todo lo apuntado en el mes, también automáticos con fecha posterior a hoy, como la PyG; fijos: lo que falta hasta su media, y si ya está pagado se enseña «ya pagado»; resto: media × días que quedan; más media × meses completos; sin imprevistos), y el botón «✨ Pedir la previsión a la IA» llama a `preverGastos` (ficha forzada: cifra y motivo por categoría, comentario). calc.js recibe las funciones de ia.js por `initCalc({ ia })` para no importarse en círculo. **v81, base «Los mismos meses de otros años»** (`base: 'mismo'`, selector `ANIOS` → `anios`: 1, 2, 3, 5 o todos; pedido del usuario): cada mes que se prevé se compara con ese mismo mes de los N años anteriores que estén dentro de lo apuntado (un año sin gasto en esa categoría cuenta como 0); `referencia_por_mes` dice qué meses se usaron; si un mes no tiene ningún año anterior, se usa la media de los 3 últimos meses y se avisa. El selector de años solo se ve con esa base (`bindPrevision` lo oculta). La herramienta `base_prevision_gastos` admite `base: 'mismo'` y `anios`.
- **Asistente con IA** (`js/ia.js`, ruta `#/ia`, tarjeta en Inicio; v63): chat que llama a la API de Anthropic **directamente desde el navegador** (cabecera `anthropic-dangerous-direct-browser-access`), sin servidor ni servicios externos (decisión del usuario). La clave se pide la primera vez que se usa y se guarda en la hoja privada (Config `ia_clave`; modelo en `ia_modelo`, por defecto Haiku); **nunca en el repo**, y no sale en las copias JSON/Excel. La IA no suma datos en bruto: usa herramientas que calcula Financito (`HERRAMIENTAS`: `totales` por periodo y mes, `movimientos` por texto/cuenta/tipo, `saldos`, `situacion` = mes en curso + límites + previsión + salud); `preguntar` es el bucle de herramientas (máx. 8 vueltas) y `sistema(L)` el prompt con el plan de cuentas y las convenciones. La conversación vive en memoria (`S.ia`), no se guarda. **v64:** lista de modelos cargada de la clave (`cargarModelos`, GET `/v1/models`, guardada en localStorage `ia_modelos`; `configIA` la carga al guardar la clave y con «↻ Actualizar»); por defecto el Haiku más reciente (`modeloPorDefecto`). Coste aproximado junto a los tokens (`PRECIOS` por familia, orientativos; se enseña **en dólares**, «unos 0,0004 $», igual que el panel del proveedor: en céntimos el usuario lo leyó mal). **Apuntar con una frase** («✨ Dímelo» en Apuntar → gasto/ingreso/traspaso, con 🎤 si el navegador tiene dictado): `interpretarApunte` hace una sola llamada con herramienta forzada y devuelve la ficha (tipo, importe, concepto, fecha, categoría, banco, destino) validada contra las cuentas reales; rellena el formulario y **no guarda nada** hasta «Guardar». **Importador:** botón «✨ Que la IA proponga categoría…» para los nuevos sin propuesta o solo «por el nombre» (`proponerCategorias`, lotes de 50; `row.src = 'ia'`, `row.motivo`); son propuestas que el usuario valida como las demás. **v66:** se configura también en Ajustes → Datos → «Asistente con IA» (`#iaaj` → `configIA`); con clave puesta sale un botón flotante pequeño `#ia-fab` (✨, abajo a la derecha, encima de la barra; se crea en `render` y no sale dentro de `#/ia`). **v69, dos proveedores:** vale una clave de Anthropic o de OpenAI (el usuario quería gastar su saldo de GPT); `proveedor(clave)` lo deduce del prefijo («sk-ant-» = Anthropic; cualquier otra «sk-» = OpenAI), sin ajuste aparte: cambiar de proveedor es pegar la otra clave. Por dentro todo sigue en formato Anthropic y `llamar` traduce con `aOpenAI`/`deOpenAI` (Chat Completions, `tool_choice` de función, `max_completion_tokens` con margen); `cargarModelos` filtra los `gpt-*` de texto y `modeloPorDefecto(lista, prov)` elige «luna» o un mini. **Comprobado por el usuario (12/12/2026): OpenAI sí responde desde el navegador.** v70: en Chat Completions los modelos que razonan solo admiten herramientas con `reasoning_effort: 'none'`, así que se envía; si un modelo rechaza ese parámetro (400 que lo nombra), se repite sin él y se recuerda (`SIN_ESFUERZO`). El modelo por defecto es el «luna» general (`^gpt-N-luna$`), no variantes como `-healthcare`. **v73:** micrófono también en el chat (`#iamic`, dictado del navegador: no gasta tokens) y el alto del chat se recalcula con `visualViewport` (`ajustar` en `viewIA`) para que el último mensaje se vea con el teclado del móvil abierto. v75: al enfocar la caja se vuelve a `scrollTo(0, 0)` (varias veces mientras se abre el teclado) para que el desplazamiento automático del navegador no descoloque la vista. **v76, chat a pantalla completa (decisión del usuario):** en `#/ia`, `render` pone `body.ia-full` (oculta la cabecera, la barra inferior y las franjas) y `viewIA` pinta `#iafull` fijo, del alto de `visualViewport` (sigue al teclado del móvil): arriba «‹ Salir» (vuelve a `S.iaVolver`), el modelo, «Nueva» y ⚙; el chat ocupa todo y la caja de escribir queda siempre abajo, crece hasta ~5 líneas y luego se desplaza por dentro. La nota de privacidad y coste va al final del chat. **v77, dictado (`js/voz.js`, `dictar`, compartido por el chat y «Dímelo»):** el usuario dijo que el micro «no escribía» en su móvil aun con permiso. Ahora lo oído se escribe en la caja mientras se habla (`interimResults`), en el chat **no se envía solo** (se repasa y se pulsa Enviar; en «Dímelo» sí se interpreta al acabar) y cada fallo dice su motivo (`MOTIVO`: permiso, `service-not-allowed` típico del iPhone con la app instalada, sin red, no se oyó nada). **v79:** en el iPhone del usuario (app instalada desde Chrome) el dictado iba a rachas: bien tras recargar y muerto al tercer intento. `voz.js` usa ahora **un solo reconocedor** para toda la app, aborta lo que quedara a medias antes de empezar y cierra cada sesión con temporizadores si el navegador no manda `onend` (frase final → 0,6 s; sin texto nuevo → 2,5 s; nada en 9 s → se da por perdido). El aviso de fallo lleva un rastro `[código · duración · fases]` para diagnosticar. Probado solo con un reconocedor simulado que imita esos fallos; pendiente de que el usuario confirme en su iPhone. **v80: no lo arregló.** Coincide con un fallo abierto de WebKit en iOS (solo oye el primer dictado tras cargar la página; cortar con `stop()`/`abort()` parece empeorarlo), así que en iOS (`IOS`) se crea un reconocedor nuevo cada vez, no se corta nunca la sesión y, si un dictado posterior al primero no devuelve nada, el aviso lo explica (`AVISO_IOS`) y manda al micrófono del teclado. **Decisión del usuario (12/12/2026): se queda así**; no quiere grabar y transcribir con la clave de OpenAI (se le ofreció, ~1 $/año). Si Apple arregla el fallo, el dictado volverá a ir solo; no tocar más salvo que lo pida. Todo probado solo con la API simulada (no hay clave en el sandbox).
- **Guía** (`js/ayuda.js`, ruta `#/ayuda`; enlace en Inicio y arriba de Ajustes → Datos; v67): documentación para el usuario en `GUIAS` (id, emoji, título, html), con buscador y temas plegables, incluido «Asistente con IA». Pensada también para compartir la app con otra persona. Lleva capturas (`fig(nombre, pie)` → `img/guia/<nombre>.jpg`) hechas del **modo demo** con `node tools/guia-capturas.cjs [ruta a chart.umd.js]` (servidor en 8766): rehazlas cuando cambie una pantalla; y un esquema del flujo del dinero (`.ay-flujo`). **Hoja nueva:** `createSheet` siembra `CUENTAS_BASICAS` (model.js: bancos y categorías genéricos, sin automatizaciones; `seedData(true)`); el plan personal `CUENTAS_INICIALES` queda solo para el modo demo y las pruebas. **Al cambiar o añadir una función, actualiza su guía.**
- **Versión:** `VERSION` en app.js (igual que `CACHE`) sale al pie de Ajustes → Datos. El service worker busca versión nueva al cargar, al volver a la app y cada hora.
- **Campanita** (`abrirConfirmar`, `Libro.porConfirmar`): los movimientos generados por recurrentes y préstamos quedan pendientes (`Diario.confirmado` vacío) hasta que el usuario los confirma, edita o descarta. `Libro.duplicadosAuto` borra copias si dos dispositivos generan el mismo automático. La campanita también pide cada mes el cierre de saldos del mes anterior (`cierrePendiente`: no hay fila en `Saldos` con fecha ≥ fin del mes anterior) hasta que se haga en Movimientos → Cierres.

### Importar (`js/importar.js`)

- **Extracto del banco, en modo conciliar** (`pasoExtracto` → `pasoMapa` → `empezarConciliar` → `pasoClasificar`): se elige la cuenta y el archivo. No pisa lo apuntado a mano.
  - Formatos: CSV y Excel (SheetJS 0.18.5 desde cdnjs; los «.xls» que son CSV se leen como texto y los que son HTML, como Openbank, con `DOMParser`), Norma 43 (`parseN43`), CAMT.053 (`parseCAMT`) y OFX/QFX (`parseOFX`). `detectFormat` decide.
  - En CSV/Excel, `guessMapping` adivina cabecera y columnas (fecha, concepto + `concepto2` «más detalle», importe o cargo/abono, `saldo`, comisión, estado); el usuario corrige con vista previa. Ibercaja: «Fecha Oper», Concepto + Descripción, Importe, Saldo.
  - Perfiles probados con exports reales (fuera del repo): **Revolut** (columna `Producto`: cuenta «Actual» y hucha «Depósito» mezcladas → `map.producto`/`productoVal`, se elige cuál; `State` DEVUELTO se salta; comisión restada), **Trade Republic** (`map.perfil = 'tr'`: fecha `date`, concepto por `type` con `TR_TIPO` + nombre del valor, importe = amount − fee − tax con la columna `impuesto`; BUY/SELL llevan `inv` y se proponen contra la cuenta de inversión del mismo bróker), **Openbank** (HTML) e **Ibercaja**. El concepto se guarda **tal cual lo da el banco** (decisión del usuario) y es editable en «uno a uno» (`#czcon`, con «✂︎ Acortar» y «↺ Original») y en «Ver todos» (input por fila). `row.corto` es la versión limpia (`limpiarConcepto`: quita números de tarjeta, «CON LA TARJETA … EL fecha», «COMPRA EN», cambia los IBAN por el nombre del banco con `ENTIDAD`; en Trade Republic, «Compra Microsoft»…) y es la que se usa para proponer categoría y reconocer traspasos. Comprobado de punta a punta en demo: Openbank y Revolut cuadran al céntimo con su columna de saldo y Trade Republic suma lo mismo que su CSV. `sugerir` reconoce cuentas propias por la palabra que las distingue del banco del extracto («A EUR Coche» → «Revolut Coche»).
  - `prepararFilas` (orden por fecha, `hash`, categoría propuesta por historial/traspaso/palabras clave) y `conciliar(L, banco, rows)`: cada fila queda `cuadra` (mismo importe y ±3 días: se enlaza sola), `revisar` (hay candidatos: importe dentro de máx(3 €, 15 %) y ±10 días), `nuevo`, `hecho` (ya conciliada antes) o `previo` (antes de `inicio`). Devuelve `soloFin`: lo apuntado en esa cuenta entre la primera y la última fecha del extracto que no está enlazado.
  - Pantalla uno a uno (o «Ver todos»): «Es este» (con casilla «dejarlo con el importe y la fecha del banco»), «Añadir como nuevo» con categoría (y casilla Imprevisto) o «Ignorar». «Solo en Financito»: Se queda / Se borrará (no salen los enlazados ni los candidatos aún sin decidir). Comprobación de saldo si el extracto trae columna Saldo y, al terminar, botón al cierre de saldos con ese saldo.
  - `planConciliacion` → `{upd, add}`: un enlace pone `Diario.conciliado = <hash>` (y `confirmado` si era automático, e importe/fecha si se ajusta); un nuevo se crea con `origen: ext:<hash>` y `conciliado`. Nada se guarda hasta «Aplicar». Reimportar el mismo extracto deja lo hecho como «ya conciliado».
- **Con ayuda de Claude** (`pasoClaude` → `revisarJSON`): `promptClaude` genera las instrucciones con el plan de cuentas del usuario; este las pega en claude.ai con sus capturas, Excel o Sheets y pega la respuesta. `extraerJSON` saca los bloques ```json (uno o varios) y `planImport` valida (cuentas que no existen, fechas, importes negativos → se dan la vuelta, duplicados por firma fecha|debe|haber|importe) y enseña la revisión antes de importar. El JSON de Ajustes pasa por la misma revisión.
- Para probar: fixtures de cada formato en un script de Playwright, siempre en **modo demo** (el usuario usa su cuenta real a diario: nunca probar en ella).

## Modelo de datos (pestañas de la hoja = `TABLES` en model.js)

- `Diario`: `id, asiento, fecha, concepto, debe, haber, importe, clase, origen, notas, creado, borrado, confirmado, conciliado` (`conciliado` = `banco:hash` por cada extracto con el que se enlazó, separados por espacios: un traspaso entre dos cuentas propias se concilia con los dos extractos; `tokensConc`).
  - Cada fila es un apunte debe/haber por un importe; varias filas con el mismo `asiento` forman un asiento compuesto.
  - El borrado es lógico, con la columna `borrado`.
- `clase`: `corriente`, `imprevisto`, `ingreso`, `traspaso`, `patrimonial`, `amortizacion`, `apertura`, `ajuste` o `historico`.
- `origen` identifica lo generado automáticamente y sirve para que no se duplique:
  - `rec:<id>:AAAA-MM`: recurrente;
  - `amort:<id>:AAAA-MM`: amortización (681 contra 281);
  - `pres:<id>:<n>:i|c`: cuota de préstamo, intereses 662 y capital 170, escalada por `participacion`;
  - `rep:AAAA-MM:<linea>`: traspaso del reparto;
  - `cuadre` y `cambio-banco`;
  - `manual` e `importado`.
- `RepartoMes`: el plan de cada mes, con una fila por línea. `hacia` es la cuenta destino o una fuente de ingreso 7xx.
  - Las filas con `linea = rec:<id>` son **importes especiales de un recurrente solo para ese mes**; un 0 salta el mes.
  - `Reparto` es solo la plantilla antigua que se usa como origen al copiar.
- `Config` (clave/valor):
  - `inicio` es la fecha de apertura; antes de ella solo cuenta la PyG, no los saldos.
  - `cuenta_principal` (por defecto 5721) y `cuenta_fondo` (por defecto 5726).
- `Cuentas`: `codigo, nombre, tipo, grupo, orden, activa, notas`. `notas` es una nota libre de la cuenta (bancos, bienes y deudas), que se edita en Ajustes → cuenta y sale debajo del nombre en Inicio, Ajustes y el cierre de saldos (`.cta-nota`).
- `Inversiones`: `id, nombre, tipo, cuenta, fecha_inicio, importe_inicial, valor_actual, fecha_valor, fecha_fin, importe_final, notas, borrado, origen`.
- Las pestañas nuevas se crean solas con `ensureTabs`, y las columnas nuevas se añaden con la migración de cabeceras en `load`. Para añadir una columna basta con añadirla al final del array en `TABLES`.

### Cuentas y convenciones

- `kindOf(c)` devuelve el tipo de cuenta: `dinero` (bancos e inversiones), `bien`, `deuda`, `gasto`, `ingreso` o `contable`.
- Las cuentas de sistema que no salen en las listas del día a día (`SYS`) son:
  - 659 Descuadres y 759 Descuadres a favor;
  - 662 Intereses hipoteca;
  - 663 y 763: pérdidas y ganancias en inversiones;
  - 681 Amortización.
- Cuentas principales:
  - **Patrimonio:** 100 Patrimonio inicial, 119 Histórico sin cuenta (gastos importados sin banco conocido).
  - **Deudas:** 170 Hipoteca.
  - **Bienes:** 211 a 218, y 281 Amortización acumulada.
  - **Inversiones:** 540 Trade Republic.
  - **Bancos:** 5701 Efectivo, 5721 Mediolanum, 5722 a 5726 (Revoluts y Openbank).
  - **Gastos:** 600 a 605 variables, y 620, 625, 629 y 6291 fijos (grupo «Gastos fijos»).
  - **Ingresos:** 700 Nómina, 705 Cuenta propia, 706 Comisiones, 707 Cheques Amazon, 778 Excepcionales.
- `Libro.bloque(code, imprevisto)` devuelve `ingresos`, `fijos`, `variables`, `imprevistos` o `financieros`.
- Los imprevistos son gastos con `clase = imprevisto`. Se reparten así:
  - **Sí cuentan** en la PyG, en su propio bloque.
  - **No cuentan** en el «gasto corriente», en los límites ni, por defecto, en Gráficos.
- **Dos criterios que no hay que mezclar:**
  - **Mes = caja.** El reparto son traspasos desde la cuenta principal y no tocan la PyG.
  - **Informes = contable.** El diario pasa al mayor; la PyG sale de los grupos 6 y 7, y el balance de los grupos 1 a 5.

## Cómo probar

**Pruebas automáticas del motor** (`npm test` = `node --test tests/*.test.js`, Node 22, sin dependencias): `tests/libro.js` monta un libro inventado con fechas fijas; `motor.test.js` (saldos, PyG sin ajustes, aplicación del ahorro, balance, inversiones, salud, automáticos, pendientes, gastos compartidos, previsión), `importar.test.js` (conciliar, reimportar sin duplicar, conceptos, revisión), `inversiones.test.js` (posiciones desde extractos de bróker) y `store.test.js` (conflicto al guardar, con una hoja simulada). **Hay que pasarlas antes de cada push** y añadir una prueba cuando se toque un cálculo; GitHub las ejecuta en cada push (`.github/workflows/pruebas.yml`). `package.json` solo existe para esto (`"type": "module"`).

La interfaz no tiene pruebas automáticas: se prueba con Playwright, que ya está instalado en el contenedor, sobre el **modo demo**:

```bash
cd financito && (python3 -m http.server 8766 >/dev/null 2>&1 &) ; sleep 1
# script node con require('playwright'): ir a localhost:8766, localStorage.clear(), click '#demo', navegar por hash
pkill -f "http.server 8766"
```

- El servidor muere entre comandos, así que hay que arrancarlo dentro del mismo comando.
- cdnjs está bloqueado en el sandbox. Para ver los gráficos se instala `npm i chart.js@4.4.1` en una carpeta temporal y en Playwright se hace `context.route('**/cdnjs.cloudflare.com/**', …)` sirviendo `dist/chart.umd.js`.
- Para el reporte se usa `page.emulateMedia({media:'print'})` y `page.pdf({format:'A4'})`. Hay que comprobar que salen 3 páginas.
- Antes de publicar: `node --check js/app.js`.

## Publicar

Hacer push a `main` en `robertomontaner/financito`; GitHub Pages despliega en un minuto. Hay que subir `CACHE` en `sw.js` cada vez. La app se recarga sola cuando hay versión nueva.

## Decisiones tomadas con el usuario (no deshacer sin preguntar)

- **Bancos y categorías:** las cuentas bancarias van separadas de las categorías del plan contable en todas las pantallas. El selector de cuentas es una hoja con emojis y buscador.
- **Mes:**
  - Cada mes tiene su propio plan; un mes nuevo se empieza copiando el anterior y los cambios solo afectan a ese mes. El usuario rechazó una plantilla global tipo «mi reparto 2026».
  - Lo que sobra se queda en la cuenta principal, que es configurable.
  - Los ingresos se separan por fuentes.
  - En los recurrentes, un importe distinto un mes concreto se pone desde Mes → tocar el fijo («solo este mes»).
- **Hipoteca compartida:** al 50 % u otro porcentaje, mediante `participacion`.
- **Libro mayor:** en el mayor de una cuenta, el usuario quiere ver el par completo (el gasto en el debe y el banco que baja en el haber). Por eso «Con su pareja» es la vista por defecto, y la T clásica es la opción secundaria.
- **Formato y gráficos:**
  - Las tablas de PyG y Balance llevan €.
  - Gráficos se muestra sin imprevistos por defecto.
  - Gráficos, Inversiones y Calculadoras (icono añadido en v74, pedido del usuario) se abren desde la topbar, no desde la barra inferior.
- **Variación de inversiones y descuadres, siempre aparte (11/12/2026):** 663/763 y 659/759 (`AJ_REV`, `AJ_DESC` en model.js) no cuentan como ingreso ni gasto en ningún total: `pyg`, `pygCols`, `gastoMes`, `ingresoMes`, `realMes`, `salud`, `aplicacion` (salvo `{rev:true}`), Inicio, Reporte, Gráficos y calculadoras. Se enseñan después del resultado: en la PyG, bloque «Aparte: no es cosa tuya» (± variación de inversiones, ± descuadres, = cambio total de tu patrimonio; `pygCols().ajustes` y `resultadoTotal`); en Gráficos, nota `.wf-aparte` bajo la cascada (que termina en «= Ahorro»); en el Balance, el PN separa «Ahorro acumulado» de «Variación de inversiones y descuadres» (`ajustesAcumulados`). El usuario quiere leer sus hábitos del mes sin que lo invertido lo tape.
- **Revisión de errores:** vive en Ajustes → Datos (ruta `#/revision`, `viewRevision`), no en Informes (decisión del usuario).
- **Inversión como ahorro:** no se crea categoría de gasto para lo invertido; se enseña como aplicación del ahorro. El usuario no quiere enlazar los traspasos con la sección Inversiones (lo que hay en la cuenta no coincide con lo que mete).
- **Imprevistos:** se quedan como gasto con clase, sin provisión. La opción de «provisión» con una cuota mensual en Ajustes se ofreció y quedó sin decidir.
- **Dinero apartado dentro de una cuenta** (p. ej. el colchón en Ibercaja, que en el banco está mezclado con el día a día): una sola cuenta, igual que en el banco, y una nota en la cuenta. Se ofrecieron «apartados» (saldo disponible frente a apartado) y el usuario los descartó por complicar.
- **Login:** se mantiene Google con renovación silenciosa. La alternativa de un login propio (Apps Script pegado a la hoja con contraseña) se ofreció; el usuario la valorará si la renovación le molesta.

## Pendiente o ideas

La lista viva para el usuario está en su página de Notion «Financito» (sección «Pendientes» y «Changelog»).

1. **Gráficos / estadísticas:** primera versión de Panorama + Lupa publicada el 4/11/2026; seguir afinando con lo que diga el usuario al usarla.
2. **Inversiones:** dar de alta sus fondos en la sección Inversiones, y el bitcoin (~700 € invertidos, falta la fecha).
3. **Mediolanum ya está cerrada:** se hizo «Cambiar de banco» a Ibercaja (5727, ahora cuenta principal). En `Config` había `cuenta_principal` repetida; desde ahora manda la primera fila y `setConfig` actualiza todas.
3b. **Datos del usuario cuadrados con su extracto de Ibercaja (4/12/2026)**, con copia de seguridad previa en su Drive. Convenciones que quedaron: gastos pagados por trimestre (gimnasio) → cuenta 480 «… pagado por adelantado» (activo): el pago real es un traspaso banco → 480 y la automatización mensual va 6291 ← 480; mamá se paga en efectivo (automatización contra 5701, día 15; sacar de Ibercaja = traspaso a efectivo); aportación mensual a la cuenta de ahorro de la hipoteca = traspaso 5727 → 5729 (automatización). Idea pedida: importador en modo «conciliar» (ver más abajo, punto 9).
4. Panel de «salud financiera» en Inicio (tasa de ahorro, meses de colchón, gasto corriente frente al año anterior, patrimonio), ofrecido y sin decidir.
5. Escritorio: Movimientos con filtros en barra lateral, ofrecido.
6. Opcional: login con Apps Script y contraseña propia.
7. Opcional: provisión de imprevistos.
8. Opcional: una tarea programada que genere o envíe el reporte del mes anterior cada día 1.
9. **Importador en modo «conciliar»: hecho (v47, 4/12/2026).** Falta afinar con extractos de Revolut, Trade Republic y Openbank. Lo pedido era: ir movimiento a movimiento del extracto, mostrando antes los candidatos ya apuntados en esa cuenta con importe aproximado (no al céntimo) y fecha cercana, para elegir «es este» (se ajusta al importe y la fecha del banco), «es nuevo» o «ignorar». Así lo manual y lo importado no se pisan.
