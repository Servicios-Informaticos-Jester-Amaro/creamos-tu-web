#!/usr/bin/env node
/**
 * Buceo — el que lee la cola de Supabase y contesta por el Recepcionista.
 *
 * Qué hace, en bucle:
 *   1. Mira `cola_pendiente`: mensajes del cliente sin respuesta.
 *   2. Los marca 'procesando' (para que otro buceo no los pise).
 *   3. Junta el hilo de esa conversación como contexto.
 *   4. Le pide la respuesta al Recepcionista (DeepSeek + su prompt).
 *   5. Guarda la respuesta como mensaje del cerebro y marca 'listo'.
 *
 * Se configura SOLO con variables de entorno: así se puede trasladar del
 * VPS 1 al VPS 2 copiando la carpeta y el archivo de entorno.
 *
 *   SUPABASE_URL          https://xxx.supabase.co
 *   SUPABASE_KEY          llave de servicio (solo en el servidor, nunca en el navegador)
 *   DEEPSEEK_KEY          clave de DeepSeek
 *   DEEPSEEK_MODEL        por defecto deepseek-chat
 *   PROMPT_FILE           ruta del prompt del Recepcionista (.md)
 *   BUCEO_INTERVALO_MS    por defecto 3000
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

/* ---------------- configuración ---------------- */

function env(nombre, obligatorio = true, defecto = '') {
  const v = (process.env[nombre] ?? '').trim();
  if (!v && obligatorio) {
    console.error(`[buceo] falta la variable ${nombre}`);
    process.exit(1);
  }
  return v || defecto;
}

const SUPABASE_URL = env('SUPABASE_URL').replace(/\/$/, '');
const SUPABASE_KEY = env('SUPABASE_KEY');
const DEEPSEEK_KEY = env('DEEPSEEK_KEY');
const DEEPSEEK_MODEL = env('DEEPSEEK_MODEL', false, 'deepseek-chat');
const PROMPT_FILE = env(
  'PROMPT_FILE',
  false,
  path.join(__dirname, '..', 'recepcionista.md'),
);
const INTERVALO_MS = Number(env('BUCEO_INTERVALO_MS', false, '3000'));

/** Cuántos mensajes del hilo se mandan como contexto. */
const CONTEXTO_MSGS = 20;
/** Tope de espera por petición al modelo. */
const TIEMPO_MODELO_MS = 45000;

/* ---------------- utilidades ---------------- */

function dormir(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

async function rest(ruta, opciones = {}) {
  const url = `${SUPABASE_URL}/rest/v1/${ruta}`;
  const res = await fetch(url, {
    ...opciones,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      ...(opciones.headers ?? {}),
    },
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    const cuerpo = await res.text().catch(() => '');
    throw new Error(`REST ${opciones.method ?? 'GET'} ${ruta} -> ${res.status} ${cuerpo.slice(0, 200)}`);
  }
  if (res.status === 204) return null;
  const texto = await res.text();
  return texto ? JSON.parse(texto) : null;
}

/* ---------------- el Recepcionista ---------------- */

let promptCache = null;

function leerPrompt() {
  if (promptCache === null) {
    promptCache = fs.readFileSync(PROMPT_FILE, 'utf8');
    log(`prompt cargado: ${path.basename(PROMPT_FILE)} (${promptCache.length} caracteres)`);
  }
  return promptCache;
}

/**
 * Reglas del canal chat que el prompt general da por sabidas pero que aquí
 * hay que fijar: el prompt está escrito para WhatsApp y oficina.
 */
const REGLAS_CHAT = [
  'Estás atendiendo en el CHAT PRIVADO DE LA WEB, en vivo, escribiendo.',
  'No hay WhatsApp, no hay anti-baneo, no hay retardos de 8-22 segundos: respondes ya.',
  'NO tienes acceso a archivos ni a la oficina. No escribas en registro/leads.md.',
  'NO menciones herramientas, ni que eres un modelo, ni que hay un sistema detrás.',
  'Responde SIEMPRE en español, en UNA sola burbuja corta (3 a 5 líneas como máximo).',
  'Una sola pregunta por mensaje. Nunca una lista de preguntas.',
  'No inventes precios, plazos ni servicios que no estén en tu prompt.',
  'Si el cliente pide algo que no ofrecemos, dilo con cortesía y ofrece lo que sí hacemos.',
].join('\n- ');

/**
 * Pide la respuesta al modelo.
 * @param {Array<{autor:string,texto:string}>} historial
 */
async function pensar(historial) {
  const mensajes = [
    { role: 'system', content: `${leerPrompt()}\n\n---\n## REGLAS DE ESTE CANAL (prevalecen)\n- ${REGLAS_CHAT}` },
  ];

  for (const m of historial) {
    mensajes.push({
      role: m.autor === 'cliente' ? 'user' : 'assistant',
      content: m.texto,
    });
  }

  const res = await fetch('https://api.deepseek.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${DEEPSEEK_KEY}`,
    },
    body: JSON.stringify({
      model: DEEPSEEK_MODEL,
      messages: mensajes,
      max_tokens: 400,
      temperature: 0.7,
    }),
    signal: AbortSignal.timeout(TIEMPO_MODELO_MS),
  });

  if (!res.ok) {
    const cuerpo = await res.text().catch(() => '');
    throw new Error(`DeepSeek ${res.status}: ${cuerpo.slice(0, 200)}`);
  }

  const datos = await res.json();
  const texto = (datos?.choices?.[0]?.message?.content ?? '').trim();
  if (!texto) throw new Error('DeepSeek devolvió una respuesta vacía');
  return texto;
}

