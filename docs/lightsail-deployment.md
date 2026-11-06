# Deploying Chills ERP to AWS Lightsail

The whole system is one rented Linux machine in AWS's Mumbai datacenter running
three containers: Caddy (HTTPS), the Next.js app, and Postgres. Nothing runs on
your Mac — that is only used to write code and build the APK.

```
Staff phone ──internet──→ Lightsail box (Mumbai)
                             Caddy :443  → app :3000 → postgres :5432
                          (only :80/:443 are open to the world)
```

Budget: about **₹1,100/month** all-in. See the cost note at the end.

> For the managed alternative (App Runner + RDS, ~₹2,550/month, less to
> maintain), see [aws-deployment.md](aws-deployment.md). That doc remains the
> reference for the ECS/App Runner path.

---

## 0. Protect yourself from surprise bills

Do this **before creating anything**. It costs nothing and takes ten minutes.

**Why Lightsail was chosen:** it is **flat-rate**. The instance is a fixed price
per month no matter how much it is used — unlike EC2/RDS, where usage-based
metering is what produces horror-story bills. The 2 GB plan includes 3 TB of
data transfer; this app will use single-digit GB. There is effectively no path
from this setup to a runaway bill.

**Billing is hourly and prorated.** Creating an instance and deleting it an hour
later costs about ₹1.50. You can experiment freely — the risk of clicking the
wrong thing is rupees, not thousands.

Set up the guardrails anyway:

1. **Billing alerts.** Console → account menu (top right) → **Billing and Cost
   Management** → **Budgets** → **Create budget** → Cost budget → monthly.
   Set ₹1,500 with an email alert at 80% and 100%. Add a second at ₹2,500 as a
   hard tripwire.
2. **Check the free tier.** Billing → **Free Tier**. If the account is under 12
   months old, the managed setup in [aws-deployment.md](aws-deployment.md) may be
   free for a year — worth taking instead.
3. **Enable IAM user/role billing access** if anyone else needs to see costs.

**What to expect on the bill:** AWS India (AISPL) bills in INR and adds **18%
GST**. So the ~₹1,050 instance lands around **₹1,240/month** including tax, plus
roughly ₹25 for backup storage. Still inside a ₹2,000 budget. If the account is
on AWS Inc. (USD) instead, expect a 2–3% forex markup from your card issuer.
Confirm actual prices in the console — they move, and vary by region.

**The things that actually cause unexpected AWS charges**, none of which this
setup uses — just don't go creating them:

| Trap | Cost | Applies here? |
| --- | --- | --- |
| NAT Gateway | ~₹2,800/mo | No — not used |
| Load balancer (ALB/ELB) | ~₹1,800/mo | No — Caddy does TLS instead |
| RDS instance | ~₹1,200/mo | No — Postgres runs on the box |
| Unattached static IP | ~₹300/mo | Only if you detach it; keep it attached |
| Snapshots piling up | ~₹5/GB/mo | Set automatic-snapshot retention |

**To stop all charges**, delete the Lightsail instance and its snapshots.
Billing stops at deletion. Nothing else in this setup bills separately.

---

## 1. Create the server

In the Lightsail console (**region: Mumbai / ap-south-1**):

1. **Create instance** → Linux/Unix → **Ubuntu 24.04 LTS**
2. Plan: the **2 GB RAM / 2 vCPU / 60 GB SSD** one
3. Name it `chills-erp`, create.
4. **Networking** tab → **Attach a static IP**. Do this before pointing DNS; the
   default IP changes when the instance restarts.
5. **Networking → IPv4 Firewall**: HTTP (80) and HTTPS (443) are open by
   default. Leave SSH (22) restricted to your IP if you can. **Do not** open
   5432 — Postgres is reached only from inside the box.

## 2. Point your domain at it

Add an **A record** for `erp.chillsicecreams.com` → the static IP, at your registrar.

Verify before continuing, because certificate issuance fails if DNS is wrong:

```bash
dig +short erp.chillsicecreams.com     # must print your static IP
```

DNS can take a few minutes to propagate.

