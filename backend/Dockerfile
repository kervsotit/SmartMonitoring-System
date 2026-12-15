# syntax=docker/dockerfile:1
# Render: Root Directory = backend; Dockerfile Path = ./Dockerfile;
# Docker Build Context Directory = .; Health Check Path = /up.
FROM php:8.4-apache-bookworm

ENV APP_ENV=production \
    APP_DEBUG=false \
    LOG_CHANNEL=stderr \
    PORT=10000

WORKDIR /var/www/html

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libpq-dev libicu-dev libzip-dev libonig-dev libxml2-dev unzip \
    && docker-php-ext-install -j"$(nproc)" \
        pdo_pgsql intl zip mbstring bcmath opcache dom \
    && a2enmod rewrite \
    && rm -rf /var/lib/apt/lists/*

COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer
RUN cp "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"

# Install locked production dependencies without requiring application secrets.
COPY composer.json composer.lock ./
RUN COMPOSER_ALLOW_SUPERUSER=1 composer install \
    --no-dev --no-scripts --no-autoloader --prefer-dist --no-interaction --no-progress

COPY . .
RUN mkdir -p storage/framework/cache/data storage/framework/sessions \
        storage/framework/views storage/logs bootstrap/cache \
    && COMPOSER_ALLOW_SUPERUSER=1 composer dump-autoload \
        --no-dev --optimize --no-interaction \
    && composer check-platform-reqs --no-dev \
    && chown -R www-data:www-data storage bootstrap/cache

# Apache expands PORT from the container environment when it starts.
RUN <<'SETUP'
set -eu
printf 'Listen 0.0.0.0:${PORT}\n' > /etc/apache2/ports.conf
cat > /etc/apache2/sites-available/000-default.conf <<'APACHE'
<VirtualHost *:${PORT}>
    ServerName localhost
    DocumentRoot /var/www/html/public
    <Directory /var/www/html/public>
        Options -Indexes +FollowSymLinks
        AllowOverride All
        Require all granted
    </Directory>
    ErrorLog /proc/self/fd/2
    CustomLog /proc/self/fd/1 combined
</VirtualHost>
APACHE
cat > /usr/local/bin/start-smartsales <<'START'
#!/bin/sh
set -eu

: "${APP_KEY:?Set APP_KEY in the Render environment settings}"
case "$PORT" in
    ''|*[!0-9]*) echo 'PORT must be a number' >&2; exit 1 ;;
esac
if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
    echo 'PORT must be between 1 and 65535' >&2
    exit 1
fi

cd /var/www/html
# Cache only after Render injects the runtime environment variables.
su -s /bin/sh www-data -c 'php artisan config:cache --no-interaction'
exec apache2-foreground
START
chmod +x /usr/local/bin/start-smartsales
SETUP

EXPOSE 10000
CMD ["/usr/local/bin/start-smartsales"]
