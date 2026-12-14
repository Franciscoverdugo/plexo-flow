"""Development settings: local PostgreSQL on the laptop, Vite dev server on :5175."""
import os

from .base import *  # noqa: F401,F403

DEBUG = True
ALLOWED_HOSTS = ["*"]

if os.environ.get("LEANFLOW_DB", "postgres") == "sqlite":
    DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": REPO_DIR / "var" / "leanflow.sqlite3"}}  # noqa: F405

CORS_ALLOWED_ORIGINS = ["http://localhost:5175", "http://127.0.0.1:5175"]
CORS_ALLOW_CREDENTIALS = True
CSRF_TRUSTED_ORIGINS = ["http://localhost:5175", "http://127.0.0.1:5175"]
