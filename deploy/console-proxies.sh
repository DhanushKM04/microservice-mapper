#!/usr/bin/env bash
# Prints one nginx server block per console port (Grafana, Prometheus, FaultLab of each bench). The mapper opens an ssh tunnel to
# the bench and listens on these ports; nginx puts the sign-in in front and republishes them on the same port numbers.
#   usage: console-proxies.sh <upstream-host>      (127.0.0.1 for the systemd install, mapper-server for Docker)
UP="${1:-127.0.0.1}"
for port in 23000 23001 23100 29000 29001 29100 28100 28101 28102; do
cat <<BLOCK
server {
    listen ${port};
    server_name _;
    location = /auth/check { internal; proxy_pass http://${UP}:3001/auth/check; proxy_pass_request_body off; proxy_set_header Content-Length ""; proxy_set_header Host \$host; }
    error_page 401 = @login;
    location @login { return 302 http://\$host/login; }
    location / {
        auth_request /auth/check;
        proxy_pass http://${UP}:${port};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$http_host;
        proxy_read_timeout 3600s;
    }
}
BLOCK
done
