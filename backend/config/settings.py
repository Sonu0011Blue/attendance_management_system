import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

# Load local environment configuration (.env) from backend or repository root
load_dotenv(BASE_DIR / '.env')
load_dotenv(BASE_DIR.parent / '.env')

import sys

# Security Settings
SECRET_KEY = os.getenv('SECRET_KEY', 'django-insecure-ams-college-2026-production-ready-dev-key')
DEBUG = os.getenv('DEBUG', 'False').lower() in ('true', '1', 'yes')
ALLOWED_HOSTS = [h.strip() for h in os.getenv('ALLOWED_HOSTS', '127.0.0.1,localhost,testserver').split(',') if h.strip()]

# PROD-ENV-01: Comprehensive Production Environment & Security Validation
_RUNNING_PYTEST = 'pytest' in sys.modules or bool(os.getenv('PYTEST_CURRENT_TEST'))
if not DEBUG and not _RUNNING_PYTEST:
    INSECURE_KEY_PREFIXES = ('django-insecure-', 'change_me', 'your-secret-key')
    if any(SECRET_KEY.startswith(prefix) for prefix in INSECURE_KEY_PREFIXES) or len(SECRET_KEY) < 50:
        raise ValueError(
            "Production Security Violation (PROD-ENV-01): A cryptographically strong, unique SECRET_KEY "
            "with minimum length 50 must be configured via environment variable when DEBUG=False."
        )

    if not ALLOWED_HOSTS or '*' in ALLOWED_HOSTS:
        raise ValueError(
            "Production Security Violation (PROD-ENV-01): ALLOWED_HOSTS cannot be empty or contain wildcard '*' "
            "in production mode. Specify explicit institutional domain names."
        )

    cors_origins = [o.strip() for o in os.getenv('CORS_ALLOWED_ORIGINS', '').split(',') if o.strip()]
    if '*' in cors_origins:
        raise ValueError(
            "Production Security Violation (PROD-ENV-01): CORS_ALLOWED_ORIGINS cannot contain wildcard '*' when DEBUG=False."
        )

    csrf_origins = [o.strip() for o in os.getenv('CSRF_TRUSTED_ORIGINS', '').split(',') if o.strip()]
    if '*' in csrf_origins:
        raise ValueError(
            "Production Security Violation (PROD-ENV-01): CSRF_TRUSTED_ORIGINS cannot contain wildcard '*' when DEBUG=False."
        )

    if os.getenv('DEV_STATIC_OTP'):
        raise ValueError(
            "Production Security Violation (PROD-ENV-01): DEV_STATIC_OTP cannot be configured when DEBUG=False."
        )

    if str(os.getenv('DEV_MFA_TESTING', '')).lower() in ('true', '1', 'yes'):
        raise ValueError(
            "Production Security Violation (PROD-ENV-01): DEV_MFA_TESTING cannot be enabled when DEBUG=False."
        )

# Authenticator MFA & Cryptographic Key Settings
MFA_ENCRYPTION_KEY = os.getenv('MFA_ENCRYPTION_KEY')
DEV_MFA_TESTING = (str(os.getenv('DEV_MFA_TESTING', '')).lower() in ('true', '1', 'yes')) and DEBUG


# Custom User Model
AUTH_USER_MODEL = 'accounts.User'

# Application Definition
INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',

    # Third-Party Libraries
    'corsheaders',
    'rest_framework',
    'drf_spectacular',

    # AMS Domain Modules
    'apps.common.apps.CommonConfig',
    'apps.institutions.apps.InstitutionsConfig',
    'apps.accounts.apps.AccountsConfig',
    'apps.academics.apps.AcademicsConfig',
    'apps.students.apps.StudentsConfig',
    'apps.faculty.apps.FacultyConfig',
    'apps.rooms.apps.RoomsConfig',
    'apps.timetable.apps.TimetableConfig',
    'apps.attendance.apps.AttendanceConfig',
    'apps.corrections.apps.CorrectionsConfig',
    'apps.notifications.apps.NotificationsConfig',
    'apps.reports.apps.ReportsConfig',
    'apps.synchronization.apps.SynchronizationConfig',
    'apps.audit.apps.AuditConfig',
    'apps.operations.apps.OperationsConfig',
    'apps.escalations.apps.EscalationsConfig',
]

