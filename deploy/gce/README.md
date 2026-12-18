# Deploying NORDIC-OMNI to Google Cloud (one VM, $300 trial credit)

Carries forward `docs/kilo-handoff-2026-12-17.md` §7.2. Target: one `e2-standard-4` VM in
`europe-west1` for 10-12 days (~$39 of the $300 credit) running Docker Compose: Postgres 17,
web, worker, Caddy. LiveKit stays on Cloud unless you want no quotas (see §9).

Project facts: `fabled-imagery-517810-f5`, authenticated as `gaganscalix@gmail.com`, credit
expires ~90 days after activation.

## 0. gcloud on this Mac

`gcloud` is installed at `~/google-cloud-sdk` but the default Python 3.9 is unsupported.
Export a 3.12 interpreter first:

```bash
export CLOUDSDK_PYTHON=$HOME/.local/bin/python3.12
export PATH="$HOME/google-cloud-sdk/bin:$PATH"
gcloud config set project fabled-imagery-517810-f5
gcloud services enable compute.googleapis.com
```

## 1. Create the VM (billable - do this only after the final go)

```bash
gcloud compute instances create nordic-omni \
  --zone=europe-west1-b \
  --machine-type=e2-standard-4 \
  --image-family=ubuntu-2404-lts-amd64 \
  --image-project=ubuntu-os-cloud \
  --boot-disk-size=60GB \
  --boot-disk-type=pd-balanced \
  --tags=http-server,https-server

gcloud compute instances list          # note EXTERNAL_IP
```

The default network already allows `http-server` (80) and `https-server` (443) via those tags.
If the rules are missing:

```bash
gcloud compute firewall-rules create allow-web --allow=tcp:80,tcp:443 --target-tags=http-server,https-server
```

Stop it when idle to save credit (site goes down): `gcloud compute instances stop nordic-omni --zone=europe-west1-b`
and `gcloud compute instances start nordic-omni --zone=europe-west1-b`.

## 2. Install Docker on the VM

```bash
gcloud compute ssh nordic-omni --zone=europe-west1-b
# on the VM:
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER" && exit   # re-login
```

## 3. Ship the repo

From the repo root on the Mac (exclude heavy/generated dirs):

```bash
gcloud compute ssh nordic-omni --zone=europe-west1-b --command 'sudo mkdir -p /opt/nordic-omni && sudo chown $USER /opt/nordic-omni'
rsync -av --exclude node_modules --exclude .venv --exclude '.next*' --exclude '__pycache__' \
  --exclude '.git' --exclude 'web/data' --exclude '.env' --exclude '.env.*' \
  -e "gcloud compute ssh nordic-omni --zone=europe-west1-b --" \
  ./ nordic-omni:/opt/nordic-omni/
```

## 4. Configure

On the VM, in `/opt/nordic-omni/deploy/gce`:

```bash
cp .env.example .env && chmod 600 .env
# Fill: DOMAIN (use <EXTERNAL_IP>.sslip.io), NEXT_PUBLIC_APP_URL, POSTGRES_PASSWORD,
# OMNI_APP_PASSWORD, SESSION_SECRET, LIVEKIT_*, AZURE_*.
# Generate secrets: openssl rand -hex 32
```

`.env` is shared by Compose and both containers. `NEXT_PUBLIC_*` values are baked into the web
build - rebuild the web image if they change.

## 5. Build and start

```bash
cd /opt/nordic-omni/deploy/gce
docker compose build
docker compose up -d db
docker compose --profile tools run --rm migrate
# RLS role password (migration 0001 creates omni_app with a dev password):
docker compose exec db psql -U postgres -d nordic_omni \
  -c "ALTER ROLE omni_app PASSWORD '<OMNI_APP_PASSWORD>'"
# Client #1 facts (idempotent):
docker compose run --rm -v /opt/nordic-omni/clients:/clients worker \
  python scripts/apply_client_config.py /clients/client-01-dansk-byg/client.config.json
docker compose up -d web worker caddy
```

Caddy issues a Let's Encrypt certificate for `DOMAIN` automatically (ports 80/443 are open).
`<ip>.sslip.io` resolves to the VM IP, so no domain purchase is needed.

## 6. Verify

```bash
curl -fsS https://<DOMAIN>/api/health
docker compose logs -f worker   # expect "registered worker {"agent_name":"nordic-omni"...}"
```

Then: sign in at `/portal`, run a simulator call, check a `call_logs` row ends `completed`
with a transcript and `recording_status='ok'`. Realtime voice needs a real browser + mic.

## 7. Backups

```bash
chmod +x backup.sh && ./backup.sh                # manual test
sudo crontab -e                                 # add:
0 3 * * * /opt/nordic-omni/deploy/gce/backup.sh >> /var/log/nordic-omni-backup.log 2>&1
```

Dumps land in `/var/backups/nordic-omni` (DB dump + recordings + media), 14-day retention.
Copy them off the VM periodically - a disk failure takes the backups with it.

## 8. Updates and rollback

```bash
# update
rsync ... (as §3) && cd deploy/gce && docker compose build web worker && docker compose up -d
# rollback
docker compose down && git -C /opt/nordic-omni checkout <known-good-commit> && docker compose up -d --build
# DB restore
docker compose exec -T db pg_restore -U postgres -d nordic_omni --clean --if-exists < db-<stamp>.dump
```

## 9. Optional self-hosted LiveKit

Only if LiveKit Cloud quotas become a problem. Compose profile `livekit` + `livekit.yaml`;
you must also open `7880/tcp`, `7881/tcp`, `7882/udp`, put matching keys in both files, and add
a real STT plugin to the worker (e.g. `livekit-plugins-deepgram`, EU endpoint) because
`inference.STT` is Cloud-only.

## 10. Production hygiene (must do)

- Migrations 0001/0005/0006 seed demo tenants/users with known password hashes and 0001
  hardcodes the `omni_app` dev password. Rotate both (above) and change/disable demo users.
- Keep `.env` `chmod 600`. Never ship `web/.env.local` or `agent-worker/.env`.
- Postgres is bound to `127.0.0.1:54330` only; do not open it in the firewall.
- The worker connects out to LiveKit Cloud - it needs no inbound ports.
