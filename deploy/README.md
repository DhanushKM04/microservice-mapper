# Deploying the mapper on AWS EC2 (reach it from anywhere by IP)

## Will your t3.micro work?
Barely, and not reliably. A t3.micro has 1 GiB RAM. The server, the Python ML models, the traffic generator and the one-time
dashboard build together want about 1.5–2 GiB. `install.sh` adds a 2 GB swap file so the install finishes and the models load,
but swapping makes the ML pages slow. **Recommended: t3.small (2 GiB) minimum, t3.medium (4 GiB) comfortable.** You can resize
in place: Stop, Actions → Instance settings → Change instance type, Start. 20 GB of disk is plenty.

## 1. AWS console (once)
1. **Elastic IP**: allocate one and associate it with the instance. The auto-assigned address you have now changes on every stop/start.
2. **Security group** inbound rules:
   - TCP 80 from `0.0.0.0/0` (the dashboard, protected by a login)
   - TCP 22 from **your own IP only** (My IP), never 0.0.0.0/0
   - Do **not** open 3001, 4400 or 5173. They are bound to 127.0.0.1 on purpose.
3. Targets the mapper should watch (your benches) must allow SSH (22) **from this instance's Elastic IP**.

## 2. On the instance
```bash
ssh -i ~/Downloads/sock-shop-key.pem ubuntu@<elastic-ip>
git clone https://github.com/royson-salis-18/microservice-mapper.git && cd microservice-mapper
bash deploy/install.sh
# or with a fixed password instead of a random one:  MAPPER_PASSWORD=yourpass bash deploy/install.sh
```
It installs Node 22, Python and the ML packages in a venv, builds the dashboard, writes `/etc/mapper.env`, sets up systemd
services (`mapper`, `traffic-gen`, both restart on crash and on reboot) and nginx, and prints the login. Then open
`http://<elastic-ip>/` and sign in as `mapper`.

From your Mac, copy the key the mapper uses to reach the benches (the key never goes into git):
```bash
scp -i ~/Downloads/sock-shop-key.pem ~/Downloads/sock-shop-key.pem ubuntu@<elastic-ip>:~/.ssh/
ssh -i ~/Downloads/sock-shop-key.pem ubuntu@<elastic-ip> chmod 600 ~/.ssh/sock-shop-key.pem
```
Then add or edit the hosts in the dashboard with key path `~/.ssh/sock-shop-key.pem`.

## How it is secured
| Layer | What it does |
|---|---|
| nginx | the only public listener; sign-in page (cookie session) on everything except `/api/ingest`; the server also checks the session on every `/api` call and WebSocket; Sign out button in the top bar |
| mapper | listens on 127.0.0.1 only; refuses foreign Origin/Host; `MAPPER_ALLOWED_ORIGINS` holds your public URL |
| terminal | `MAPPER_TERMINAL=off`: no shell is exposed over the web |
| ingest | `/api/ingest` needs `INGEST_TOKEN` (random, in `/etc/mapper.env`) |
| IMDSv2 | already required on your instance, so the metadata service is not reachable from a request forgery |

Sign-in over plain HTTP sends the password unencrypted. For real use put a domain on the Elastic IP and run
`sudo apt install certbot python3-certbot-nginx && sudo certbot --nginx -d your.domain`, then set
`MAPPER_PUBLIC_ORIGIN=https://your.domain` and re-run `bash deploy/install.sh` (the dashboard switches to `wss://` by itself).

## Day to day
```bash
journalctl -u mapper -f              # server log
systemctl status mapper traffic-gen nginx
git pull && bash deploy/install.sh   # update
sudo nano /etc/mapper.env && sudo systemctl restart mapper   # change MAPPER_AUTH_PASSWORD (signs everyone out)
```
Data (hosts, history) lives in `server/data` and survives restarts. Back it up before terminating the instance.
