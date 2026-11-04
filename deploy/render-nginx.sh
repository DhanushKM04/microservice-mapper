#!/usr/bin/env bash
# Writes the nginx configuration: port 80 always, port 443 too once a certificate exists for the domain in /etc/mapper-domain.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
$SUDO mkdir -p /var/www/html
$SUDO cp "$APP_DIR/client/public/updating.html" /var/www/html/updating.html
sed "s#__APP_DIR__#${APP_DIR}#g" "$APP_DIR/deploy/nginx-locations.conf" | $SUDO tee /etc/nginx/mapper-locations.conf >/dev/null
DOMAIN="$(cat /etc/mapper-domain 2>/dev/null || true)"
{
  cat "$APP_DIR/deploy/nginx.conf"
  if [ -n "$DOMAIN" ] && $SUDO test -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem"; then
    cat <<TLS
server {
    listen 443 ssl;
    server_name $DOMAIN;
    ssl_certificate /etc/letsencrypt/live/$DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    include /etc/nginx/mapper-locations.conf;
}
TLS
  fi
  bash "$APP_DIR/deploy/console-proxies.sh" 127.0.0.1
} | $SUDO tee /etc/nginx/sites-available/mapper >/dev/null
$SUDO ln -sf /etc/nginx/sites-available/mapper /etc/nginx/sites-enabled/mapper
$SUDO rm -f /etc/nginx/sites-enabled/default
$SUDO nginx -t