MIDDLEWARE = [
    'apps.common.logging_middleware.RequestCorrelationLoggingMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'apps.institutions.middleware.TenantContextMiddleware',
    'apps.common.csp_middleware.ContentSecurityPolicyMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [BASE_DIR / 'templates'],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'

# Database Configuration
# Default to SQLite for local development & pytest tests; PostgreSQL in production via DATABASE_URL
DATABASE_URL = os.getenv('DATABASE_URL', '')
DB_CONN_MAX_AGE = int(os.getenv('DB_CONN_MAX_AGE', '60'))

if DATABASE_URL.startswith('postgres://') or DATABASE_URL.startswith('postgresql://'):
    import urllib.parse
    url = urllib.parse.urlparse(DATABASE_URL)
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.postgresql',
            'NAME': url.path[1:],
            'USER': url.username,
            'PASSWORD': url.password,
            'HOST': url.hostname,
            'PORT': url.port or 5432,
            'CONN_MAX_AGE': DB_CONN_MAX_AGE,
        }
    }
else:
    sqlite_name = os.getenv('SQLITE_DB_NAME', 'db.sqlite3')
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / sqlite_name,
            'OPTIONS': {
                'timeout': 30,
            },
        }
    }

DEV_STATIC_OTP = os.getenv('DEV_STATIC_OTP') if DEBUG else None

# Cache Configuration (PERF-01-PROD)
# In production/staging with PostgreSQL, DatabaseCache provides a shared cache backend across multi-worker Gunicorn processes.
# In local development and unit tests without PostgreSQL, LocMemCache is preserved to keep in-memory SQLite isolation.
CACHE_BACKEND = os.getenv('CACHE_BACKEND')
CACHE_REDIS_URL = os.getenv('CACHE_REDIS_URL')
if CACHE_REDIS_URL:
    CACHES = {
        'default': {
            'BACKEND': 'django.core.cache.backends.redis.RedisCache',
            'LOCATION': CACHE_REDIS_URL,
            'TIMEOUT': 300,
        }
    }
elif CACHE_BACKEND == 'db' or (DATABASE_URL and CACHE_BACKEND != 'locmem'):
    CACHES = {
        'default': {
            'BACKEND': 'django.core.cache.backends.db.DatabaseCache',
            'LOCATION': 'ams_cache_table',
            'TIMEOUT': 300,
            'OPTIONS': {
                # Holds a version number per student: evicting one could bring back an outdated percentage.
                'MAX_ENTRIES': 100000,
                'CULL_FREQUENCY': 4,
            }
        }
    }
else:
    CACHES = {
        'default': {
            'BACKEND': 'django.core.cache.backends.locmem.LocMemCache',
            'LOCATION': 'ams-default-locmem',
        }
    }

# Password validation (used if administrative superuser uses password)
AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

# Internationalization
LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'Asia/Kolkata'
USE_I18N = True
USE_TZ = True

# Static files
STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# Django REST Framework Configuration
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'apps.accounts.authentication.TokenAuthentication',
        'rest_framework.authentication.SessionAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
    'DEFAULT_THROTTLE_CLASSES': [
        'apps.common.throttling.ClientAnonRateThrottle',
        'rest_framework.throttling.UserRateThrottle',
    ],
    'DEFAULT_THROTTLE_RATES': {
        'anon': os.getenv('DRF_THROTTLE_RATE_ANON', '120/minute'),
        'user': os.getenv('DRF_THROTTLE_RATE_USER', '1200/minute'),
        'heavy_aggregation': os.getenv('DRF_THROTTLE_RATE_AGGREGATION', '60/minute'),
    },
    'DEFAULT_PAGINATION_CLASS': 'apps.common.pagination.StandardResultsSetPagination',
    'PAGE_SIZE': 50,
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
    'EXCEPTION_HANDLER': 'apps.common.exceptions.custom_exception_handler',
}

