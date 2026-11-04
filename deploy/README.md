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
   - TCP 23000, 23001, 23100, 28100, 28101, 28102, 29000, 29001, 29100 from your own IP (or the team's) for the **Consoles** page: Grafana, Prometheus and the **FaultLab** panel of each bench. Each is behind the same sign-in. Skip these and the Consoles links will not open.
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

## Docker mode (alternative): the mapper maps itself through SSH
The systemd install above already shows the mapper in the mapper: its `mapper-self` collector posts nginx, sign-in, the server and the traffic generator as a project called `mapper`, with no Docker needed. The Docker mode below does the same with real containers.

`bash deploy/docker/install.sh` runs the mapper as two containers, `mapper-server` (server, traffic generator, ML) and
`mapper-web` (nginx), and registers the host as a target called "Microservice Mapper (this host)". Open it in the
dashboard and you see the mapper's own containers, their resource use and the nginx → server edge, with the same
detection and root-cause pages as any other system. It uses the same sign-in, and `MAPPER_PASSWORD=... MAPPER_PUBLIC_ORIGIN=...` work the same way.
Use either `deploy/install.sh` (systemd) or `deploy/docker/install.sh`, not both; the Docker installer switches the systemd services off.
Status: the Docker files have not been built on a real host yet, so if the first build fails send me `sudo docker compose -f deploy/docker/docker-compose.yml build` output.

## Moving to a different AWS account or region
Nothing in the repo is tied to an account, region, IP or key name. On the new instance:
1. Create the instance (Ubuntu 22.04/24.04, 2 GiB+), an Elastic IP, and the security group above (80 open, 22 to your IP).
2. `git clone` and run `bash deploy/docker/install.sh` (or `deploy/install.sh`). The public IP is read from the instance itself.
3. Add the systems it should map, in that account: copy that account's key pair `.pem` to `deploy/docker/ssh/` and run
   `bash deploy/hosts.sh add shopflow <public-ip> ubuntu <name-of-the-pem>`. The target instances need port 22 open to this instance's Elastic IP and Docker running. `bash run/scripts/bench-host-setup.sh` prepares a bench host.
4. `bash deploy/hosts.sh list` shows what is registered. The host list lives in the `mapper-data` Docker volume (or `server/data` for systemd), so move it with you by copying `remote_config.json`.
Old IPs in the repo's `server/data/remote_config.json` belong to the previous account; the Docker install ignores them and starts clean.

## Faults, Grafana and Prometheus (Consoles page) when deployed
On the Consoles page press "Open tunnels" for a bench. The server opens an ssh tunnel to that bench (using the key in `~/.ssh/` or
`deploy/docker/ssh/`) and starts the FaultLab panel on the bench if it is not running. The FaultLab, Grafana and Prometheus links then
point at `http://<this-server>:<port>`, published by nginx behind the same sign-in (that is why those ports are in the security group).
There you inject faults, start the bench's traffic, and watch the mapper detect them on its own pages. Checklist if a link does not open:
1. the bench key is on the server and `bash deploy/hosts.sh list` shows the bench with the bench's current public IP (EC2 IPs change on stop/start);
2. the bench's security group allows SSH (22) from this server's Elastic IP;
3. the console ports above are open in this server's security group.

## Updating with one command (recommended)
Once per server, make the folder a git checkout (the repo is private, so the server needs read access):
```bash
cd ~/microservice-mapper
GITHUB_TOKEN=<fine-grained token, read-only Contents on this repo> bash deploy/setup-git.sh
#   or, without a token:  bash deploy/setup-git.sh   (prints a deploy key to add in GitHub -> Settings -> Deploy keys, read-only)
```
It keeps your `server/data` (this server's hosts and history) and skips the folders the running mapper never reads (docs, report, paper, wiki...), so it stays small on a 7 GB disk.
From then on, every update is:
```bash
cd ~/microservice-mapper && bash deploy/update.sh      # add MAPPER_PASSWORD=... to change the sign-in password
```
`update.sh` frees disk space (and stops if under 400 MB is free), pulls the latest code, rebuilds, restarts, and runs `bash deploy/check.sh`,
a self-test that reports services, sign-in, the public ports, disk, bench keys and bench reachability as ok / FAIL lines. Run `bash deploy/check.sh` alone any time.
Without a checkout you can still push code from your Mac with rsync (see the earlier steps).

## Fully automatic: CI/CD with GitHub Actions
`.github/workflows/ci-cd.yml` runs on every push and pull request: type-check, dashboard build, the 345 unit tests and a shell check of the deploy scripts.
When those pass on a push to `main` it also **deploys to the server by itself**: copies the code over ssh (keeping the server's data), runs `deploy/install.sh`
(which installs anything missing, rebuilds and restarts), runs `deploy/check.sh`, then checks the public sign-in page. No git login on the server is needed.

One-time setup, in GitHub -> repo -> Settings -> Secrets and variables -> Actions -> New repository secret:

| Secret | Value |
|---|---|
| `EC2_HOST` | the server's public IP or DNS name (use an Elastic IP so it never changes) |
| `EC2_SSH_KEY` | the full text of the `.pem` that logs in to the server (paste the file's contents into the secret; never commit it) |
| `EC2_USER` | optional, default `ubuntu` |
| `MAPPER_PASSWORD` | optional; without it the existing sign-in password is kept (do not use a single quote in it) |

Until `EC2_HOST` and `EC2_SSH_KEY` exist the workflow still runs the tests and simply skips the deploy. The server's security group must allow SSH (22) from GitHub's runners (they use changing addresses, so 22 stays open to `0.0.0.0/0`, key-only).
A brand-new AWS server needs no manual install: create an Ubuntu instance, open the ports, change the two secrets, run the workflow (Actions -> CI-CD -> Run workflow).
To deploy by hand instead: Actions -> CI-CD -> Run workflow, or `bash deploy/update.sh` on the server.

## The server updates itself (pull-based CD)
Whenever the instance is on, a systemd timer (`mapper-autoupdate.timer`) checks GitHub two minutes after boot and then every 10 minutes.
If `main` is the commit already running it does nothing; if not, it pulls, rebuilds, restarts and self-tests (`deploy/autoupdate.sh`). A commit that fails
to deploy is not retried until a newer commit arrives. Log: `journalctl -u mapper-autoupdate -n 40`. This works even when the instance was stopped for days,
and needs no secrets in GitHub Actions (the push-based deploy in `ci-cd.yml` is optional on top).

One-time setup on the server, so it may read the private repo (a fine-grained token: GitHub -> Settings -> Developer settings -> Fine-grained tokens ->
repository `royson-salis-18/microservice-mapper` -> permission "Contents: Read-only"; the token only ever goes onto the server):
```bash
cd ~/microservice-mapper
GITHUB_TOKEN=<the token> bash deploy/setup-git.sh     # stores it in ~/.mapper-github-token (mode 600) and switches the timer on
bash deploy/check.sh                                   # shows "auto-update timer on"
```
`deploy/install.sh` installs the timer too, so it is on after every install; it just needs the token once to be able to fetch.

## Install it as an app on a phone
The dashboard is a progressive web app: it has a manifest, icons and a service worker, and on a phone it starts with the slim icon bar and slides the detail panels over the page.
- **iPhone (Safari):** open the address, tap Share -> **Add to Home Screen**. Works over plain http.
- **Android (Chrome):** the **Install app** option appears only over **https**. Turn https on once, on the server (free certificate, no domain needed):
  ```bash
  cd ~/microservice-mapper && bash deploy/enable-https.sh        # uses <ip>.sslip.io; or: bash deploy/enable-https.sh mapper.example.com you@example.com
  ```
  Ports 80 and 443 must be open in the security group. Then open `https://<ip-with-dashes>.sslip.io/` on the phone (for 65.2.122.123: `https://65-2-122-123.sslip.io/`),
  sign in, and choose menu -> **Install app**. The http address keeps working; the certificate renews itself, and `install.sh` and the auto-update keep the https block.

## Phone layout
On a screen narrower than 820 px the dashboard shows a separate phone layout (`client/src/mobile`): a bottom tab bar with Overview (with the service list), **3D** (the full spatial view with its layouts, themes, cards and alarms; drag to rotate, pinch to zoom), Incidents, Risk and More (detection engine switch, Add project with .pem upload, traffic generator, the engines page, consoles, links to the other pages),
and a slide-up sheet per service. It reads the same live data; the desktop dashboard is unchanged.
More -> "Open the full desktop view" switches to the desktop layout (it remembers the choice); add `?view=mobile` to the address to switch back.
