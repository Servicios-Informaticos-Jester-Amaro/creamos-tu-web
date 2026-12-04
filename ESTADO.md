# ESTADO.md — Creamos Tu Web · El chat privado

> **Este es el documento que se lee al abrir una sesión nueva.**
> Si hay conflicto entre este archivo y la memoria de un día concreto, gana el más reciente
> y se corrige este.
>
> Última actualización: **2026-11-29 17:00 UTC** · PASO 3 (A) y (B) terminados. Falta (C).

---

## 1. PARA QUÉ EXISTE ESTO (el porqué — leerlo antes de tocar código)

**El problema real:** Meta/WhatsApp Business API cobra. Telegram empezó a cobrar en
Venezuela y mucha gente no lo tiene. Si el negocio depende de una plataforma que cobra
o que el cliente no usa, **el negocio no es del Jefe**.

**La respuesta del Jefe:** un **chat privado dentro de su propia web**. Con enlace. Donde
el **Recepcionista** (uno de los cerebros) atiende al cliente en vivo.

**La ventaja que se está comprando:**
```
24 horas, sin que nadie esté pendiente.
```
Palabras del Jefe: *"si usamos IA para tener un negocio digital y automatizado, debe ser
24h — esa es la ventaja"*. No es un chat de soporte: es **la oficina atendiendo sola**.

**Y hay una segunda razón, más grande que el chat:** demostrar que el equipo de cerebros
funciona. El chat es la **puerta de entrada** donde alguien finalmente ve a los cerebros
trabajando. Sin puerta, los cerebros son prompts en una carpeta.

**Quién hace qué — no confundir:**
```
Recepcionista   atiende por chat, N clientes a la vez, sin cola
Vendedor        cierra. Velocity = Cierre Invisible, todo por chat,
                sin llamadas ni reuniones
El Jefe         NO atiende clientes. Mira el panel.
Claw (yo)       NO atiende clientes. Construye la maquinaria en el VPS 1.
```

---

## 2. ARQUITECTURA DE DOS VPS (la pieza que faltaba y costó entender)

```
VPS 1 · Melbicom · host `hermes-vps` · IP 162.247.153.98   ← AQUÍ ESTOY (Claw)
    Solo se construye: cerebros, prompts, código, despliegues.
    Nada de aquí atiende clientes.

VPS 2 · vpsdime.com · 104.237.13.86 · Dallas · Ubuntu 24.04.5 · 2 vCPU / 4 GB / 20 GB
    Ahí VIVEN los cerebros (Hermes Agent de Nous Research) y desde ahí atienden.
    Se llama "Hermes Agent VPS". Un solo usuario: J.A.
```

**Estado del VPS 2 (verificado en memoria del 22 y 23-nov):**
```
COMPRADO Y PAGADO    factura #703039 · 22/11/2026 · tarjeta Binance · $5/mes
PERIODO DE SERVICIO  22/11/2026 → 21/12/2026  (vpsdime NO da gracia: suspende el mismo dia)
PANEL                https://vpsdime.com/manage/121518  (la Console del panel salva si SSH falla)
ENDURECIDO           SSH solo llave · contraseña desactivada · fail2ban · UFW 22/80/443
                     actualizaciones automaticas · log en /root/instalacion-hermes.log
HERMES               v0.23.3 INSTALADO
MODELO               ⚠️ VACIO (llm.provider / llm.model)  ← unico bloqueo real
SSH desde aqui       ssh -i /root/.ssh/hermes_vps2 -p 22 root@104.237.13.86
RECORDATORIO         automation dia 19 de cada mes, 13:00 Caracas (revisar saldo tarjeta)
```

> ⚠️ **El proveedor de modelo es DEEPSEEK, con los créditos del Jefe. Decision cerrada.**
> Los proveedores de API gratuita **no resolvieron nada** (hablado muchas veces). No proponer
> OpenRouter, ni Gemini gratis, ni Claude gratuitos, ni "uno barato para probar".
> DeepSeek es la decision, ya discutida.
>
> **El estado del modelo NO es un fallo.** Aun no se ha llegado a esa etapa. Hermes esta
> instalado y esperando; el orden del plan es conectar el chat (paso 3) y despues encender
> el modelo. Que `hermes -z` avise "not connected to any AI provider" es lo esperado hoy.
>
> **Nunca** cambiar el puerto SSH a 443 en este VPS: ya se intento y se perdio el acceso
> (socket activation de Ubuntu 24.04 + UFW en el mismo paso).

---

## 3. DECISIONES CERRADAS (no re-discutir sin el Jefe)