## 3. Prepare the box

SSH in (Lightsail's browser terminal works, or download the key and use
`ssh ubuntu@<static-ip>`).

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y docker.io docker-compose-v2 git awscli
sudo usermod -aG docker ubuntu
```

Log out and back in for the group change to apply.

**Add swap.** A 2 GB box will run out of memory building Next.js without it:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h     # should now show 2 Gi of swap
```

**Turn on automatic security patches:**

```bash
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades
```

## 4. Get the code and configure

```bash
git clone <your-repo-url> ~/chills-erp
cd ~/chills-erp/deploy
cp env.example .env
openssl rand -base64 32      # copy this for POSTGRES_PASSWORD
nano .env
```

Fill in `DOMAIN`, `ACME_EMAIL`, `POSTGRES_PASSWORD`, and `NEXT_PUBLIC_APP_URL`
(which must exactly match `https://DOMAIN`).

## 5. First deploy

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

The build takes 3–5 minutes on this hardware. Caddy fetches the certificate on
first start; `docker compose -f docker-compose.prod.yml logs caddy` shows it.

Then set up the schema and accounts — **once**:

```bash
C="docker compose -f docker-compose.prod.yml --profile admin"

$C run --rm admin npx prisma migrate deploy
$C run --rm admin npm run auth:seed:prod
$C run --rm admin npm run import:masters:prod   # fresh database only
```

> These run on the `admin` service, not `app`. The runtime image contains only
> the standalone server — no Prisma CLI, no `tsx`, no TypeScript sources — so
> running them against `app` fails with `prisma: not found`. The `admin` service
> is built from the Dockerfile's `builder` stage, which has all three.

> `auth:seed:prod` prints each account's password **once**. Write them down — only
> the bcrypt hash is stored, so nothing can read them back. Everyone is forced to
> set their own password at first sign-in; after that an admin resets them from
> **Settings → Staff accounts**.

Check it:

```bash
curl https://erp.chillsicecreams.com/api/health     # {"status":"ok"}
```

Then open the URL in a browser and sign in. **Do this before building the APK** —
if login works in a browser it will work in the app, and browser errors are far
easier to read.

## 6. Nightly backups

Optional but strongly recommended. Create an S3 bucket in `ap-south-1`, set
`BACKUP_S3_BUCKET` in `deploy/.env`, run `aws configure` with a key that can
write to it, then:

```bash
crontab -e
```

```
0 2 * * * /home/ubuntu/chills-erp/deploy/backup.sh >> /home/ubuntu/backup.log 2>&1
```

Without `BACKUP_S3_BUCKET` it still keeps 7 days of local dumps, which protects
against mistakes but not against losing the instance. Also turn on Lightsail's
**automatic snapshots** (Snapshots tab) — a couple of dollars a month for
whole-disk recovery.

**Restore a dump into a scratch database once, now**, so you know the procedure
works before you need it:

```bash
C="docker compose -f docker-compose.prod.yml"
$C exec -T postgres createdb -U postgres scratch
gunzip -c backups/chills-erp-*.sql.gz | $C exec -T postgres psql -U postgres -d scratch
$C exec -T postgres psql -U postgres -d scratch -c '\dt'   # tables should be there
$C exec -T postgres dropdb -U postgres scratch
```

## 7. Shipping updates

From then on, every code change ships with:

```bash
ssh ubuntu@<static-ip>
cd ~/chills-erp/deploy && ./deploy.sh
```

That pulls, rebuilds, migrates, restarts, and waits for the health check. Staff
get the new version the next time they open the app — **the APK does not need
rebuilding**, because it only loads the web app from your server.

---

## 8. Building the APK

Once, on your Mac:

```bash
cd android
keytool -genkeypair -v -keystore chills-release.jks \
  -alias chills -keyalg RSA -keysize 2048 -validity 10000
cp keystore.properties.example keystore.properties
nano keystore.properties      # fill in the passwords you just chose
```

