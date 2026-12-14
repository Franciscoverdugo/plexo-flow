#!/usr/bin/env bash
# Plexo Flow en modo producción en esta Mac, visible en la red de la casa/oficina.
#   ./servir.sh        → compila la app y la sirve en http://<esta-mac>.local:8097 (y por IP)
#   ./servir.sh stop   → la detiene
# Igual que en el VPS: DEBUG apagado, una sola dirección para app y API, gunicorn.
# Diferencias con el VPS: aquí es http (sin TLS), SQLite en var/ y el correo se simula en var/outbox.
set -euo pipefail
cd "$(dirname "$0")"
PUERTO="${PLEXO_PUERTO:-8097}"
# Solo detiene el gunicorn de Plexo Flow (por su archivo de pid), nunca otro programa que use el puerto.
detener() { [ -s var/servir.pid ] && kill "$(cat var/servir.pid)" 2>/dev/null && echo "Detenido :$PUERTO"; rm -f var/servir.pid; return 0; }
if [ "${1:-}" = "stop" ]; then detener; exit 0; fi
mkdir -p var
detener >/dev/null; sleep 1
if lsof -iTCP:$PUERTO -sTCP:LISTEN >/dev/null; then echo "El puerto $PUERTO lo usa otro programa. Usa: PLEXO_PUERTO=8099 ./servir.sh"; exit 1; fi

# Llave secreta propia de esta Mac: se crea una vez en var/ (fuera de git) y nunca se imprime.
[ -s var/secret-key ] || { .venv/bin/python -c 'import secrets;print(secrets.token_urlsafe(50))' > var/secret-key; chmod 600 var/secret-key; }

NOMBRE="$(scutil --get LocalHostName 2>/dev/null || hostname -s).local"
IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
HOSTS="localhost,127.0.0.1,$NOMBRE${IP:+,$IP}"
ORIGENES=""; for h in ${HOSTS//,/ }; do ORIGENES="$ORIGENES${ORIGENES:+,}http://$h:$PUERTO"; done

export DJANGO_SETTINGS_MODULE=config.settings.production LEANFLOW_DB="${LEANFLOW_DB:-sqlite}"
export LEANFLOW_SECRET_KEY="$(cat var/secret-key)" LEANFLOW_ALLOWED_HOSTS="$HOSTS" LEANFLOW_CSRF_ORIGINS="$ORIGENES"
export LEANFLOW_HTTPS=0 LEANFLOW_PUBLIC_URL="http://$NOMBRE:$PUERTO"

echo "Compilando la app…"; (cd frontend && npm run build --silent >/dev/null)
(cd backend && ../.venv/bin/python manage.py migrate -v0 && ../.venv/bin/python manage.py collectstatic --noinput -v0)
# Revisión de seguridad de Django: los avisos de HTTPS son normales en la red local (en el VPS van activos).
(cd backend && ../.venv/bin/python manage.py check --deploy --fail-level ERROR 2>&1 | grep -v "W004\|W008\|W012\|W016\|^$\|WARNINGS\|identified" || true)
nohup .venv/bin/gunicorn config.wsgi --chdir "$PWD/backend" --bind "0.0.0.0:$PUERTO" --bind "[::]:$PUERTO" --workers 3 --timeout 60 --daemon --pid "$PWD/var/servir.pid" \
  --access-logfile "$PWD/var/servir-accesos.log" --error-logfile "$PWD/var/servir.log" < /dev/null > /dev/null 2>&1
for i in $(seq 1 40); do sleep 0.5; curl -sf -o /dev/null "http://127.0.0.1:$PUERTO/api/v1/health/" && break; done
echo "Plexo Flow listo:"
echo "  En esta Mac:   http://localhost:$PUERTO"
echo "  En la red:     http://$NOMBRE:$PUERTO${IP:+   ·   http://$IP:$PUERTO}"
echo "  Registros:     var/servir.log"
