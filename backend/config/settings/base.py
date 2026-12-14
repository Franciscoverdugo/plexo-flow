"""
Base settings for LeanFlow.

Environment variables (see .env.example at the repository root):
  LEANFLOW_SECRET_KEY   Django secret key (required in production)
  POSTGRES_DB / POSTGRES_USER / POSTGRES_PASSWORD / POSTGRES_HOST / POSTGRES_PORT
  LEANFLOW_GUEST_MODE   "1" lets anonymous visitors read approved flows (default "0")
  LEANFLOW_EXTERNAL_DATASOURCES  "1" allows metrics from external databases (default "0")
"""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
REPO_DIR = BASE_DIR.parent
(REPO_DIR / "var").mkdir(exist_ok=True)  # SQLite, media and logs live here; not in git


def _load_dotenv():
    """Minimal .env loader (KEY=VALUE lines) so local runs need no extra package."""
    env_file = REPO_DIR / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv()

SECRET_KEY = os.environ.get("LEANFLOW_SECRET_KEY", "dev-only-insecure-key-change-me")
DEBUG = False
ALLOWED_HOSTS = [h for h in os.environ.get("LEANFLOW_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",") if h]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "django_filters",
    "corsheaders",
    "apps.core",
    "apps.orgs",
    "apps.lienzo",
    "apps.accounts",
    "apps.audit",
    "apps.processes",
    "apps.kaizen",
    "apps.metrics",
    "apps.documents",
    "apps.control",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "apps.orgs.middleware.EmpresaMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "apps.audit.middleware.RequestContextMiddleware",
]

ROOT_URLCONF = "config.urls"
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ]
        },
    }
]
WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("POSTGRES_DB", "leanflow"),
        "USER": os.environ.get("POSTGRES_USER", "leanflow"),
        "PASSWORD": os.environ.get("POSTGRES_PASSWORD", ""),
        "HOST": os.environ.get("POSTGRES_HOST", "localhost"),
        "PORT": os.environ.get("POSTGRES_PORT", "5432"),
        "CONN_MAX_AGE": 60,
    }
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# NIST SP 800-63B-4: passwords used as the only factor need >= 15 characters, are checked against a
# common-password blocklist, have no composition rules and no forced periodic change. Hashed with PBKDF2.
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 15}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "es-mx"
TIME_ZONE = os.environ.get("LEANFLOW_TIME_ZONE", "America/Mazatlan")
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = Path(os.environ.get("LEANFLOW_STATIC_ROOT", REPO_DIR / "var" / "static"))
FRONTEND_DIST = REPO_DIR / "frontend" / "dist"  # app compilada (npm run build); en producción la sirve Django
MEDIA_URL = "/media/"
MEDIA_ROOT = Path(os.environ.get("LEANFLOW_MEDIA_ROOT", REPO_DIR / "var" / "media"))
DATA_UPLOAD_MAX_MEMORY_SIZE = 15 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 15 * 1024 * 1024

SESSION_COOKIE_AGE = 60 * 60 * 10  # 10 h working session
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["apps.orgs.auth.TokenPersonalAuthentication",
        "rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["apps.accounts.permissions.RoleBasedPermission"],
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    "DEFAULT_PAGINATION_CLASS": None,
    "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.AnonRateThrottle", "rest_framework.throttling.UserRateThrottle"],
    "DEFAULT_THROTTLE_RATES": {"login": "10/min", "registro": "10/hour", "anon": "120/min", "user": "600/min"},
    # Detrás de nginx: la IP real es la última de X-Forwarded-For (la que agrega el proxy); sin esto un atacante
    # inventa X-Forwarded-For en cada petición y se salta los límites de intentos.
    "NUM_PROXIES": int(os.environ.get("LEANFLOW_NUM_PROXIES", "0")) or None,
    "EXCEPTION_HANDLER": "rest_framework.views.exception_handler",
}

# Anonymous visitors may read approved process flows ("guest mode").
# OFF by default: in the shared, multi-company service nothing is readable without signing in.
GUEST_MODE_ENABLED = os.environ.get("LEANFLOW_GUEST_MODE", "0") == "1"