**Back up `android/chills-release.jks` and those passwords somewhere outside the
repo** (password manager). Both are gitignored. If you lose them, staff have to
uninstall before they can take the next shell update — no data is lost, since
everything lives on the server, but it means calling seven people.

Then for each APK build:

```bash
cd ..
CAPACITOR_SERVER_URL="https://erp.chillsicecreams.com" npx cap sync android
cd android && ./gradlew assembleRelease
```

The APK lands at `android/app/build/outputs/apk/release/app-release.apk`.

> **Check this before distributing**, every time. It is the single easiest
> mistake to make:
> ```bash
> cat android/app/src/main/assets/capacitor.config.json
> ```
> If `server.url` shows a `192.168.*` address, you forgot `CAPACITOR_SERVER_URL`
> and the APK will work on nobody's phone. Re-run the sync.

Send the APK to staff over WhatsApp/Drive/email. Each person taps it and allows
"install from unknown sources" once for that app.

### Rebuilding the shell later

Only needed for native changes — a new Capacitor plugin, a permission, the icon,
or a domain change. When you do, **bump `versionCode`** in
[android/app/build.gradle](../android/app/build.gradle) (currently `1`) so the
new APK installs cleanly over the old one.

---

## Operations cheatsheet

Run from `~/chills-erp/deploy`:

```bash
C="docker compose -f docker-compose.prod.yml"

$C ps                    # what is running
$C logs -f app           # app logs
$C logs -f caddy         # TLS / certificate problems
$C restart app           # restart just the app
$C exec postgres psql -U postgres -d chills_erp    # database shell
df -h                    # disk — watch this, odometer photos grow ~7 GB/year
free -h                  # memory and swap
```

Optional housekeeping, nightly, same idea as the backup cron:

```bash
docker compose -f docker-compose.prod.yml --profile admin run --rm admin npm run auth:purge-sessions
```

Nothing breaks if it never runs; expired session rows just accumulate.

## What to expect, honestly

- **Restarts are visible.** One box means OS patches or a crash take the app
  down for a few minutes. For 7 internal users in business hours this is an
  annoyance, not a crisis — but it is the real difference from the App Runner
  setup.
- **Backups are your job.** The cron above handles it; just confirm the log
  occasionally rather than assuming.
- **No offline mode.** The app is a window onto your server, so staff with no
  signal see [public/mobile-fallback/index.html](../public/mobile-fallback/index.html),
  not a working app. Worth making that a proper "no connection, retry" screen.
- **Disk.** Odometer photos are stored in Postgres as base64 JPEGs (~7 GB/year
  with seven field staff). 60 GB is years of room; when it gets tight, the fix is
  moving the two `*ImageData` columns to S3.

## Cost

| Item | Per month |
| --- | --- |
| Lightsail 2 GB instance, Mumbai | ~₹1,050 |
| Static IP (attached) | free |
| HTTPS certificate | free |
| S3 backup storage | ~₹20 |
| Domain | already owned |
| **Total** | **~₹1,100** |

Prices move and vary by region — confirm in the Lightsail console before
committing. **If your AWS account is under 12 months old**, check Billing → Free
Tier first: the free tier may cover a managed RDS database and an EC2 instance
for the first year, which would make the setup in
[aws-deployment.md](aws-deployment.md) cheaper than this one until it expires.

## Pre-flight checklist

- [ ] Static IP attached, and the A record resolves to it
- [ ] Only 80, 443, and (restricted) 22 open — never 5432
- [ ] Swap is on (`free -h` shows 2 Gi)
- [ ] `deploy/.env` filled in, with a generated `POSTGRES_PASSWORD`
- [ ] `NEXT_PUBLIC_APP_URL` exactly matches `https://DOMAIN`
- [ ] `prisma migrate deploy` has run
- [ ] `auth:seed:prod` has run and the printed passwords are recorded
- [ ] Sign-in works in a desktop browser over HTTPS
- [ ] Backup cron installed, and a restore has been tested once
- [ ] Lightsail automatic snapshots enabled
- [ ] `capacitor.config.json` in the APK points at the real domain, not a LAN IP
- [ ] Keystore and its passwords backed up outside the repo
