#!/usr/bin/env bash
# Instala o actualiza Plexo Flow en el VPS (correr como root dentro de /opt/plexo-flow).
#   PLEXO_VERSION=<commit> bash deploy/instalar-vps.sh
# - La primera vez crea deploy/.env con llaves nuevas generadas aquí (no salen del servidor, permiso 600).
# - Construye la imagen (la app se compila dentro de Docker; el servidor no necesita Node).
# - Levanta base de datos y app en 127.0.0.1:8098. nginx publica https://plexoconsulting.com/flow/
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="${PLEXO_VERSION:-latest}"
ENV_FILE=deploy/.env

if [ ! -s "$ENV_FILE" ]; then
  umask 077
  aleatorio() { python3 -c 'import secrets;print(secrets.token_urlsafe(48))'; }
  cat > "$ENV_FILE" <<EOT
LEANFLOW_SECRET_KEY=$(aleatorio)
POSTGRES_PASSWORD=$(aleatorio)
LEANFLOW_ALLOWED_HOSTS=plexoconsulting.com,flow.plexoconsulting.com
LEANFLOW_CSRF_ORIGINS=https://plexoconsulting.com,https://flow.plexoconsulting.com
LEANFLOW_BASE_PATH=/flow
LEANFLOW_PUBLIC_URL=https://plexoconsulting.com/flow
LEANFLOW_HTTPS=1
# Sin envío real de correo todavía: las cuentas quedan activas al registrarse. Al configurar SMTP, poner 1.
LEANFLOW_VERIFICAR_CORREO=0
LEANFLOW_GUEST_MODE=0
LEANFLOW_EXTERNAL_DATASOURCES=0
GUNICORN_WORKERS=2
# Client ID público de Google (el mismo del sitio de Plexo); el ID token se valida en el servidor
LEANFLOW_GOOGLE_CLIENT_ID=942430272037-77qcg9nrlsg2pphaommr57i17kn3uglf.apps.googleusercontent.com
EOT
  echo "Creado $ENV_FILE con llaves nuevas."
fi
chmod 600 "$ENV_FILE"

echo "Construyendo imagen plexo-flow:$VERSION…"
docker build -q --build-arg PLEXO_BASE=/flow/ -t "plexo-flow:$VERSION" -t plexo-flow:latest . >/dev/null
PLEXO_VERSION="$VERSION" docker compose -f deploy/docker-compose.yml --env-file "$ENV_FILE" up -d
for i in $(seq 1 60); do
  sleep 2
  if curl -sf -o /dev/null -H "Host: plexoconsulting.com" -H "X-Forwarded-Proto: https" http://127.0.0.1:8098/api/v1/health/; then
    echo "Plexo Flow $VERSION arriba en 127.0.0.1:8098"; exit 0
  fi
done
echo "No respondió a tiempo. Revisa: docker compose -f deploy/docker-compose.yml logs web" >&2
exit 1
