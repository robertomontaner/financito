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

let activo = null; // se guarda la referencia: algunos navegadores cortan el dictado si el objeto se queda sin ella

// mic: el botón; campo: input o textarea donde se escribe; alTerminar(texto): al acabar con algo dicho; toast: para los avisos
export function dictar({ mic, campo, alTerminar, toast }) {
  if (activo) { try { activo.stop(); } catch { /* ya parado */ } return; } // segundo toque: parar
  const R = window.SpeechRecognition || window.webkitSpeechRecognition; if (!R) { toast('Este navegador no tiene dictado. Usa el micrófono del teclado.', 5000); return; }
  const rec = new R(); rec.lang = 'es-ES'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
  const antes = campo.value ? campo.value.trimEnd() + ' ' : ''; let dicho = ''; let fallo = '';
  const fin = () => { if (activo === rec) activo = null; if (mic.isConnected) { mic.textContent = '🎤'; mic.classList.remove('oyendo'); } };
  const t0 = Date.now(); const visto = []; // rastro para diagnosticar: qué fases llegó a dar el navegador y cuánto duró
  rec.onstart = () => { visto.push('inicio'); mic.textContent = '🔴'; mic.classList.add('oyendo'); };
  rec.onaudiostart = () => visto.push('audio'); rec.onspeechstart = () => visto.push('voz');
  rec.onresult = (ev) => {
    dicho = Array.from(ev.results).map((r) => r[0].transcript).join(' ').replace(/\s+/g, ' ').trim();
    if (campo.isConnected) { campo.value = antes + dicho; campo.dispatchEvent(new Event('input', { bubbles: true })); }
  };
  rec.onerror = (ev) => { fallo = ev.error || 'error'; };
  rec.onend = () => {
    fin();
    if (dicho) { alTerminar?.(antes + dicho); return; }
    if (fallo === 'aborted') return;
    const rastro = ` [${fallo || 'sin error'} · ${((Date.now() - t0) / 1000).toFixed(1).replace('.', ',')} s · ${visto.join('>') || 'no arrancó'}]`;
    toast((MOTIVO[fallo] || (fallo ? `El dictado ha fallado (${fallo}). Usa el micrófono del teclado.` : MOTIVO['no-speech'])) + rastro, 9000);
  };
  activo = rec; mic.textContent = '🔴';
  try { rec.start(); } catch (e) { fin(); toast(`No he podido empezar el dictado (${e.name || e.message}). Usa el micrófono del teclado.`, 6000); }
}
