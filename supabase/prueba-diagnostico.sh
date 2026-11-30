#!/usr/bin/env bash
# Prueba punta a punta del diagnostico contra Supabase real.
# Usa SOLO la llave publica (la misma que viaja en la web).
# La llave se lee de .env.example / prueba-paso3b.sh para no repetirla a mano.
set -u

# Modo solo lectura por defecto: NO escribe nada salvo que se pida con --escribir.
MODO="${1:---leer}"
ESCRIBIR=0
[ "$MODO" = "--escribir" ] && ESCRIBIR=1
LEAD="${2:-L-20261130-DIAGT}"

DIR="$(cd "$(dirname "$0")" && pwd)"
U="${VITE_SUPABASE_URL:-https://fuvjteqizzgozwogfybp.supabase.co}"
K="$(grep -ho 'sb_publishable_[A-Za-z0-9_]*' "$DIR"/paso3-cola.sh "$DIR"/prueba-paso3b.sh 2>/dev/null | head -1)"
K="${K:-sb_publishable_r80aQBdjApagoQqllNZ8ng_5lb8hSUT}"

if [ -z "$K" ]; then
  echo "No se encontro la llave publica en .env.example"; exit 1
fi

H1=(-H "apikey: $K")
H2=(-H "Authorization: Bearer $K")

echo "=== 0. tablas ==="
for t in conversaciones mensajes diagnosticos; do
  printf '%-16s ' "$t:"
  curl -s -o /dev/null -w '%{http_code}\n' "$U/rest/v1/$t?select=*&limit=1" "${H1[@]}" "${H2[@]}"
done

echo
echo "=== 1. cola ANTES ==="
curl -s "$U/rest/v1/cola_pendiente?select=mensaje_id,lead_id,tiene_diagnostico&limit=3" "${H1[@]}" "${H2[@]}"
echo

if [ "$ESCRIBIR" = "0" ]; then
  echo
  echo "=== modo LECTURA: no se escribe nada ==="
  echo "para escribir de prueba: $0 --escribir"
  exit 0
fi

echo
echo "=== 2. el formulario escribe el diagnostico (upsert por lead_id) ==="
curl -s -X POST "$U/rest/v1/diagnosticos?on_conflict=lead_id" \
  "${H1[@]}" "${H2[@]}" \
  -H "Content-Type: application/json" \
  -H "Prefer: resolution=merge-duplicates,return=representation" \
  -d "{\"lead_id\":\"$LEAD\",\"nombre\":\"Ana Perez\",\"telefono\":\"+584141234567\",\"dolor\":\"Pierdo pedidos porque el WhatsApp se me llena a las 6pm y nadie contesta\",\"intentos\":\"Pague una web pero nunca la terminaron\",\"impacto\":\"Sigo perdiendo ventas cada mes\",\"inversion\":\"Entre 100 y 300\"}"
echo

echo
echo "=== 3. cola DESPUES (debe traer tiene_diagnostico=true y el dolor) ==="
curl -s "$U/rest/v1/cola_pendiente?select=mensaje_id,lead_id,tiene_diagnostico,dolor,inversion&limit=3" "${H1[@]}" "${H2[@]}"
echo
