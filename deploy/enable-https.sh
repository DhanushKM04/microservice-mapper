#!/usr/bin/env bash
# HTTPS with a free Let's Encrypt certificate. Needed to INSTALL the mapper as an app on a phone (Android Chrome offers "Install app" only over https;
# iPhone's "Add to Home Screen" works either way). Run on the server:
#     bash deploy/enable-https.sh                     # uses <ip>.sslip.io, a free name that points at this server (no domain needed)
#     bash deploy/enable-https.sh mapper.example.com you@example.com    # your own domain (its DNS must already point here)
# Needs ports 80 and 443 open in the security group. Re-run install.sh/update any time: the https block is kept.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
IP="$(curl -fsS -m 5 https://checkip.amazonaws.com | tr -d '[:space:]')"
DOMAIN="${1:-${IP//./-}.sslip.io}"; EMAIL="${2:-}"
$SUDO apt-get install -y certbot
bash "$APP_DIR/deploy/render-nginx.sh" && $SUDO systemctl reload nginx          # makes sure the challenge path is served
ARGS=(certonly --webroot -w /var/www/html -d "$DOMAIN" --agree-tos --non-interactive --deploy-hook "systemctl reload nginx")
[ -n "$EMAIL" ] && ARGS+=(-m "$EMAIL") || ARGS+=(--register-unsafely-without-email)
$SUDO certbot "${ARGS[@]}"
echo "$DOMAIN" | $SUDO tee /etc/mapper-domain >/dev/null
bash "$APP_DIR/deploy/render-nginx.sh" && $SUDO systemctl reload nginx
# the server must accept the new address as its own
cur="$(grep '^MAPPER_ALLOWED_ORIGINS=' /etc/mapper.env | cut -d= -f2-)"
case ",$cur," in *",https://$DOMAIN,"*) ;; *) $SUDO sed -i "s#^MAPPER_ALLOWED_ORIGINS=.*#MAPPER_ALLOWED_ORIGINS=${cur},https://$DOMAIN#" /etc/mapper.env;; esac
grep -q '^MAPPER_HTTPS_HOST=' /etc/mapper.env && $SUDO sed -i "s#^MAPPER_HTTPS_HOST=.*#MAPPER_HTTPS_HOST=$DOMAIN#" /etc/mapper.env || echo "MAPPER_HTTPS_HOST=$DOMAIN" | $SUDO tee -a /etc/mapper.env >/dev/null
$SUDO systemctl restart mapper
echo; echo "HTTPS is on:  https://$DOMAIN/    (open it on the phone, then use 'Install app' / 'Add to Home Screen')"