| Decisión | Qué se eligió | Por qué |
|---|---|---|
| **Camino B** | La web NO habla directo con el VPS 2. Escribe en una cola, el VPS 2 la recoge. | WebSocket directo expondría el VPS 2 a internet. |
| **Dónde vive el chat** | En la landing, ruta `/chat`, igual que `/diagnostico`. | Un dominio aparte fragmenta la marca y complica el enlace. |
| **Atención** | 24 h, sin cola, sin turnos. | Es la ventaja competitiva. |
| **Panel** | Tipo WhatsApp Web: lista a la izquierda, conversación a la derecha. | Es lo que el Jefe ya sabe usar. |
| **Base de datos** | Supabase, proyecto **`creamos-tu-web-chat`**, separado del POS IA. | No mezclar tablas ni romper el otro producto. |
| **Llave del navegador** | `publishable` (`sb_publishable_...`), **no** la `anon` legacy. | Las legacy mueren a principios de 2027. |
| **Seguridad** | RLS con `using (true)` para leer/escribir. **Sin DELETE desde la web.** | El cliente escribe, no borra. Lo que se dice, queda. |
| **Sin base disponible** | El chat cae a `localStorage` y sigue funcionando. | Nunca dejar al cliente con una pantalla muerta. |
| **Modelo de contacto** | Lead que escribe → WhatsApp normal (ventana 24 h). Lead de Partner → UN mensaje con el enlace. | El Jefe no atiende; el Partner reparte, el cerebro recibe. |
| **Variables en Vercel** | Tipo `Config`, los 3 entornos, **nunca `Secret`**. | Si es `Secret`, el bundle no las recibe y el chat queda mudo. |

---

## 4. DÓNDE ESTAMOS (2026-11-29, 17:00 UTC)

```
PASO 1  Página /chat en producción                          ✅ HECHO
PASO 2  Guardar los mensajes en el servidor                 ✅ HECHO HOY
PASO 3  Conectar el cerebro real                            🟡 2 de 3 partes
          (A) cola en Supabase                              ✅
          (B) el chat espera la respuesta real del cerebro  ✅ HECHO HOY
          (C) el buceo en el VPS 2 que conteste             ⬜ SIGUIENTE
PASO 4  Panel tipo WhatsApp Web con contraseña              ⬜
PASO 5  Probar con 2 clientes simultáneos                   ⬜
```

### PASO 3 (A) y (B) · qué se hizo y cómo se probó
```
(A) cola       columna estado (pendiente/procesando/listo) + índice + vista
               cola_pendiente con security_invoker=true. Probada en un Postgres 16
               desechable, la migración completa desde cero.

(B) chat       src/components/ChatPrivado.tsx → responder()
               Antes: 7 s fijos y escribía RESPUESTAS_PUENTE[índice] (4 frases).
               Ahora: mira la base cada 3 s (SONDEAR_MS) y pinta la burbuja en
               cuanto aparece un mensaje 'cerebro' que no estaba en pantalla.
               Los puntitos duran lo que tarda el cerebro (mínimo 3.5 s).
               Tope 60 s (ESPERA_MAXIMA_MS): si no llega, entra el relleno como
               RED DE SEGURIDAD y el mensaje del cliente sigue 'pendiente' para
               que el buceo lo retome. Ya no es el primer recurso.

Prueba real  supabase/prueba-paso3b.sh contra el Supabase de verdad, con la
             llave pública del navegador:
               crear conversación        201
               cliente escribe           quedó 'pendiente'
               cola_pendiente            devolvió el mensaje
               cerebro escribe (desde fuera del navegador)
               buceo marca listo         204
               leer hilo                 las 2 burbujas en orden
             typecheck ✅  lint ✅  build ✅ (dist/assets/index-B1n92xdP.js)
             commit b87bda0
```

**Lo que falta para que sea real de punta a punta:** la parte (C), el buceo en el
VPS 2. Mientras Hermes siga con el modelo vacío, el chat esperará 60 s y usará el
relleno. Los mensajes del cliente quedan 'pendiente' en la base y los contestará
el cerebro cuando esté encendido.

### PASO 2 · qué se hizo exactamente y cómo se probó
```
Supabase     https://fuvjteqizzgozwogfybp.supabase.co
             tablas: conversaciones (PK lead_id), mensajes (FK cascade)
             RLS activo. La llave publica NO puede borrar (verificado).
Vercel       VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY (tipo Config, 3 entornos)
             Redeploy → bundle assets/index-Ddn6HGgZ.js con la URL incrustada
Prueba real  crear conversacion 201 · escribir 201 · escribir 201 · leer OK
Limpieza     filas de prueba borradas por el Jefe con supabase/limpieza.sql
             estado final: conversaciones [] · mensajes []
```

