#!/usr/bin/env bash
# Writes the nginx configuration: port 80 always, port 443 too once a certificate exists for the domain in /etc/mapper-domain.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
$SUDO mkdir -p /var/www/html
$SUDO cp "$APP_DIR/client/public/updating.html" /var/www/html/updating.html
sed "s#__APP_DIR__#${APP_DIR}#g" "$APP_DIR/deploy/nginx-locations.conf" | $SUDO tee /etc/nginx/mapper-locations.conf >/dev/null
DOMAIN="$(cat /etc/mapper-domain 2>/dev/null || true)"
{
  if [ -n "$DOMAIN" ] && $SUDO test -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem"; then
    # With a certificate, plain http only redirects to https. Browsers on some networks (corporate or ISP proxies) strip the WebSocket upgrade
    # from unencrypted http, which is what carries the live data and the Shell tab: the page loads but both stay dead. Collectors may still
    # post to /api/ingest over http, and the certificate challenge stays reachable.
    sed "0,/include \/etc\/nginx\/mapper-locations.conf;/s##location ^~ /.well-known/acme-challenge/ { root /var/www/html; }\n    location /api/ingest { proxy_pass http://127.0.0.1:3001; proxy_set_header Host \$host; client_max_body_size 10m; }\n    location / { return 301 https://$DOMAIN\$request_uri; }#" "$APP_DIR/deploy/nginx.conf"
  else
    cat "$APP_DIR/deploy/nginx.conf"
  fi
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
  if [ -n "$DOMAIN" ] && $SUDO test -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem"; then
    # The Consoles page links to https://<domain>:<port> when the dashboard is opened over https, so these ports must speak TLS too.
    # As plain http they answered, but every https link failed with a protocol error (Grafana, Prometheus and FaultLab "not opening").
    bash "$APP_DIR/deploy/console-proxies.sh" 127.0.0.1 | DOMAIN="$DOMAIN" python3 -c '
import os, re, sys
d = os.environ["DOMAIN"]
t = sys.stdin.read()
t = re.sub(r"^(\s*)listen (\d+);", lambda m: f"{m.group(1)}listen {m.group(2)} ssl;\n{m.group(1)}ssl_certificate /etc/letsencrypt/live/{d}/fullchain.pem;\n{m.group(1)}ssl_certificate_key /etc/letsencrypt/live/{d}/privkey.pem;\n{m.group(1)}ssl_protocols TLSv1.2 TLSv1.3;", t, flags=re.M)
t = t.replace("return 302 http://$host/login", "return 302 https://$host/login")
t = t.replace("\x27http://$host:", "\x27$scheme://$host:")
sys.stdout.write(t)'
  else
    bash "$APP_DIR/deploy/console-proxies.sh" 127.0.0.1
  fi
} | $SUDO tee /etc/nginx/sites-available/mapper >/dev/null
$SUDO ln -sf /etc/nginx/sites-available/mapper /etc/nginx/sites-enabled/mapper
$SUDO rm -f /etc/nginx/sites-enabled/default
$SUDO nginx -t
