#!/usr/bin/env bash
# Prueba real del paso 3 (B) contra Supabase, pasando por la API publica
# con la misma llave del navegador. NO necesita ninguna llave privada:
# la publishable es publica y esta escrita en ESTADO.md.
#
# Que demuestra:
#   1. el cliente escribe -> el mensaje queda 'pendiente' en filas
#   2. aparece una respuesta con autor='cerebro' escrita desde FUERA del navegador
#   3. el chat puede verla: leer el hilo devuelve las dos burbujas en orden
#
# Uso:  bash supabase/prueba-paso3b.sh
set -euo pipefail

URL="https://fuvjteqizzgozwogfybp.supabase.co"
LLAVE="sb_publishable_r80aQBdjApagoQqllNZ8ng_5lb8hSUT"
LEAD="L-$(date -u +%Y%m%d-%H%M)-T3B1"

cab() { printf -- '-H "apikey: %s" -H "Authorization: Bearer %s" -H "Content-Type: application/json"' "$LLAVE" "$LLAVE"; }

echo "lead de prueba: $LEAD"

echo "-- 1. crear conversacion"
curl -sS -X POST "$URL/rest/v1/conversaciones" \
  -H "apikey: $LLAVE" -H "Authorization: Bearer $LLAVE" \
  -H "Content-Type: application/json" -H "Prefer: return=minimal" \
  -d "{\"lead_id\":\"$LEAD\",\"titulo\":\"Visitante\",\"origen\":\"chat\"}" -w "HTTP %{http_code}\n"

echo "-- 2. el cliente escribe"
curl -sS -X POST "$URL/rest/v1/mensajes" \
  -H "apikey: $LLAVE" -H "Authorization: Bearer $LLAVE" \
  -H "Content-Type: application/json" -H "Prefer: return=representation" \
  -d "{\"lead_id\":\"$LEAD\",\"autor\":\"cliente\",\"texto\":\"Hola, necesito una pagina para mi negocio de reposteria\"}"

echo "-- 3. cola del cerebro (lo que vera el buceo del VPS 2)"
curl -sS "$URL/rest/v1/cola_pendiente?lead_id=eq.$LEAD" \
  -H "apikey: $LLAVE" -H "Authorization: Bearer $LLAVE"

echo "-- 4. el cerebro contesta (simulado desde aqui, fuera del navegador)"
RESPUESTA='Gracias por escribir, con gusto. ¿La reposteria ya tiene nombre y logo, o empezamos desde cero?'
curl -sS -X POST "$URL/rest/v1/mensajes" \
  -H "apikey: $LLAVE" -H "Authorization: Bearer $LLAVE" \
  -H "Content-Type: application/json" -H "Prefer: return=representation" \
  -d "{\"lead_id\":\"$LEAD\",\"autor\":\"cerebro\",\"texto\":\"$RESPUESTA\",\"estado\":\"listo\"}"

echo "-- 5. el buceo marca el mensaje del cliente como atendido"
ID=$(curl -sS "$URL/rest/v1/mensajes?lead_id=eq.$LEAD&autor=eq.cliente&select=id" \
  -H "apikey: $LLAVE" -H "Authorization: Bearer $LLAVE" | grep -o '[0-9]\+' | head -1)
curl -sS -X PATCH "$URL/rest/v1/mensajes?id=eq.$ID" \
  -H "apikey: $LLAVE" -H "Authorization: Bearer $LLAVE" \
  -H "Content-Type: application/json" -H "Prefer: return=minimal" \
  -d '{"estado":"listo"}' -w "HTTP %{http_code}\n"

echo "-- 6. lo que ve el chat al leer el hilo"
curl -sS "$URL/rest/v1/mensajes?lead_id=eq.$LEAD&select=id,autor,texto,estado&order=creada.asc" \
  -H "apikey: $LLAVE" -H "Authorization: Bearer $LLAVE"

echo
echo "NO se prueba el borrado desde aqui: el chat NUNCA intenta borrar."
echo "Para comprobar que la llave publica no borra, hacerlo a mano y mirar"
echo "que las filas siguen existiendo (PostgREST responde 204 aunque RLS filtre)."
echo
echo "LIMPIEZA: borrar en el panel de Supabase la conversacion $LEAD"
echo "  delete from mensajes where lead_id = '$LEAD';"
echo "  delete from conversaciones where lead_id = '$LEAD';"
