// Rehace las capturas de la guía (img/guia/*.jpg) a partir del modo demo: datos inventados, nada personal.
// Uso (con un servidor estático en el puerto 8766 sirviendo esta carpeta):
//   node tools/guia-capturas.cjs [ruta a chart.umd.js]
// Necesita Playwright (global: `npm root -g`). Repítelo cuando cambie el aspecto de una pantalla que sale en la guía.
const path = require('path'); const fs = require('fs');
const { execSync } = require('child_process');
let pw; try { pw = require('playwright'); } catch { pw = require(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
const chartJs = process.argv[2];
const out = path.join(__dirname, '..', 'img', 'guia');

(async () => {
  const b = await pw.chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 700 }, deviceScaleFactor: 2, colorScheme: 'light', locale: 'es-ES' });
  if (chartJs) await ctx.route('**/cdnjs.cloudflare.com/**/chart*.js', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(chartJs) }));
  const p = await ctx.newPage(); const base = 'http://localhost:8766/';
  await p.goto(base); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.click('#demo'); await p.waitForTimeout(700);
  const foto = async (nombre, antes) => { if (antes) await antes(); await p.waitForTimeout(500); await p.screenshot({ path: path.join(out, `${nombre}.jpg`), type: 'jpeg', quality: 72 }); console.log('✓', nombre); };
  const ir = async (hash) => { await p.goto(`${base}#/${hash}`); await p.waitForTimeout(400); await p.evaluate(() => scrollTo(0, 0)); };

  await foto('inicio', () => ir('inicio'));
  await foto('apuntar', async () => { await ir('apuntar'); await p.fill('input[name=importe]', '23,50'); await p.fill('#f_concepto', 'Cena'); await p.evaluate(() => document.activeElement.blur()); });
  await foto('mes', () => ir('mes'));
  await foto('campana', async () => { await ir('inicio'); await p.click('#bell'); });
  await p.keyboard.press('Escape');
  await foto('importar', () => ir('importar'));
  await foto('movimientos', () => ir('diario'));
  await foto('mayor', async () => { await ir('diario'); await p.click('[data-mt="mayor"]'); await p.waitForTimeout(200); await p.locator('#inf tr[data-acc], #inf [data-open]').filter({ hasText: /Súper/ }).first().click(); await p.evaluate(() => scrollTo(0, 0)); });
  await p.click('[data-mt="mov"]').catch(() => {});
  await foto('pyg', async () => { await ir('informes'); await p.getByText('PyG', { exact: true }).first().click(); });
  await foto('cierre', async () => { await ir('diario'); await p.click('[data-mt="cuadre"]'); await p.evaluate(() => scrollTo(0, 0)); });
  await p.click('[data-mt="mov"]').catch(() => {});
  if (chartJs) await foto('graficos', async () => { await ir('graficos'); await p.waitForTimeout(800); });
  await foto('asistente', () => ir('ia'));
  await foto('ajustes', async () => { await ir('ajustes'); });
  await b.close();
})();