/* ---------------- el ciclo ---------------- */

/** Un mensaje de la cola que ya está en vuelo, para no repetirlo. */
const enVuelo = new Set();

async function atenderUno(pendiente) {
  const { mensaje_id, lead_id } = pendiente;
  if (enVuelo.has(mensaje_id)) return;
  enVuelo.add(mensaje_id);

  try {
    // 1. Tomar el mensaje: pendiente -> procesando.
    await rest(`mensajes?id=eq.${mensaje_id}&estado=eq.pendiente`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ estado: 'procesando' }),
    });

    // 2. Contexto: los últimos mensajes del hilo, en orden.
    const filas = await rest(
      `mensajes?lead_id=eq.${encodeURIComponent(lead_id)}&select=id,autor,texto,estado,creada&order=creada.desc&limit=${CONTEXTO_MSGS}`,
    );
    const historial = (filas ?? []).reverse();

    if (historial.length === 0) {
      log(`lead ${lead_id}: hilo vacío, no pienso`);
      return;
    }

    // 3. Pensar.
    const arranque = Date.now();
    const respuesta = await pensar(historial);
    log(`lead ${lead_id}: respondido en ${Date.now() - arranque} ms (${respuesta.length} car.)`);

    // 4. Guardar la respuesta como mensaje del cerebro (nace 'listo').
    await rest('mensajes', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ lead_id, autor: 'cerebro', texto: respuesta, estado: 'listo' }),
    });

    // 5. Tocar la conversación para que suba en el panel.
    await rest(`conversaciones?lead_id=eq.${encodeURIComponent(lead_id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ actualizada: new Date().toISOString() }),
    });

    // 6. Cerrar el turno: el mensaje atendido queda 'listo'.
    await rest(`mensajes?id=eq.${mensaje_id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ estado: 'listo' }),
    });
  } catch (e) {
    log(`lead ${lead_id}: FALLO -> ${e.message}`);
    // Devolver el mensaje a la cola para reintentarlo en la próxima vuelta.
    try {
      await rest(`mensajes?id=eq.${mensaje_id}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ estado: 'pendiente' }),
      });
    } catch {
      /* si tampoco se puede, quedará 'procesando' y habrá que mirarlo a mano */
    }
  } finally {
    enVuelo.delete(mensaje_id);
  }
}

let vueltas = 0;
let fallosSeguidos = 0;

async function vuelta() {
  try {
    const pendientes = await rest(
      'cola_pendiente?select=mensaje_id,lead_id,texto,creada&order=creada.asc&limit=5',
    );
    fallosSeguidos = 0;

    for (const p of pendientes ?? []) {
      await atenderUno(p);
    }

    vueltas += 1;
    if (vueltas % 20 === 0) log(`vivo · ${vueltas} vueltas · ${(pendientes ?? []).length} pendientes`);
  } catch (e) {
    fallosSeguidos += 1;
    log(`vuelta fallida (${fallosSeguidos}): ${e.message}`);
    if (fallosSeguidos >= 10) {
      log('demasiados fallos seguidos, me detengo');
      process.exit(1);
    }
  }
}

async function main() {
  log('buceo arrancando');
  log(`supabase: ${SUPABASE_URL}`);
  log(`modelo: ${DEEPSEEK_MODEL}`);
  leerPrompt();

  process.on('SIGTERM', () => {
    log('SIGTERM recibido, saliendo');
    process.exit(0);
  });
  process.on('SIGINT', () => {
    log('SIGINT recibido, saliendo');
    process.exit(0);
  });

  for (;;) {
    await vuelta();
    await dormir(INTERVALO_MS);
  }
}

main().catch((e) => {
  log(`no arrancó: ${e.message}`);
  process.exit(1);
});
