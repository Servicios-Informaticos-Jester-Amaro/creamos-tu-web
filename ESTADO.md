# ESTADO.md — Creamos Tu Web · El chat privado

> **Este es el documento que se lee al abrir una sesión nueva.**
> Si hay conflicto entre este archivo y la memoria de un día concreto, gana el más reciente
> y se corrige este.
>
> Última actualización: **2026-11-29 09:00 UTC** · Sesión cerrada con el PASO 2 terminado.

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

> ⚠️ **El unico bloqueo del VPS 2 es el modelo.** Sin proveedor configurado, Hermes
> duerme. La pausa original fue por saldo DeepSeek (~$1.69) y la pasarela de recarga
> caida. Confirmar con el Jefe si recargo antes de disenar el paso 3.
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

## 4. DÓNDE ESTAMOS (2026-11-29, 09:00 UTC)

```
PASO 1  Página /chat en producción                          ✅ HECHO
PASO 2  Guardar los mensajes en el servidor                 ✅ HECHO HOY
PASO 3  Conectar el cerebro real                            ⬜ SIGUIENTE
PASO 4  Panel tipo WhatsApp Web con contraseña              ⬜
PASO 5  Probar con 2 clientes simultáneos                   ⬜
```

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

Ya NO se pregunta por el VPS 2: está comprado, endurecido y con Hermes instalado.
Lo único que falta saber de él es una cosa, y solo el Jefe la tiene:

```
1. ¿Recargaste el saldo de DeepSeek desde el 23-nov?
   → Si SÍ: el paso 3 puede encender el cerebro en el VPS 2 de una vez.
   → Si NO: hay que resolver el pago primero (la pasarela rechazaba la tarjeta).

2. ¿Empezamos por el paso 3 (chat) o por alinear los cerebros?
   → Mi recomendación: paso 3. El chat sin cerebro no sirve de nada,
     y alinear cerebros se hace mejor con el canal ya funcionando.
```

**Regla de conducta (el Jefe me lo reclamo el 29-nov):** no volver a preguntar lo que
está escrito en `MEMORY.md` o en `memory/*.md`. Buscar primero, preguntar después.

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
