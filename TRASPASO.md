# TRASPASO DE SESIÓN · 2026-12-12

<!-- project: path:/root/.openclaw/workspace -->

Este es el documento de continuidad. Léelo entero al empezar la próxima sesión.
Detalle día a día en `memory/2026-12-12.md` y `memory/2026-12-11.md`.

---

## 1. Contexto del negocio

El CEO (**Jester Amaro**, San Carlos, Cojedes, VE) está construyendo la web y el
sistema de captación de **Creamos Tu Web** (Servicios Informáticos J.A., RIF V-14899001-4).

- Repo: `/root/.openclaw/workspace/Negocio/creamos-tu-web` (GitHub `Servicios-Informaticos-Jester-Amaro/creamos-tu-web`, branch `main`)
- Web: `https://creamos-tu-web-eosin.vercel.app` (Vercel, build automático desde `main`)
- Backend: Supabase `https://fuvjteqizzgozwogfybp.supabase.co`
- Recepcionista IA ("buceo"): servicio `ctw-buceo` en el VPS, Node v22.23.2, modelo `deepseek-chat`

### Piezas del sistema

| Pieza | Qué hace |
|---|---|
| `/chat?lead=...` | Chat del cliente, protegido por token del hilo |
| `/diagnostico?lead=...` | Formulario de 5 preguntas (**no se toca su diseño**) |
| `buceo` | Contesta la cola del chat, clasifica y entrega el enlace del formulario |
| Panel del CEO | `/panel`, lee con `panel_hilos` / `panel_hilo` |
| Hoja Google (Apps Script) | Registro oficial del formulario, sigue funcionando |

---

## 2. Lo que está CERRADO y verificado

### Paso 5 — Chat cerrado (commit `fd3b48e`, en producción)

- `conversaciones.chat_token` + índice único parcial.
- Funciones `chat_abrir` / `chat_hilo` / `chat_escribir` (`security definer`, `search_path = public`), solo `execute` a anon.
- Políticas `using (true)` borradas; `revoke select, insert, update` en `conversaciones` y `mensajes`.
- `chat_escribir` **fuerza `autor = 'cliente'`**: nadie se hace pasar por el Recepcionista desde la web.
- Hilos heredados (sin token) se adoptan al abrirlos con su `lead_id`.
- **Probado con la clave pública**: leer tablas → `401 42501`; abrir con token bueno → 200; token malo → 401; escribir+leer → OK. Base limpia de pruebas.

### Buceo — 4 bugs corregidos y probados en vivo

El CEO probó el chat y respondió mal. Se arregló **por código**, no solo por prompt:

| Bug | Arreglo |
|---|---|
| Repetía preguntas ya respondidas | `datosYaDichos(historial)` inyecta la lista de datos ya dichos en cada turno |
| Decía "Tranquilo" a cliente molesto | `REGLAS_TONO`: reconoce en una palabra y sigue |
| Insistía con el nombre tras negarlo | Si dice "no tengo/no sé", queda aceptado |
| Pasaba el enlace aunque ya llenó el formulario | Consulta `diagnosticos` antes de responder → agradece y deriva al comercial |

**Prueba real de 5 turnos (modelo real, ~$0.01):** los 4 bugs muertos. El turno 5 (formulario lleno) respondió exactamente lo esperado.
`ctw-buceo` activo desde 02:22 UTC. `buceo.cjs` con `node --check` OK.

**Pendiente menor del detector:** "entrego personalmente" no se marca como dato ya dicho → repreguntó local/domicilio. 1 patrón más en `datosYaDichos()`.

---

## 3. Lo que está BLOQUEADO · Paso 6

`diagnosticos` sigue **abierta a la clave pública** (comprobado: `200 []`).
Cualquiera con la clave anon puede **leer nombres, teléfonos y dolores de negocio** y escribir filas falsas.

### Ya escrito y compilando (NO desplegado)

