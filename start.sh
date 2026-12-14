#!/usr/bin/env bash
# Arranque local en Mac/Linux.  ./start.sh  → http://localhost:5175     ./start.sh stop → detiene solo estos servidores
# Base de datos: SQLite en var/ (LEANFLOW_DB=sqlite). Para PostgreSQL local: LEANFLOW_DB=postgres ./start.sh
set -euo pipefail
cd "$(dirname "$0")"
BACK=8095; FRONT=5175
detener() { for p in $BACK $FRONT; do pids=$(lsof -ti tcp:$p -sTCP:LISTEN || true); [ -n "$pids" ] && kill $pids && echo "Detenido :$p"; done; return 0; }
if [ "${1:-}" = "stop" ]; then detener; exit 0; fi
detener >/dev/null
mkdir -p var
export DJANGO_SETTINGS_MODULE=config.settings.development LEANFLOW_DB="${LEANFLOW_DB:-sqlite}"
(cd backend && ../.venv/bin/python manage.py migrate -v0)
(cd backend && nohup ../.venv/bin/python manage.py runserver "127.0.0.1:$BACK" > ../var/backend.log 2>&1 &)
(cd frontend && nohup npx vite --port $FRONT --strictPort > ../var/frontend.log 2>&1 &)
for i in $(seq 1 40); do sleep 0.5; curl -s -o /dev/null "http://localhost:$FRONT" && break; done
echo "Plexo Consulting: http://localhost:$FRONT   (API :$BACK · registros en var/)"
