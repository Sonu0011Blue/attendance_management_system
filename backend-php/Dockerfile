FROM php:8.3-apache

RUN apt-get update && apt-get install -y --no-install-recommends libpq-dev \
    && docker-php-ext-install pdo_pgsql opcache \
    && rm -rf /var/lib/apt/lists/*

# Every request goes through the front controller; nothing outside public/ is reachable.
RUN sed -ri 's/^Listen 80$/Listen 8000/' /etc/apache2/ports.conf \
    && printf '%s\n' 'ServerTokens Prod' 'ServerSignature Off' '<VirtualHost *:8000>' '  DocumentRoot /app/public' \
       '  SetEnvIf Authorization "(.*)" HTTP_AUTHORIZATION=$1' '  <Directory /app/public>' '    Require all granted' \
       '    AllowOverride None' '    FallbackResource /index.php' '  </Directory>' '</VirtualHost>' \
       > /etc/apache2/sites-available/000-default.conf \
    && mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"

COPY public /app/public
COPY src /app/src

USER www-data
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["php", "-r", "exit(@file_get_contents('http://127.0.0.1:8000/api/v1/health/') === false ? 1 : 0);"]