# OpenAPI Specification (drf-spectacular)
SPECTACULAR_SETTINGS = {
    'TITLE': 'College Attendance Management System API',
    'DESCRIPTION': 'Authoritative Institutional REST API for Attendance, Timetable, Topics, and Reports.',
    'VERSION': '1.0.0',
    'SERVE_INCLUDE_SCHEMA': False,
    'COMPONENT_SPLIT_REQUEST': True,
    'ENUM_NAME_OVERRIDES': {
        'AttendanceRecordStatusEnum': 'apps.attendance.models.AttendanceRecord.STATUS_CHOICES',
        'CorrectionRequestStatusEnum': 'apps.corrections.models.CorrectionRequest.STATUS_CHOICES',
        'NotificationOutboxStatusEnum': 'apps.notifications.models.NotificationOutbox.STATUS_CHOICES',
        'StudentStatusEnum': 'apps.students.models.Student.STATUS_CHOICES',
        'LectureSessionStatusEnum': 'apps.timetable.models.LectureSession.STATUS_CHOICES',
    },
}

# CORS & CSRF Configuration (SEC-CORS-01, SEC-CSRF-01)
CORS_ALLOW_ALL_ORIGINS = DEBUG
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOWED_ORIGINS = [
    origin.strip() for origin in os.getenv(
        'CORS_ALLOWED_ORIGINS',
        'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:3000,http://localhost:3000'
    ).split(',') if origin.strip()
]
CSRF_TRUSTED_ORIGINS = [
    origin.strip() for origin in os.getenv(
        'CSRF_TRUSTED_ORIGINS',
        'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:3000,http://localhost:3000'
    ).split(',') if origin.strip()
]

# Institutional Business Logic & Policy Defaults
STATUTORY_ATTENDANCE_THRESHOLD = float(os.getenv('STATUTORY_ATTENDANCE_THRESHOLD', '75.00'))
NOTIFICATION_COOLDOWN_DAYS = int(os.getenv('NOTIFICATION_COOLDOWN_DAYS', '7'))
FACULTY_CORRECTION_WINDOW_HOURS = int(os.getenv('FACULTY_CORRECTION_WINDOW_HOURS', '24'))
TIMETABLE_GRACE_PERIOD_MINUTES = int(os.getenv('TIMETABLE_GRACE_PERIOD_MINUTES', '120'))

# Email Provider Configuration (Resend SMTP or Institutional SMTP)
EMAIL_PROVIDER = os.getenv('EMAIL_PROVIDER', 'console').lower()
EMAIL_BACKEND = os.getenv(
    'EMAIL_BACKEND',
    'django.core.mail.backends.smtp.EmailBackend' if EMAIL_PROVIDER == 'smtp' else 'django.core.mail.backends.console.EmailBackend'
)
EMAIL_HOST = os.getenv('EMAIL_HOST', 'smtp.resend.com' if EMAIL_PROVIDER == 'smtp' else 'smtp.college.edu')
EMAIL_PORT = int(os.getenv('EMAIL_PORT', '587'))
EMAIL_USE_TLS = os.getenv('EMAIL_USE_TLS', 'True').lower() in ('true', '1', 'yes')
EMAIL_USE_SSL = os.getenv('EMAIL_USE_SSL', 'False').lower() in ('true', '1', 'yes')
EMAIL_HOST_USER = os.getenv('EMAIL_HOST_USER', 'resend' if EMAIL_PROVIDER == 'smtp' else 'ams-alerts@college.edu')
EMAIL_HOST_PASSWORD = os.getenv('EMAIL_HOST_PASSWORD', '')
DEFAULT_FROM_EMAIL = os.getenv('DEFAULT_FROM_EMAIL', 'College Attendance Cell <ams-alerts@college.edu>')
STAGING_EMAIL_OVERRIDE = os.getenv('STAGING_EMAIL_OVERRIDE')

# Production email validation: if smtp is active, verify that credentials are configured
if EMAIL_PROVIDER == 'smtp' and not EMAIL_HOST_PASSWORD and not DEBUG:
    raise ValueError("Production Configuration Error: EMAIL_HOST_PASSWORD must be configured when EMAIL_PROVIDER=smtp.")

