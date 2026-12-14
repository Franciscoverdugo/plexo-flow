"""Production settings: secret key and hosts must come from the environment.

Sirve la API y la app ya compilada (frontend/dist) desde el mismo puerto con WhiteNoise.
LEANFLOW_HTTPS=1 activa cookies seguras y HSTS (en el VPS detrás de TLS). En la red local va en 0.
"""
import os

from .base import *  # noqa: F401,F403
from .base import FRONTEND_DIST, MIDDLEWARE, REPO_DIR

# En el VPS: PostgreSQL (base.py). Solo para la prueba en la Mac: LEANFLOW_DB=sqlite usa la misma base de var/.
if os.environ.get("LEANFLOW_DB", "postgres") == "sqlite":
    DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": REPO_DIR / "var" / "leanflow.sqlite3"}}

DEBUG = False
SECRET_KEY = os.environ["LEANFLOW_SECRET_KEY"]
CSRF_TRUSTED_ORIGINS = [o for o in os.environ.get("LEANFLOW_CSRF_ORIGINS", "").split(",") if o]
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

MIDDLEWARE = [MIDDLEWARE[0], "whitenoise.middleware.WhiteNoiseMiddleware", *MIDDLEWARE[1:]]
WHITENOISE_ROOT = FRONTEND_DIST if FRONTEND_DIST.exists() else None
WHITENOISE_INDEX_FILE = True
WHITENOISE_MAX_AGE = 3600

if os.environ.get("LEANFLOW_HTTPS", "1") != "1":
    SECURE_CROSS_ORIGIN_OPENER_POLICY = None  # el navegador lo ignora en http y solo ensucia la consola
else:
    # «same-origin-allow-popups»: la ventana de Google para elegir cuenta puede responder a la página
    SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin-allow-popups"
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_HSTS_SECONDS = 60 * 60 * 24 * 30
    SECURE_SSL_REDIRECT = os.environ.get("LEANFLOW_SSL_REDIRECT", "0") == "1"