# Metrics read from external databases (Postgres / SQLite / ODBC via an env var).
# OFF by default: in a shared service a customer must never make the server connect to arbitrary databases.
EXTERNAL_DATASOURCES_ENABLED = os.environ.get("LEANFLOW_EXTERNAL_DATASOURCES", "0") == "1"

# Failed logins before an account is locked for LOCKOUT_MINUTES.
LOGIN_MAX_FAILURES = 5
LOGIN_LOCKOUT_MINUTES = 15

# Metric queries against external databases.
METRIC_QUERY_TIMEOUT_SECONDS = 15
METRIC_QUERY_MAX_ROWS = 10000

# Records retention (ISO 9001 7.5.3.2; Codigo de Comercio art. 38 / NOM-151 keep commercial records >= 10 years).
RECORDS_RETENTION_YEARS = int(os.environ.get("LEANFLOW_RETENTION_YEARS", "10"))

# Privacy notice shown at sign-in (Mexico LFPDPPP 2025, art. 14-15). Edit the text in .env or the admin page.
PRIVACY_CONTROLLER = os.environ.get("LEANFLOW_PRIVACY_CONTROLLER", "the company that operates this system")
PRIVACY_CONTACT = os.environ.get("LEANFLOW_PRIVACY_CONTACT", "the quality / data protection department")

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "INFO"},
}


# Correo. Por defecto se GUARDA en var/outbox/ (simulación): nada sale hasta aprobar el envío real (Resend).
EMAIL_BACKEND = os.environ.get("LEANFLOW_EMAIL_BACKEND", "django.core.mail.backends.filebased.EmailBackend")
EMAIL_FILE_PATH = REPO_DIR / "var" / "outbox"
DEFAULT_FROM_EMAIL = os.environ.get("LEANFLOW_EMAIL_FROM", "Plexo Consulting <no-reply@plexoconsulting.com>")
# Dirección pública para los enlaces de los correos (verificar cuenta, invitaciones).
PUBLIC_URL = os.environ.get("LEANFLOW_PUBLIC_URL", "http://localhost:5175")
# Entrar con Google (Google Identity Services): el ID token se valida en el servidor contra este client ID (público).
GOOGLE_CLIENT_ID = os.environ.get("LEANFLOW_GOOGLE_CLIENT_ID", "")
# Verificar el correo al registrarse. Solo apágalo (0) mientras no haya envío real de correo: la cuenta queda activa al momento.
VERIFICAR_CORREO = os.environ.get("LEANFLOW_VERIFICAR_CORREO", "1") == "1"
# Envío real (SMTP): con LEANFLOW_EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST = os.environ.get("LEANFLOW_EMAIL_HOST", "")
EMAIL_PORT = int(os.environ.get("LEANFLOW_EMAIL_PORT", "587"))
EMAIL_HOST_USER = os.environ.get("LEANFLOW_EMAIL_USER", "")
EMAIL_HOST_PASSWORD = os.environ.get("LEANFLOW_EMAIL_PASSWORD", "")
EMAIL_USE_TLS = os.environ.get("LEANFLOW_EMAIL_TLS", "1") == "1"

# Servir bajo una ruta (p. ej. /flow en plexoconsulting.com/flow/). El proxy quita el prefijo; Django lo agrega a sus enlaces.
BASE_PATH = os.environ.get("LEANFLOW_BASE_PATH", "").rstrip("/")
if BASE_PATH:
    FORCE_SCRIPT_NAME = BASE_PATH
    STATIC_URL = BASE_PATH + "/static/"
# Cookies con nombre y ruta propios: no chocan con otras apps del mismo dominio.
SESSION_COOKIE_NAME = "plexoflow_sesion"
CSRF_COOKIE_NAME = "plexoflow_csrf"
SESSION_COOKIE_PATH = CSRF_COOKIE_PATH = BASE_PATH or "/"

# Contadores de límites de intentos compartidos entre los procesos de gunicorn (no uno por proceso)
CACHES = {"default": {"BACKEND": "django.core.cache.backends.filebased.FileBasedCache",
                      "LOCATION": os.environ.get("LEANFLOW_CACHE_DIR", "/tmp/plexo-flow-cache")}}