### Lo que todavía NO es real
```
Las respuestas del chat son de relleno (RESPUESTAS_PUENTE, 4 frases en orden).
Eso lo arregla el PASO 3. Hoy el chat guarda bien, pero no piensa.
```

---

## 5. HACIA DÓNDE VAMOS (el orden y por qué ese orden)

```
PASO 3  El puente con el cerebro.
        El chat deja de contestar frases fijas. El Recepcionista responde con su
        personalidad, detectando si el que escribe es Partner o lead.
        POR QUÉ AHORA: sin esto, todo lo anterior es una caja de texto bonita.
        Es el paso que convierte el proyecto en negocio.

PASO 4  El panel.
        Una sola pantalla, con contraseña, con todas las conversaciones.
        POR QUÉ DESPUÉS: el panel sin cerebro no tiene nada que mostrar.

PASO 5  Dos clientes a la vez.
        La prueba que dice si el Recepcionista aguanta sin pisarse.
        POR QUÉ AL FINAL: es la prueba de fuego, no se hace antes de tiempo.
```

**Después del paso 5, el chat está terminado.** Lo que queda es pulir cerebros y
sincronizar al VPS 2.

---

## 6bis. REPARTO DE MODELOS POR CEREBRO (decisión 2026-12-04)

```
Se aplica en el VPS 2, cuando los cerebros estén colocados allí.
Probado con peticiones reales el 2026-12-03 — NO es de oído.

director          -> deepseek-flash    texto
recepcionista     -> deepseek-flash    texto
vendedor          -> deepseek-flash    texto
jefe-operaciones  -> deepseek-flash    texto
contador          -> deepseek-flash    texto
publicista        -> deepseek-flash    texto
verificador       -> openrouter/openai/gpt-5.1-codex-mini   texto+imagen   <-- ÚNICO con visión
                      (cambiado 2026-12-04 tras comparativa real; requiere saldo en OpenRouter)
abogado           -> deepseek-v4-pro   texto
programador       -> deepseek-v4-pro   texto
rescatista        -> deepseek-v4-pro   texto
```

Regla: `flash` en lo que corre mucho; `v4-pro` en lo que un error cuesta caro.
El ahorro real viene de NO pagar `v4-pro` en el cerebro que corre 50 veces al día,
más el caché de contexto (caché lectura $0.006/M = 1/50 del precio).

Hechos comprobados (2026-12-03):
  · deepseek-flash SÍ ve imágenes. Leyó una captura real de /panel (1280x720):
    "Panel / campo CLAVE / botón Entrar" en 2,6 s, 865 tokens, ~$0.0004.
  · deepseek-v4-pro NO ve imágenes ("no puedo ver la imagen").
  · deepseek-chat NO ve imágenes.
  · deepseek-chat, deepseek-flash y deepseek-v4-pro responden OK a chat.

### Comparativa real de modelos (2026-12-04) — resultados medidos

```
PRUEBA 1 VISION (captura real de /panel 1280x720)
  deepseek-flash        OK  Panel/CLAVE/Entrar    2,6 s   $0,0004
  gpt-5.1-codex-mini    OK  Panel/CLAVE/Entrar   10,2 s   $0,0006
  gpt-4.1-mini          OK  Panel/CLAVE/Entrar    9,1 s   $0,0007
  deepseek-v4-pro       NO  no puede ver
  gpt-5.1               NO  HTTP 402 sin saldo en OpenRouter

PRUEBA 2 AUDITORIA DE CODIGO (chat.ts con bug sembrado: i <= length)
  deepseek-flash        OK  linea 24, explica TypeError    4,0 s   $0,0003
  gpt-5.1-codex-mini    OK  linea 28, explica TypeError   13,7 s   $0,0020
  deepseek-v4-pro       medio: lo huele pero gasta 1500 tokens razonando y NO cierra

PRUEBA 3 HILO LARGO (8 mensajes, recuperar 3 datos)
  gpt-5.1-codex-mini    OK  San Carlos / 4 secciones / 50% al firmar   $0,00015
```

Decision: Verificador -> `gpt-5.1-codex-mini`. Programador sigue en `deepseek-v4-pro`
(ahi razonar largo es bueno, no malo) y no necesita imagenes.

Saldo OpenRouter al 2026-12-04: usage total $0,1836, **sin saldo disponible** -> hay que recargar.
Ojo: OpenAI directo esta bloqueado por pais desde Venezuela; OpenRouter es la via que funciona.

### Pago: OpenRouter vs OpenAI directo (Venezuela) — 2026-12-04

- **OpenAI directo: descartado.** Bloquea por país desde Venezuela (tanto la web como la API).
  Ni siquiera se puede crear cuenta/facturar sin VPN y una tarjeta extranjera.
