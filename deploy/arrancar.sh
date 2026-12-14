#!/bin/sh
# Al arrancar el contenedor: aplica migraciones y levanta gunicorn.
set -e
python manage.py migrate --noinput
exec gunicorn config.wsgi --bind 0.0.0.0:8000 --workers "${GUNICORN_WORKERS:-2}" --timeout 60 \
  --access-logfile - --error-logfile - --forwarded-allow-ips="*"
