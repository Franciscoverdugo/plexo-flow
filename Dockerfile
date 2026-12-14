# Plexo Flow: imagen de producción (app compilada + Django con gunicorn). Construye en el servidor sin instalar Node.
# docker build --build-arg PLEXO_BASE=/flow/ -t plexo-flow .

# 1) Compilar la app (React)
FROM node:20-alpine AS app
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
ARG PLEXO_BASE=/
ENV PLEXO_BASE=$PLEXO_BASE
RUN npm run build

# 2) Servidor (Django + gunicorn); WhiteNoise sirve la app compilada
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DJANGO_SETTINGS_MODULE=config.settings.production LEANFLOW_STATIC_ROOT=/app/static
WORKDIR /app
COPY backend/requirements/base.txt /tmp/req.txt
RUN pip install --no-cache-dir -r /tmp/req.txt
COPY backend/ /app/backend/
COPY mcp/ /app/mcp/
COPY --from=app /src/frontend/dist /app/frontend/dist
RUN useradd --uid 10001 --create-home plexo && mkdir -p /app/var && chown -R plexo /app/var
# archivos estáticos del admin de Django (la llave aquí es solo para este paso, no se usa al correr)
RUN cd backend && LEANFLOW_SECRET_KEY=solo-para-construir LEANFLOW_DB=sqlite python manage.py collectstatic --noinput -v0
COPY deploy/arrancar.sh /app/arrancar.sh
USER plexo
WORKDIR /app/backend
EXPOSE 8000
CMD ["sh", "/app/arrancar.sh"]
