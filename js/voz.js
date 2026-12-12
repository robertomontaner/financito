// Dictado del navegador (Web Speech API): no gasta tokens. Lo que se va oyendo se escribe en el campo al momento,
// para que se vea que funciona; si falla, se dice por qué (permiso, sin servicio, sin red, no se oyó nada).
export const hayDictado = () => typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);

const MOTIVO = {
  'not-allowed': 'El navegador no deja usar el micrófono. Revisa el permiso del sitio (candado de la barra de direcciones) y el del navegador en los ajustes del móvil.',
  'service-not-allowed': 'Este navegador no ofrece dictado aquí (pasa en el iPhone con la app instalada en la pantalla de inicio, y en navegadores sin servicio de voz). Usa el micrófono del teclado.',
  'audio-capture': 'No encuentro ningún micrófono, o lo está usando otra app.',
  network: 'El dictado necesita conexión y no ha podido conectar. Prueba otra vez o usa el micrófono del teclado.',
  'language-not-supported': 'El dictado de este navegador no tiene español. Usa el micrófono del teclado.',
  'no-speech': 'No he oído nada. Prueba otra vez, hablando justo después de tocar el micrófono.',
};

// Un solo reconocedor para toda la app y una «sesión» por dictado. En el iPhone el navegador a veces no avisa de que ha terminado
// (no llega `onend`) o no suelta el reconocedor anterior, y entonces los dictados siguientes no arrancan: por eso se reutiliza el mismo,
// se aborta lo que quedara a medias antes de empezar y cada sesión se cierra sola con temporizadores si el navegador no lo hace.
let rec = null; let sesion = null;

// mic: el botón; campo: input o textarea donde se escribe; alTerminar(texto): al acabar con algo dicho; toast: para los avisos
export function dictar({ mic, campo, alTerminar, toast }) {
  if (sesion) { sesion.parar(); return; } // segundo toque: parar
  const R = window.SpeechRecognition || window.webkitSpeechRecognition; if (!R) { toast('Este navegador no tiene dictado. Usa el micrófono del teclado.', 5000); return; }
  if (!rec) { rec = new R(); rec.lang = 'es-ES'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1; } else { try { rec.abort(); } catch { /* nada a medias */ } }
  const antes = campo.value ? campo.value.trimEnd() + ' ' : ''; let dicho = ''; let fallo = ''; let cerrada = false;
  const t0 = Date.now(); const visto = []; const relojes = [];
  const luego = (ms, fn) => relojes.push(setTimeout(fn, ms));
  const yo = { parar: () => { try { rec.stop(); } catch { /* ya parado */ } luego(700, () => cerrar('forzado')); } };
  const cerrar = (como) => {
    if (cerrada) return; cerrada = true; relojes.forEach(clearTimeout); if (sesion === yo) sesion = null;
    rec.onstart = rec.onaudiostart = rec.onspeechstart = rec.onresult = rec.onerror = rec.onend = null;
    if (como !== 'fin') { try { rec.abort(); } catch { /* nada */ } }
    if (mic.isConnected) { mic.textContent = '🎤'; mic.classList.remove('oyendo'); }
    if (dicho) { alTerminar?.(antes + dicho); return; }
    if (fallo === 'aborted' || como === 'forzado') return;
    const rastro = ` [${fallo || como} · ${((Date.now() - t0) / 1000).toFixed(1).replace('.', ',')} s · ${visto.join('>') || 'no arrancó'}]`;
    toast((MOTIVO[fallo] || (fallo ? `El dictado ha fallado (${fallo}). Usa el micrófono del teclado.` : MOTIVO['no-speech'])) + rastro, 9000);
  };
  rec.onstart = () => { visto.push('inicio'); mic.classList.add('oyendo'); };
  rec.onaudiostart = () => visto.push('audio'); rec.onspeechstart = () => visto.push('voz');
  rec.onresult = (ev) => {
    if (cerrada) return; if (!visto.includes('texto')) visto.push('texto');
    dicho = Array.from(ev.results).map((r) => r[0].transcript).join(' ').replace(/\s+/g, ' ').trim();
    if (campo.isConnected) { campo.value = antes + dicho; campo.dispatchEvent(new Event('input', { bubbles: true })); }
    // si el navegador da la frase por terminada pero no cierra, se cierra aquí; y si deja de llegar texto 2,5 s, también
    relojes.splice(1).forEach(clearTimeout);
    const final = Array.from(ev.results).some((r) => r.isFinal);
    luego(final ? 600 : 2500, () => { try { rec.stop(); } catch { /* ya parado */ } luego(600, () => cerrar('sin cierre')); });
  };
  rec.onerror = (ev) => { fallo = ev.error || 'error'; luego(500, () => cerrar('sin cierre')); };
  rec.onend = () => cerrar('fin');
  sesion = yo; mic.textContent = '🔴';
  luego(9000, () => { if (!dicho) { fallo = fallo || 'no-speech'; cerrar('sin respuesta'); } }); // nada en 9 s: se da por perdido (este reloj va el primero: no se borra)
  try { rec.start(); } catch (e) { fallo = 'aborted'; cerrar('forzado'); toast(`No he podido empezar el dictado (${e.name || e.message}). Prueba otra vez.`, 6000); }
}
