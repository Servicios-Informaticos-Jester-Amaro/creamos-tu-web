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
const ENLACE_WEB = env('ENLACE_WEB', false, 'https://creamos-tu-web-eosin.vercel.app').replace(/\/$/, '');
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

/* ---------------- utilidades de comparación y respuesta fija ---------------- */

/** Palabras significativas: sin tildes, sin signos, sin palabras vacías. */
const VACIAS = new Set([
  'para', 'pero', 'como', 'esta', 'este', 'esto', 'esos', 'esas', 'porque',
  'cuando', 'donde', 'desde', 'entre', 'sobre', 'tambien', 'tiene', 'tengo',
  'puede', 'quiero', 'quieres', 'necesito', 'usted', 'ustedes', 'hola',
  'buenas', 'buenos', 'dias', 'tardes', 'noches', 'gracias', 'favor',
]);

function palabras(t) {
  return new Set(
    (t ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((p) => p.length > 3 && !VACIAS.has(p)),
  );
}

/**
 * ¿Dos textos dicen lo mismo? Jaccard sobre palabras significativas.
 * El modelo cambia una coma o un sinónimo; la igualdad exacta nunca
 * disparaba (fallo del 2026-12-10). Umbral 0.6: mismo mensaje reescrito sí,
 * dos mensajes distintos no.
 */
function seParecen(a, b) {
  const A = palabras(a);
  const B = palabras(b);
  if (A.size === 0 || B.size === 0) return false;
  let comunes = 0;
  for (const p of A) if (B.has(p)) comunes += 1;
  const union = A.size + B.size - comunes;
  return comunes / union >= 0.6;
}

/** ¿El último mensaje del cliente pregunta por precio, plan o alcance? */
const TEMA_CERRADO = /(cu[aá]nt[oa]s?|cu[aá]l(es)?|precio|cuesta|vale|entran|incluye|plan|paquete|rondas?|secciones?|productos?)/i;

function preguntaDeAlcance(historial) {
  const ultimo = [...historial].reverse().find((m) => m.autor === 'cliente');
  return Boolean(ultimo && TEMA_CERRADO.test(ultimo.texto));
}

/**
 * Turno de rol fijo: la respuesta correcta cuando el cliente pisa precio,
 * plan o alcance y el modelo se atasca repitiéndose. NO cuesta tokens.
 * Una sola burbuja, una sola pregunta, y devuelve el foco al dolor
 * (el trabajo del Recepcionista). Devuelve null si no aplica.
 */
function esPregunta(texto) {
  if (!texto) return false;
  // P7 (2026-12-14): antes se buscaba solo el '?' literal. El modelo a veces
  // cierra la pregunta con el signo de apertura '¿' y sin el de cierre, o usa
  // U+FF1F (?) de ancho completo. Entonces el turno no se contaba, el bot
  // seguía preguntando y la conversación se alargaba de más.
  return /[?¿？]/.test(texto);
}

function turnoDeRol(historial) {
  const preguntasHechas = historial.filter(
    (m) => m.autor === 'cerebro' && esPregunta(m.texto),
  ).length;
  if (!preguntaDeAlcance(historial)) return null;

  if (preguntasHechas >= 3) {
    return 'Eso del plan lo cierra con usted el equipo comercial, por escrito y sin sorpresas. Cuénteme lo que más le urge resolver y ya con eso sigo.';
  }
  return 'El detalle del plan lo ve con usted el equipo comercial, por escrito y antes de empezar: sin sorpresas. Mientras tanto, ¿qué es lo que hoy le está costando más tiempo o más ventas en su negocio?';
}

/**
 * El "Sí" (2026-12-10). El CEO aclaró la causa real: la plantilla vieja de
 * precio se dictaba literal y respondía a "¿tiene precio?", no a "¿cuánto
 * cuesta?". El modelo la copiaba y el cliente leía algo que no seguía su
 * pregunta. Prohibirlo por prompt ya falló (13:27 salió "Sí se puede").
 * Ahora se reescribe por código: se quita solo el arranque afirmativo y se
 * deja la frase pegada a lo que preguntó el cliente.
 */
const ARRANQUES_VACIOS = [
  /^\s*s[ií],?\s+se\s+puede[^.]*\.\s*/i,
  /^\s*s[ií],?\s+claro(,|\s+que\s+s[ií])?[^.]*\.\s*/i,
  /^\s*claro\s+que\s+s[ií][^.]*\.\s*/i,
  /^\s*por\s+supuesto[^.]*\.\s*/i,
  /^\s*definitivamente[^.]*\.\s*/i,
  /^\s*s[ií]\s+tiene\s+precio[^.]*\.\s*/i,
  /^\s*s[ií],?\s+/i,
];

function sinArranqueVacio(texto) {
  let t = texto;
  for (const re of ARRANQUES_VACIOS) {
    const antes = t;
    t = t.replace(re, '');
    if (t !== antes && t.trim().length > 40) break;
  }
  t = t.trim();
  if (!t) return texto;
  return t.charAt(0).toUpperCase() + t.slice(1);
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
 * Cuando el cliente pregunta el precio (o muestra miedo al costo).
 * Decisión del CEO (2026-12-06): NO se suelta ninguna cifra, pero tampoco se
 * evade. Se quita el miedo: el cliente no quiere que lo estafen.
 *
 * Cambio del CEO (2026-12-09): la versión anterior le dictaba las tres frases
 * y el modelo las copiaba literales — dos clientes recibieron la misma
 * respuesta y a "¿cuánto cuesta?" contestaba "sí tiene precio", que es
 * responder otra cosa. Ahora se da la intención, nunca las palabras.
 */
const REGLAS_PRECIO = [
  'Si el cliente pregunta el precio o dice que tiene miedo de que le cobren mucho, NUNCA des una cifra.',
  'Lo que el cliente teme es que lo estafen. Contesta a ESA preocupación, no a la pregunta literal: el precio se fija por escrito antes de empezar, y los cambios o agregados ADICIONALES a los que ya vienen estipulados en su plan se cobran aparte, siempre explicados antes.',
  'NUNCA prometas que el precio no sube con nada. Lo estipulado va incluido; lo que exceda el plan (rondas extra, productos extra en E-commerce, secciones extra) se cotiza aparte porque se necesita.',
  'NUNCA empieces un mensaje con "Sí", "Sí,", "Sí tiene precio", "Claro que sí", "Por supuesto" ni "Definitivamente", aunque estés contestando otra pregunta: suena a plantilla. Empieza por el dato o por la acción.',
  'No uses una frase fija. Escribe lo que diría una persona real que atiende, con tus propias palabras, distinto cada vez.',
  'Si en este hilo ya explicaste cómo va el precio, NO lo vuelvas a explicar: retoma la conversación o pide el dato que falte.',
  'Después de contestar el precio, sigue escuchando: si hace falta un dato, pídalo UNA sola vez.',
].join('\n- ');

/**
 * Reparto de roles (aclarado por el CEO el 2026-12-09).
 * El Recepcionista atiende y clasifica; el Vendedor es quien habla de
 * planes, alcance, cifras y cierre. El 2026-12-09 el Recepcionista dijo
 * "los 60 productos van incluidos en el plan" (el plan trae 15): estaba
 * vendiendo sin saber, y esa promesa costaba $90.
 */
const REGLAS_ROL = [
  'TU PAPEL ES ATENDER Y CLASIFICAR. No vendes, no cierras, no negocias.',
  'Lo tuyo: entender el dolor del cliente, deducir su rubro y el servicio probable, y pasar el caso al equipo comercial.',
  'NO hables de lo que incluye cada plan, de productos, secciones, rondas ni cifras. Eso es del vendedor.',
  'Si el cliente pregunta por el alcance del plan ("¿cuántos productos entran?", "¿cuántas secciones?", "¿cuántas rondas?"), contesta que eso lo revisa el equipo comercial con él y sigue con el dolor.',
  'NUNCA afirmes que algo "va incluido" ni que "va aparte": no conoces el detalle del plan contratado y no te toca decidirlo.',
  'CLASIFICAS CON LO QUE EL CLIENTE CUENTA, sin interrogarlo: si hay dolor concreto, deja datos de contacto y su caso encaja en lo que hacemos, es un lead calificado.',
  'Si solo pregunta por curiosidad, no cuenta ningún dolor o no deja datos, no es cliente todavía: atiéndelo con cortesía, pero NO lo empujes al formulario ni al vendedor.',
  'Al lead calificado le mandas el formulario de diagnóstico: es obligatorio, sin él no hay calificación ni traspaso.',
  'Al vendedor no lo pasas tú en el chat: lo pasa el formulario cuando el cliente lo llena.',
].join('\n- ');

/**
 * Si el hilo ya trae el saludo de la web, el Recepcionista NO vuelve a saludar:
 * el cliente recibiría dos bienvenidas seguidas de robot.
 * Estas reglas se añaden solo en ese caso.
 */
const REGLAS_SIN_SALUDO = [
  'El hilo ya tiene un saludo de bienvenida: NO vuelvas a saludar ni te presentes.',
  'Arranca directo con la respuesta, como quien sigue una conversación ya empezada.',
].join('\n- ');

/**
 * Muletillas de apertura. Pedido del CEO (2026-12-08): en 4 mensajes el
 * Recepcionista abrió con "Buena pregunta", "Qué rico", "Perfecto" y se
 * notaba el patrón de robot. Un cliente listo lo detecta.
 */
const REGLAS_SIN_MULETILLAS = [
  'NO abras tus mensajes con muletillas de robot. Prohibido empezar con: "Buena pregunta", "Excelente pregunta", "Qué rico", "Perfecto", "Genial", "Entendido", "Claro que sí".',
  'Empieza directo con el contenido: lo que contestas o lo que preguntas. Sin cumplidos de relleno delante.',
  'No repitas la misma apertura dos mensajes seguidos.',
].join('\n- ');

/**
 * Lo que el cliente YA dijo (2026-12-12). El CEO probó el chat y el bot
 * volvió a preguntar los productos después de que él contestara "ya te los
 * dije", y preguntó el nombre después de reconocer que no había. Además
 * contestó "Tranquilo" a un cliente molesto.
 * Esto no se arregla solo con el prompt: la lista de datos ya dichos se
 * calcula por código y se inyecta como bloque de NO PREGUNTAR.
 */
const REGLAS_NO_REPETIR_DATOS = (yaDichos) =>
  yaDichos.length
    ? [
        'El cliente YA contó esto en el hilo. Es información suya, no se pregunta otra vez:',
        ...yaDichos.map((d) => `  · ${d}`),
        '',
        'Si necesitas confirmar algo ya dicho, retómalo citándolo ("lo que me contaste de..."), NUNCA lo preguntes como si fuera nuevo.',
        'Si el cliente dice que no lo tiene o que no lo sabe (sin nombre, sin local, sin redes), se acepta y se sigue: se resuelve después. No se insiste.',
      ].join('\n')
    : '';

/** Tono: el cliente molesto no se calma con diminutivos ni "tranquilo". */
const REGLAS_TONO = [
  'Si el cliente corrige, se molesta o dice "ya te lo dije": NO lo calmes con "tranquilo", "no se preocupe" ni diminutivos.',
  'Reconoce el error en una palabra ("cierto", "tienes razón") y sigue con la conversación usando ese dato. Nada de disculpas largas.',
].join('\n- ');

/**
 * Datos que el cliente ya puso en su propio texto (2026-12-12).
 * Se detectan con patrones sencillos sobre lo que escribió el cliente y se
 * enumeran al modelo. Es deliberadamente conservador: si no hay certeza, no
 * se marca, porque marcar de más le impediría preguntar lo que falta.
 */
function datosYaDichos(historial) {
  const delCliente = historial
    .filter((m) => m.autor === 'cliente')
    .map((m) => m.texto.toLowerCase())
    .join(' ');

  const out = [];
  if (/vendo|comerciante|tengo un negocio|mi negocio|tienda/.test(delCliente)) {
    out.push('que es comerciante o tiene un negocio');
  }
  if (/producto|art[ií]culo|mercanc[ií]a|catálogo|catalogo/.test(delCliente)) {
    out.push('que vende productos (ya dijo cuáles: NO vuelvas a preguntar el tipo de producto)');
  }
  const sinNombre = /no tengo nombre|no tiene nombre|sin nombre|no le he puesto nombre/.test(delCliente);
  if (sinNombre) {
    out.push('que NO tiene nombre para el negocio: quedó aceptado, se define al crear la web');
  } else if (/se llama|mi negocio es|la tienda se llama/.test(delCliente)) {
    out.push('el nombre de su negocio');
  }
  if (/solo por whatsapp|por whatsapp|estados|whatsap/.test(delCliente)) {
    out.push('que vende solo por WhatsApp / publicando estados');
  }
  // 2026-12-14 (P2): antes solo se miraba la palabra suelta y la frase real
  // del cliente ("entrego personalmente") se escapaba → el bot repreguntaba
  // la entrega. Ahora se mira cómo lo escribe la gente de verdad.
  const sinLocal =
    /no tengo local|sin local|no tengo tienda f[ií]sica|trabajo desde (mi )?casa|desde casa|a domicilio|no tengo (un )?local/.test(
      delCliente,
    );
  const conLocal = /tengo local|tengo tienda|local f[ií]sico|tengo un local|tengo mi local/.test(delCliente);
  if (sinLocal) {
    out.push('que NO tiene local físico (trabaja desde casa o reparte a domicilio)');
  } else if (conLocal) {
    out.push('que tiene local físico');
  }

  if (
    /entrego personalmente|lo llevo yo|los llevo yo|a domicilio|delivery|hago delivery|entrego en (la )?puerta|entrego yo|reparto|coordino por whatsapp|voy a domicilio|entrego a domicilio/.test(
      delCliente,
    )
  ) {
    out.push(
      'cómo entrega los pedidos (ya lo dijo: NO vuelvas a preguntar si tiene local o si entrega a domicilio)',
    );
  }
  return out;
}

/**
 * Pide la respuesta al modelo.
 * @param {Array<{autor:string,texto:string}>} historial
 * @param {string} leadId  el lead de ESTA conversación (para el enlace real)
 */
async function pensar(historial, leadId, aviso = null, diagnostico = null) {
  const yaSaludo = historial.some(
    (m) => m.autor === 'cerebro' && /^hola, soy el asistente/i.test(m.texto.trim()),
  );

  // El enlace lo pone el sistema, no el modelo: el modelo se lo inventaba
  // (dominio que no es el nuestro y un lead de relleno en julio de 2026).
  const enlace = `${ENLACE_WEB}/diagnostico?lead=${encodeURIComponent(leadId)}`;
  const reglasEnlace = [
    `Si llegas a cerrar con el diagnóstico, el ÚNICO enlace válido es este, tal cual: ${enlace}`,
    'Está prohibido inventar otro dominio, otro lead o otro formulario.',
  ].join('\n- ');

  // Lo que de verdad faltaba: el resumen de qué preguntó él, qué contestó
  // el cliente y qué queda pendiente. Sin esto el modelo veía sus preguntas
  // pero no las respuestas, y volvía a pedir el mismo dato.
  // Tope real: una misma pregunta solo puede salir DOS veces en el hilo.
  // A la tercera se suelta, aunque el dato siga faltando: el diagnóstico
  // lo saca después. Un humano tampoco repite lo mismo tres veces.
  const TOPE_PREGUNTA = 2;
  const clave = (t) =>
    t
      .toLowerCase()
      .replace(/[^a-záéíóúñ0-9 ]+/g, '')
      .split(' ')
      .filter((p) => p.length > 4)
      .slice(0, 6)
      .sort()
      .join('|');

  const vecesPreguntada = new Map();
  const transcurrido = [];
  let ultimaPregunta = null;
  // Frases que el cerebro YA dijo en este hilo. Ahora mismo el modelo recibe
  // su propio historial como 'assistant', y con DeepSeek eso basta para que
  // copie su mensaje anterior cuando el cliente pregunta algo incómodo.
  // Se le dan etiquetadas aparte, con la orden explícita de no repetirlas.
  const yaDichas = [];

  for (const m of historial) {
    const esCerebro = m.autor === 'cerebro';
    const limpio = m.texto.trim().replace(/\s+/g, ' ');

    if (esCerebro && limpio.includes('?')) {
      ultimaPregunta = limpio.slice(0, 160);
      const k = clave(limpio);
      vecesPreguntada.set(k, (vecesPreguntada.get(k) ?? 0) + 1);
    } else if (!esCerebro && ultimaPregunta) {
      transcurrido.push(`  · Preguntaste: "${ultimaPregunta}"\n    Cliente contestó: "${limpio.slice(0, 200)}"`);
      ultimaPregunta = null;
    }
    if (esCerebro) yaDichas.push(limpio.slice(0, 220));
  }

  let pendiente = '';
  if (ultimaPregunta) {
    const veces = vecesPreguntada.get(clave(ultimaPregunta)) ?? 1;
    pendiente =
      veces >= TOPE_PREGUNTA
        ? `\n  · Ya preguntaste: "${ultimaPregunta}"\n    y el cliente NO la contestó. Ya la hiciste ${veces} veces: SUÉLTALA.\n    Sigue con la conversación sin ese dato; el diagnóstico lo saca después.`
        : `\n  · Seguiste preguntando: "${ultimaPregunta}"\n    y el cliente NO ha contestado todavía: NO vuelvas a hacerla en este turno.`;
  }

  const reglasHilo = transcurrido.length || pendiente
    ? [
        'Lo que ya pasó en este hilo (NO lo vuelvas a preguntar):',
        ...transcurrido.slice(-4),
        pendiente,
        '',
        'Si el cliente te hace una pregunta, CONTÉSTALA primero y en la misma burbuja.',
        'Si un dato falta y el cliente no lo dio, se pide UNA sola vez, y solo si hace falta para seguir.',
      ]
        .filter((l) => l !== undefined && l !== '')
        .join('\n')
    : [
        'Si el cliente te hace una pregunta, CONTÉSTALA primero y en la misma burbuja.',
      ].join('\n');

  const reglasNoRepetir = yaDichas.length
    ? [
        'TUS MENSAJES ANTERIORES EN ESTE HILO (prohibido repetirlos, ni enteros ni casi iguales):',
        ...yaDichas.slice(-4).map((t, i) => `  ${i + 1}. "${t}"`),
        '',
        'Si el cliente pregunta algo que ya pisa un tema que tocaste, respóndelo con OTRA frase y avanza la conversación: no devuelvas la misma burbuja. Una pregunta nueva exige una respuesta nueva.',
      ].join('\n')
    : '';

  const reglas = [
    REGLAS_CHAT,
    REGLAS_SIN_MULETILLAS,
    REGLAS_PRECIO,
    REGLAS_ROL,
    REGLAS_TONO,
    reglasEnlace,
    yaSaludo ? REGLAS_SIN_SALUDO : null,
  ]
    .filter(Boolean)
    .join('\n- ');

  // 2026-12-12: qué datos ya contó el cliente, calculados por código.
  // El modelo no los deduce del historial; se le dan servidos.
  const yaDichos = datosYaDichos(historial);
  const reglasDatos = REGLAS_NO_REPETIR_DATOS(yaDichos);

  // Si ya llenó el formulario, el bot lo sabe y deja de pedirlo.
  const reglasFormulario = diagnostico
    ? [
        'El cliente YA llenó el formulario de diagnóstico. NO le pases el enlace otra vez ni le pidas que lo llene.',
        'Agradece su tiempo y dile que el equipo comercial lo contacta por el teléfono que dejó. Si necesita algo más, sigue atendiendo con normalidad.',
      ].join('\n')
    : '';

  const mensajes = [
    {
      role: 'system',
      content:
        `${leerPrompt()}\n\n---\n## REGLAS DE ESTE CANAL (prevalecen)\n- ${reglas}` +
        `\n\n## LO QUE YA PASÓ EN ESTE HILO\n${reglasHilo}` +
        (reglasDatos ? `\n\n## DATOS QUE EL CLIENTE YA DIO\n${reglasDatos}` : '') +
        (reglasFormulario ? `\n\n## FORMULARIO YA COMPLETADO\n${reglasFormulario}` : '') +
        (reglasNoRepetir ? `\n\n## NO REPETIR\n${reglasNoRepetir}` : '') +
        (aviso ? `\n\n## CORRECCIÓN OBLIGATORIA PARA ESTA RESPUESTA\n${aviso}` : ''),
    },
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
    //    Se corta en 2+ mensajes del cerebro seguidos (el saludo doble de la
    //    web): el modelo no debe ver una bienvenida repetida y copiarla.
    const filas = await rest(
      `mensajes?lead_id=eq.${encodeURIComponent(lead_id)}&select=id,autor,texto,estado,creada&order=creada.desc&limit=${CONTEXTO_MSGS}`,
    );
    let historial = (filas ?? []).reverse();
    while (historial.length >= 2 && historial[0].autor === 'cerebro' && historial[1].autor === 'cerebro') {
      historial = historial.slice(1);
    }

    if (historial.length === 0) {
      log(`lead ${lead_id}: hilo vacío, no pienso`);
      return;
    }

    // 3. Pensar.
    const arranque = Date.now();
    // 2026-12-12: ¿ya llenó el formulario? Si sí, el bot deja de pedirlo.
    let diagnostico = null;
    try {
      const d = await rest(
        `diagnosticos?lead_id=eq.${encodeURIComponent(lead_id)}&select=lead_id,nombre,creada&limit=1`,
      );
      diagnostico = Array.isArray(d) && d.length ? d[0] : null;
    } catch {
      /* si falla, se atiende igual: solo no se enterará del formulario */
    }

    let respuesta = await pensar(historial, lead_id, null, diagnostico);

    // 3.b Anti-repetición por código (2026-12-10). Antes se comparaba por
    // igualdad exacta y el modelo cambiaba una coma: jamás se disparaba.
    // Ahora se mide SOLAPAMIENTO DE PALABRAS (Jaccard) contra lo último que
    // dijo el cerebro, y contra el mensaje anterior del propio cerebro en el
    // hilo. Si repite, NO se reintenta con el modelo (gasta créditos y suele
    // volver a fallar): se usa el turno de rol fijo, que ya está escrito.
    const ultimoCerebro = [...historial].reverse().find((m) => m.autor === 'cerebro');
    if (ultimoCerebro && seParecen(ultimoCerebro.texto, respuesta)) {
      log(`lead ${lead_id}: respuesta repetida detectada, cambio a turno de rol`);
      respuesta = turnoDeRol(historial) ?? respuesta;
    }
    // 3.c El "Sí" de la plantilla vieja (aclarado por el CEO, 2026-12-10):
    // la plantilla respondía a "¿tiene precio?" cuando el cliente preguntó
    // "¿cuánto cuesta?". Se quitaba por prompt y seguía saliendo. Aquí se
    // reescribe el arranque por código: el modelo no manda en esa palabra.
    const limpia = sinArranqueVacio(respuesta);
    if (limpia !== respuesta) {
      log(`lead ${lead_id}: arranque "Sí/claro" recortado`);
      respuesta = limpia;
    }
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

  // Barrido de arranque (2026-12-10): si el proceso muere a mitad de un
  // turno, el mensaje se queda en 'procesando' y queda huérfano para
  // siempre — la cola solo toma 'pendiente'. Ese fue el "fetch failed" en
  // bucle de hoy. Al arrancar se devuelven a la cola los atascados.
  try {
    const rescate = await rest('mensajes?estado=eq.procesando', {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ estado: 'pendiente' }),
    });
    if (Array.isArray(rescate) && rescate.length) {
      log(`barrido: ${rescate.length} mensaje(s) atascado(s) devuelto(s) a la cola`);
    }
  } catch (e) {
    log(`barrido fallido (no es fatal): ${e.message}`);
  }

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