# ==============================================================================
# Celery & Asynchronous Notification Worker Configuration (PROD-NOTIFY-01)
# ==============================================================================
#
# Operating Modes:
#   Development (DEBUG=True):
#     - CELERY_TASK_ALWAYS_EAGER=True by default: tasks run synchronously in-process.
#     - Redis NOT required to start the application.
#     - Set CELERY_TASK_ALWAYS_EAGER=False and start Redis to test real async locally.
#
#   Production (DEBUG=False):
#     - CELERY_BROKER_URL must be explicitly configured (e.g., redis://redis:6379/0).
#     - Application startup raises immediately if CELERY_BROKER_URL is absent in production.
#     - Workers process outbox items asynchronously after transaction.on_commit fires.
#     - Polling worker daemon (run_notification_worker) provides a fallback recovery path
#       for missed or unprocessed tasks, but is NOT the primary dispatch path in production.
#
NOTIFICATION_DISPATCH_MODE = os.getenv('NOTIFICATION_DISPATCH_MODE', 'celery').strip().lower()
if NOTIFICATION_DISPATCH_MODE not in ('celery', 'polling'):
    raise ValueError(
        f"Invalid NOTIFICATION_DISPATCH_MODE={NOTIFICATION_DISPATCH_MODE!r}. Must be 'celery' or 'polling'."
    )

_CELERY_BROKER_URL = os.getenv('CELERY_BROKER_URL', '')
_CELERY_RESULT_BACKEND = os.getenv('CELERY_RESULT_BACKEND', '')

# In production, broker URL is mandatory when using celery dispatch mode
if not DEBUG and not _RUNNING_PYTEST and NOTIFICATION_DISPATCH_MODE == 'celery' and not _CELERY_BROKER_URL:
    raise ValueError(
        "Production Configuration Error (PROD-NOTIFY-01): CELERY_BROKER_URL must be configured "
        "when DEBUG=False and NOTIFICATION_DISPATCH_MODE='celery'. Example: CELERY_BROKER_URL=redis://redis:6379/0\n"
        "Set NOTIFICATION_DISPATCH_MODE=polling if using the polling notification worker without Redis."
    )

# Celery broker — fall back to in-memory stub in development
CELERY_BROKER_URL = _CELERY_BROKER_URL or 'memory://'
CELERY_RESULT_BACKEND = _CELERY_RESULT_BACKEND or 'cache+memory://'

# In development: run tasks synchronously in-process (no Redis required)
# Override with CELERY_TASK_ALWAYS_EAGER=False to test real async locally
_always_eager_env = os.getenv('CELERY_TASK_ALWAYS_EAGER', '')
if _always_eager_env.lower() in ('false', '0', 'no'):
    CELERY_TASK_ALWAYS_EAGER = False
elif _always_eager_env.lower() in ('true', '1', 'yes'):
    CELERY_TASK_ALWAYS_EAGER = True
else:
    # Default: eager in development, deferred in production
    CELERY_TASK_ALWAYS_EAGER = DEBUG

if CELERY_TASK_ALWAYS_EAGER and not DEBUG and not _RUNNING_PYTEST and NOTIFICATION_DISPATCH_MODE == 'celery':
    # Eager tasks run inside whichever process queued them (often the scheduler, which has no mail settings),
    # so notices are marked as sent without reaching the worker.
    raise ValueError(
        "Production Configuration Error (PROD-NOTIFY-02): CELERY_TASK_ALWAYS_EAGER must not be enabled when DEBUG=False."
    )

CELERY_TASK_EAGER_PROPAGATES = True  # Propagate exceptions in eager mode for correct test semantics

# Serialization
CELERY_TASK_SERIALIZER = 'json'
CELERY_RESULT_SERIALIZER = 'json'
CELERY_ACCEPT_CONTENT = ['json']
CELERY_TIMEZONE = TIME_ZONE
CELERY_ENABLE_UTC = True

# Task reliability: retries, acknowledgement, and idempotency
CELERY_TASK_ACKS_LATE = True              # Worker acknowledges AFTER task completes (not before)
CELERY_TASK_REJECT_ON_WORKER_LOST = True  # Re-queue tasks if a worker process crashes
CELERY_TASK_MAX_RETRIES = 5              # Maximum per-task retry attempts before giving up
CELERY_WORKER_PREFETCH_MULTIPLIER = 1    # Prevent starvation: fetch one task at a time