- `supabase/paso6-cerrar-diagnosticos.sql` → `diag_guardar(...)` y `diag_leer(...)` con token del hilo, `drop policy if exists` ×3, `revoke select, insert, update`.
- `src/lib/diagnostico.ts` reescrito: usa `supabase.rpc('diag_guardar' / 'diag_leer')` con `tokenDe(lead)`; lanza `SinAcceso` en `42501`.
- `tsc` 0 errores · build `358 kB` · respaldo de `src/` en `/root/src.bak-paso6-20261212`.

### Por qué está parado

**El SQL debe aplicarse ANTES del deploy.** Si se despliega primero, el formulario deja de guardar (la tabla ya no acepta insert directo).

Pasos exactos, en este orden:

1. CEO pega `supabase/paso6-cerrar-diagnosticos.sql` en Supabase → SQL Editor → Run. Debe salir **`paso 6 aplicado`** y un contador.
2. Verificar desde el VPS con la clave anon: `GET /rest/v1/diagnosticos` debe dar **401**. `diag_guardar`/`diag_leer` deben existir.
3. `git add src/lib/diagnostico.ts` + commit + push → esperar build Vercel → comprobar bundle nuevo.
4. Probar el formulario en vivo: llenar uno de prueba, ver que guarda por RPC.
5. Comprobar que el buceo sigue leyendo `diagnosticos` (usa `service_role`, el revoke no le afecta).

---

## 4. Pendientes, en orden

<!-- project: path:/root/.openclaw/workspace -->

1. **Paso 6** (bloque arriba).
2. Detector: marcar entrega/local como dato ya dicho.
3. Resto de cerebros: 08 Publicista §5.1, voseo, 00/03/06/07/09/09bis. Traslado a VPS 2 **solo cuando estén TODOS**.
4. Descuadre menor: prompt dice `deepseek-flash`, código lanza `deepseek-chat`.
5. Vigilar RAM/swap del VPS (2.7G de swap en uso con 3.8G de RAM).
6. Limpieza de hilos vacíos con más de X horas (se crean al abrir `/chat` y no escribir).

---

## 5. Reglas de trabajo del CEO (no negociables)

- **Hablar siempre en español**, tono directo y cálido. No adular.
- **No dictar frases literales** al Recepcionista: dictar intención.
- **El Recepcionista no vende ni da precios.** Clasifica y entrega.
- **El formulario de 5 preguntas no se toca.**
- Usar `/usr/local/bin/node` (v22.23.2), **nunca** `/usr/bin/node` (v18).
- **No tocar** `deepseek_harness` ni `pgt4`.
- Borrar Docker solo tras respaldar.
- La v2 del Documento Maestro CRM es el documento vivo.
- Secretos: **solo por el store de OpenClaw**, nunca por el chat ni en comandos.
- **Todo gasta créditos** (chat, modelo, pruebas). No decir "no gasta nada". Saldo DeepSeek en esta tanda: **$2.64**.
- Su pedido de fondo: *"trata de que estos detalles de seguridad no pasen"* → seguridad por diseño, no parches.

---

## 6. Aviso de contexto (pedido explícito del CEO)

**Debo avisarle ANTES de que el contexto se llene**, no cuando ya falló la compactación.

Umbrales que aplicaré:

| Contexto | Qué hago |
|---|---|
| ~50% (64k) | Aviso corto: "vamos a la mitad, conviene cerrar tema" |
| ~65% (83k) | Sugiero cerrar el tema actual y abrir sesión nueva con este documento |
| ~80% (102k) | Aviso fuerte + resumen de traspaso ya escrito |

Contexto actual al escribir esto: **24k / 128k (19%)** — margen de sobra.

---

## 7. Lecciones propias (para no repetir)

- **Nunca revocar sobre objetos que no confirmé que existen.** El `revoke ... resumen_conversaciones()` que no existía hizo fallar toda la transacción del SQL Editor. Usar `drop ... if exists` o comprobar en el catálogo antes.
- **El prompt solo no obedece.** Todo comportamiento crítico del Recepcionista va por código; el prompt es refuerzo.
- **Cerrar una tabla rompe quien la use por REST directo.** Buscar todos los consumidores antes de revocar.
- El filtro del modelo matriculado a veces escribe `***` donde iba código; revisar los archivos generados antes de compilar (`tsc` lo cazó).
