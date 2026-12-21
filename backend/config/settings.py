"""RestoPulse+ Django settings. Every secret comes from backend/.env (see .env.example)."""
import sys
from datetime import timedelta
from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env(
    DEBUG=(bool, False),
    ALLOWED_HOSTS=(list, ["localhost", "127.0.0.1"]),
    CORS_ALLOWED_ORIGINS=(list, ["http://localhost:3000", "http://127.0.0.1:3000"]),
    DB_HOST=(str, "localhost"),
    DB_PORT=(int, 5432),
    REDIS_URL=(str, ""),
    ANTHROPIC_API_KEY=(str, ""),
    ANTHROPIC_AUTH_TOKEN=(str, ""),
    ANTHROPIC_BASE_URL=(str, ""),
    AI_MODEL=(str, "claude-sonnet-5-5"),
    AI_MAX_TOKENS=(int, 4096),
    AI_EFFORT=(str, "low"),
    JWT_ACCESS_MINUTES=(int, 60),
    JWT_REFRESH_DAYS=(int, 7),
    COOKIE_SECURE=(bool, False),
    REVIEW_TOKEN_DAYS=(int, 7),
)
environ.Env.read_env(BASE_DIR / ".env")

SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env("DEBUG")
ALLOWED_HOSTS = env("ALLOWED_HOSTS")

if not DEBUG and (len(SECRET_KEY) < 40 or SECRET_KEY.startswith(("change-me", "dev-", "django-insecure"))):
    from django.core.exceptions import ImproperlyConfigured

    raise ImproperlyConfigured(
        "DJANGO_SECRET_KEY is too weak for DEBUG=False. Generate one with: "
        "python -c \"import secrets; print(secrets.token_urlsafe(50))\""
    )

INSTALLED_APPS = [
    "daphne",
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "django.contrib.staticfiles",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "drf_spectacular",
    "corsheaders",
    "channels",
    "apps.core",
    "apps.tenants",
    "apps.accounts",
    "apps.dining",
    "apps.menu",
    "apps.inventory",
    "apps.orders",
    "apps.expenses",
    "apps.reviews",
    "apps.audit",
    "apps.analytics",
    "apps.assistant",
    "apps.realtime",
    "apps.dbsecurity",
]

MIDDLEWARE = [
    "apps.core.logging.RequestLogMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "apps.core.middleware.TenantContextResetMiddleware",
]

# Security headers on every response. HTTPS-only settings switch on with COOKIE_SECURE=True.
X_FRAME_OPTIONS = "DENY"
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
if env("COOKIE_SECURE"):
    SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=31_536_000)
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=True)
    SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True
    if env.bool("BEHIND_HTTPS_PROXY", default=False):
        SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {"context_processors": ["django.template.context_processors.request"]},
    }
]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": env("DB_NAME"),
        "USER": env("DB_USER"),
        "PASSWORD": env("DB_PASSWORD"),
        "HOST": env("DB_HOST"),
        "PORT": env("DB_PORT"),
        # Fresh connection per request so a tenant setting can never leak between requests.
        "CONN_MAX_AGE": 0,
    }
}

AUTH_USER_MODEL = "accounts.User"
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "Asia/Karachi"
USE_I18N = False
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

CORS_ALLOWED_ORIGINS = env("CORS_ALLOWED_ORIGINS")
# Extra origins allowed to send cookie-authenticated writes (see apps/core/csrf.py).
CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS", default=[])
CORS_ALLOW_CREDENTIALS = True
from corsheaders.defaults import default_headers

CORS_ALLOW_HEADERS = (*default_headers, "idempotency-key")

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["apps.core.authentication.TenantJWTAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["apps.core.renderers.ApiJSONRenderer"],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "apps.core.exception_handler.api_exception_handler",
    "DEFAULT_PAGINATION_CLASS": "apps.core.pagination.StandardPagination",
    "PAGE_SIZE": 50,
    "DEFAULT_THROTTLE_CLASSES": [],
    "DEFAULT_THROTTLE_RATES": {"login": "20/min", "refresh": "60/min", "public_review": "30/min", "assistant": "30/min", "qr_start": "120/min"},
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=env("JWT_ACCESS_MINUTES")),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=env("JWT_REFRESH_DAYS")),
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
    "SIGNING_KEY": env("JWT_SIGNING_KEY", default=SECRET_KEY),
}
# A guest's phone session after scanning a table's QR code (no refresh token: they scan again).
QR_SESSION_HOURS = env.int("QR_SESSION_HOURS", default=3)
AUTH_COOKIE_ACCESS = "rp_access"
AUTH_COOKIE_REFRESH = "rp_refresh"
# A guest phone's QR session lives in its own cookie, so scanning a table's QR on a staff computer
# never replaces the staff login in that browser (and the other way round).
AUTH_COOKIE_GUEST = "rp_guest"
AUTH_COOKIE_SECURE = env("COOKIE_SECURE")

SPECTACULAR_SETTINGS = {
    "TITLE": "RestoPulse+ API",
    "DESCRIPTION": "Multi-tenant restaurant POS backend (Django 5 + DRF + Channels + PostgreSQL 16 RLS).",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}

# Websockets re-check the login this often and close when it ended.
WS_REVALIDATE_SECONDS = env.float("WS_REVALIDATE_SECONDS", default=60)

REDIS_URL = env("REDIS_URL")
if REDIS_URL:
    CHANNEL_LAYERS = {
        "default": {"BACKEND": "channels_redis.core.RedisChannelLayer", "CONFIG": {"hosts": [REDIS_URL]}}
    }
else:
    # Fine for one local `daphne`/`runserver` process. Use Redis when you run more than one.
    CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

ANTHROPIC_API_KEY = env("ANTHROPIC_API_KEY")
ANTHROPIC_AUTH_TOKEN = env("ANTHROPIC_AUTH_TOKEN")
ANTHROPIC_BASE_URL = env("ANTHROPIC_BASE_URL")
AI_MODEL = env("AI_MODEL")
AI_MAX_TOKENS = env("AI_MAX_TOKENS")
# low = quick, cheap answers (good for chat and voice). Set empty to let the model pick (slower).
AI_EFFORT = env("AI_EFFORT")
REVIEW_TOKEN_DAYS = env("REVIEW_TOKEN_DAYS")
LIVEKIT_URL = env("LIVEKIT_URL", default="")
LIVEKIT_API_KEY = env("LIVEKIT_API_KEY", default="")
LIVEKIT_API_SECRET = env("LIVEKIT_API_SECRET", default="")

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "INFO"},
    "loggers": {
        # Our own JSON request line replaces Django's plain "Bad Request: ..." lines.
        "django.request": {"level": "ERROR"},
        "restopulse.requests": {
            "level": "WARNING" if "test" in sys.argv else env("REQUEST_LOG_LEVEL", default="INFO"),
            "propagate": True,
        },
    },
}
