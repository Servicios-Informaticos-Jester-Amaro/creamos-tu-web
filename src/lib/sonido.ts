/**
 * Sonido de entrada de mensaje.
 *
 * No usamos archivos de audio: se sintetiza un "blip" corto con WebAudio.
 * Asi no hay descargas, no pesa nada y funciona sin red.
 *
 * Los navegadores bloquean el audio hasta que el usuario interactua.
 * Por eso `desbloquearAudio()` se llama en el primer toque/tecla.
 */

let contexto: AudioContext | null = null;
let desbloqueado = false;

type ConstructorAudio = typeof AudioContext;

function crearContexto(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor: ConstructorAudio | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: ConstructorAudio }).webkitAudioContext;
  if (!Ctor) return null;
  if (!contexto) contexto = new Ctor();
  return contexto;
}

/** Se llama en el primer gesto del usuario (toque, clic o tecla). */
export function desbloquearAudio(): void {
  const ctx = crearContexto();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume();
  }
  desbloqueado = true;
}

/**
 * Suena solo si el usuario ya interactuo (evita warnings del navegador).
 * `entrada` = mensaje del cerebro; un tono agudo y corto tipo WhatsApp.
 */
export function sonarEntrada(): void {
  if (!desbloqueado) return;
  const ctx = crearContexto();
  if (!ctx || ctx.state !== 'running') return;

  const ahora = ctx.currentTime;

  const osc = ctx.createOscillator();
  const gan = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(880, ahora);
  osc.frequency.exponentialRampToValueAtTime(1320, ahora + 0.06);

  gan.gain.setValueAtTime(0.0001, ahora);
  gan.gain.exponentialRampToValueAtTime(0.18, ahora + 0.012);
  gan.gain.exponentialRampToValueAtTime(0.0001, ahora + 0.18);

  osc.connect(gan);
  gan.connect(ctx.destination);
  osc.start(ahora);
  osc.stop(ahora + 0.2);
}