- **OpenRouter: la vía que funciona.** Acepta tarjetas internacionales y cripto, no bloquea por IP
  de Venezuela, y además da un solo punto para cambiar de modelo sin reconfigurar nada.
- **Coste del peaje:** OpenRouter cobra ~5% al recargar (mínimo $0,80 en algunas vías). Sobre $5
  son ~$0,25 → se reciben ~$4,75 de saldo. Aceptable frente a no poder pagar nada.
- **Alternativa sin peaje:** créditos de OpenAI comprados por terceros — más caro y con riesgo de
  cuenta bloqueada. **No recomendado.**

Laboratorio de visión (NO productivo): Colab T4 + Ollama qwen2.5vl:7b (16k ctx) por
túnel Cloudflare. Solo para probar prompts de visión sin gastar. Nunca donde un
cliente espera: la sesión muere a las 12 h y la URL cambia en cada reinicio.
Archivo de preparación en VPS 1: /root/.openclaw/workspace/tunel_url.txt (permisos 600, vacío).

El reparto está escrito en la cabecera de cada archivo de cerebro
(`Negocio/biblioteca/cerebros/*.md`) y resumido en `00-INDICE.md`.

---

## 6. LO QUE FALTA FUERA DEL CHAT (no olvidar)

```
CEREBROS
  ⬜ 01-manual-partner.md      ya no pasa datos: reparte UN link por Partner
  ⬜ 02-el-recepcionista.md    la entrada cambia: recibe por CHAT, no por audio
  ⬜ 08-el-publicista.md §5.1  alineación legal
  ⬜ Revisar 00, 03, 06, 07, 09, 09bis
  ⬜ Buscar VOSEO en todos (Venezuela tutea; "resuelves" no lleva tilde)

NEGOCIO
  ⬜ Jefe borra las filas PRUEBA de la hoja (Contactos y Diagnosticos)
  ⬜ Plantilla web-cliente (en pausa)
  ⬜ Meta provider + plantilla aprobada (sin prisa)
  ⬜ Captcha Turnstile (solo si aparecen bots)

CIERRE DE CONSTRUCCIÓN (no antes)
  ⬜ Revocar el token de GitHub
  ⬜ Sincronizar al VPS 2, una sola vez, con hashes
```

---

## 7. LO QUE HAY QUE PREGUNTARLE AL JEFE AL EMPEZAR MAÑANA

Ya NO se pregunta por el VPS 2: esta comprado, endurecido y con Hermes instalado.
Ya NO se pregunta por el proveedor de modelo: es **DeepSeek**. Decision cerrada.

```
1. Empezar el PASO 3 (el puente del chat).
   → Construir aqui la parte de la web, y preparar el buceo del VPS 2
     para que recoja los mensajes de Supabase.

2. El modelo (DeepSeek) se enciende cuando se llegue a esa etapa,
   no antes. No es un bloqueo: es el siguiente tramo del camino.
```

**Regla de conducta (el Jefe me lo reclamo el 29-nov):** no volver a preguntar lo que
esta escrito en `MEMORY.md` o en `memory/*.md`. Buscar primero, preguntar despues.
Y **leer los documentos viejos del proyecto ANTES de escribir uno nuevo** — el 29-nov
puse "por confirmar" en el VPS 2 teniendo tres parrafos cerrados desde el 22.

---

## 8. DATOS QUE SE USAN A DIARIO

```
Producción     https://creamos-tu-web-eosin.vercel.app
               rutas: /  ·  /diagnostico?lead=...  ·  /chat?lead=...
Repo           github.com/Servicios-Informaticos-Jester-Amaro/creamos-tu-web
               rama main · último commit 977bb1d
Workspace      /root/.openclaw/workspace/Negocio/creamos-tu-web/
Supabase       https://fuvjteqizzgozwogfybp.supabase.co
Llave pública  sb_publishable_r80aQBdjApagoQqllNZ8ng_5lb8hSUT   (es pública, va en el bundle)

Valores fijos del chat — NO tocar sin que el Jefe lo pida:
  ESPERA_AGRUPAR_MS = 7000        (agrupar mensajes seguidos)
  puntitos "escribiendo" = 3500 + rand(2000)
```

---

## 9. REGLAS DE CONDUCTA CON EL JEFE (aprendidas a su costa)

```
· Antes de preguntar algo verificable → IR A VERLO. Preguntar solo cuando la respuesta
  cambia una decisión que no puedo tomar.
· El Jefe NO atiende clientes. Nunca pedirle que llame o escriba a un cliente.
· No usar "plazo" → "tiempo de ejecución" o "de entrega".
· No voseo. Venezuela tutea.
· Nunca cifras por WhatsApp.
· El Jefe espera hechos comprobados, no optimismo. Si algo falla, dijo cómo falla.
```
