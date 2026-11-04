#!/usr/bin/env bash
# Prints one nginx server block per console port (Grafana, Prometheus, FaultLab of each bench). The mapper opens an ssh tunnel to
# the bench and listens on these ports plus 20000 (nginx owns the public numbers); nginx puts the sign-in in front and republishes them on the same port numbers.
# Pages served by the bench (the FaultLab panel, Grafana) contain links such as http://localhost:3000 that only make sense ON the bench.
# nginx rewrites those links to this server's address and the matching published port, so every link you click opens a live page.
#   usage: console-proxies.sh <upstream-host>      (127.0.0.1 for the systemd install, mapper-server for Docker)
UP="${1:-127.0.0.1}"
# bench:grafana:prometheus:faultlab
BENCHES="ledgerline:23000:29000:28100 ledgerline-2:23001:29001:28102 shopflow:23100:29100:28101"
for b in $BENCHES; do IFS=: read -r name g p f <<<"$b"
  for port in $g $p $f; do
    # links to the bench's own localhost ports -> the published ports of this bench; links to the published ports themselves -> this server
    RW=""
    for h in localhost 127.0.0.1 0.0.0.0; do
      RW+="        sub_filter 'http://$h:3000' 'http://\$host:$g';
        sub_filter 'http://$h:9090' 'http://\$host:$p';
        sub_filter 'http://$h:8099' 'http://\$host:$f';
        sub_filter '//$h:3000' '//\$host:$g';
        sub_filter '//$h:9090' '//\$host:$p';
        sub_filter '//$h:8099' '//\$host:$f';
"
    done
    for q in $g $p $f; do for h in localhost 127.0.0.1; do RW+="        sub_filter 'http://$h:$q' 'http://\$host:$q';
"; done; done
cat <<BLOCK
server {
    listen ${port};
    server_name _;
    location = /auth/check { internal; proxy_pass http://${UP}:3001/auth/check; proxy_pass_request_body off; proxy_set_header Content-Length ""; proxy_set_header Host \$host; }
    error_page 401 = @login;
    location @login { return 302 http://\$host/login; }
    location / {
        auth_request /auth/check;
        proxy_pass http://${UP}:$((port+20000));
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$http_host;
        proxy_set_header Accept-Encoding "";
        proxy_read_timeout 3600s;
        sub_filter_once off;
        sub_filter_types text/css application/javascript text/javascript application/json;
$RW    }
}
BLOCK
  done
done