# Outbox-specific task settings
CELERY_NOTIFICATION_BATCH_SIZE = int(os.getenv('CELERY_NOTIFICATION_BATCH_SIZE', '10'))
CELERY_NOTIFICATION_MAX_RETRIES = int(os.getenv('CELERY_NOTIFICATION_MAX_RETRIES', '3'))

# Celery Beat periodic schedules — used for the recovery sweep
# (recovers notifications that were never triggered via on_commit e.g. after crash)
CELERY_BEAT_SCHEDULE = {
    'notification-outbox-recovery-sweep': {
        'task': 'apps.notifications.tasks.sweep_pending_notifications',
        'schedule': float(os.getenv('CELERY_NOTIFICATION_RECOVERY_INTERVAL_SECONDS', '120')),
        'options': {'expires': 60},
    },
    'notification-abandoned-lease-recovery': {
        'task': 'apps.notifications.tasks.recover_abandoned_processing',
        'schedule': float(os.getenv('CELERY_ABANDONED_RECOVERY_INTERVAL_SECONDS', '300')),
        'options': {'expires': 120},
    },
    'escalation-overdue-sla-scan': {
        'task': 'apps.escalations.tasks.scan_overdue_escalations',
        'schedule': float(os.getenv('CELERY_ESCALATION_SLA_INTERVAL_SECONDS', '900')),
        'options': {'expires': 300},
    },
}

# Security Hardening & HTTP Response Headers
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = 'same-origin'
USE_X_ACCEL_REDIRECT = os.getenv('USE_X_ACCEL_REDIRECT', 'False').lower() in ('true', '1', 'yes')
X_FRAME_OPTIONS = 'DENY'
TRUSTED_PROXIES = [ip.strip() for ip in os.getenv('TRUSTED_PROXIES', '127.0.0.1,::1').split(',') if ip.strip()]

# A campus usually reaches the internet through one shared address, so per-address sign-in limits meant for strangers
# would lock out a whole class. Requests from these addresses/CIDR ranges get CAMPUS_IP_LIMIT instead. The limits per
# account are unchanged.
CAMPUS_NETWORKS = [ip.strip() for ip in os.getenv('CAMPUS_NETWORKS', '').split(',') if ip.strip()]
CAMPUS_IP_LIMIT = int(os.getenv('CAMPUS_IP_LIMIT', '5000'))
# Without a timeout, an unreachable mail server would hang sign-in requests.
EMAIL_TIMEOUT = int(os.getenv('EMAIL_TIMEOUT', '15'))

if not DEBUG and not _RUNNING_PYTEST:
    SECURE_BROWSER_XSS_FILTER = True
    SECURE_SSL_REDIRECT = os.getenv('SECURE_SSL_REDIRECT', 'True') == 'True'
    SECURE_REDIRECT_EXEMPT = [r'^api/v1/health/?$']
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = int(os.getenv('SECURE_HSTS_SECONDS', '31536000'))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD = True
    SESSION_COOKIE_HTTPONLY = True

# Structured Logging & Observability (IMPR-LOG-01)
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'filters': {
        'correlation_id': {
            '()': 'apps.common.logging_middleware.SensitiveDataFilter',
        },
    },
    'formatters': {
        'structured': {
            'format': '%(asctime)s [%(levelname)s] [%(correlation_id)s] %(name)s: %(message)s',
            'datefmt': '%Y-%m-%d %H:%M:%S',
        },
        'simple': {
            'format': '%(levelname)s %(message)s',
        },
    },
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
            'formatter': 'structured',
            'filters': ['correlation_id'],
        },
    },
    'root': {
        'handlers': ['console'],
        'level': os.getenv('DJANGO_LOG_LEVEL', 'INFO'),
    },
    'loggers': {
        'django.request': {
            'handlers': ['console'],
            'level': 'WARNING',
            'propagate': False,
        },
        'apps': {
            'handlers': ['console'],
            'level': 'INFO',
            'propagate': False,
        },
    },
}
