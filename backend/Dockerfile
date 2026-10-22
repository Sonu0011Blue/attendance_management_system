# ==============================================================================
# Production/Staging Container Definition for Django Backend
# Python 3.11-slim with Gunicorn WSGI Server
# ==============================================================================

FROM python:3.11-slim as base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DEBIAN_FRONTEND=noninteractive

WORKDIR /app

# Install minimal OS dependencies for psycopg2, backup tools, and runtime health check
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libpq5 \
    libpq-dev \
    postgresql-client \
    gcc \
    && rm -rf /var/lib/apt/lists/*

# Install python dependencies
COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

# Remove build compilers to keep container surface attack surface minimal
RUN apt-get purge -y --auto-remove gcc libpq-dev && \
    rm -rf /var/lib/apt/lists/*

# Copy backend source code
COPY backend/ /app/

# Create unprivileged system user for process isolation
RUN addgroup --system --gid 1001 amsgroup && \
    adduser --system --uid 1001 --ingroup amsgroup --no-create-home amsuser && \
    mkdir -p /app/staticfiles /app/media /app/backups && \
    chown -R amsuser:amsgroup /app

USER amsuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -f http://127.0.0.1:8000/api/v1/health/ || exit 1

CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "3", "--timeout", "60", "--access-logfile", "-", "--error-logfile", "-"]
