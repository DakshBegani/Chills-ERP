# Deploying Chills ERP to AWS (managed services)

The app is a single Next.js process plus a PostgreSQL database. Nothing else is
required — no Redis, no queue, no object store (odometer photos are stored in the
database as compressed JPEG data URLs).

> This doc covers the managed path: App Runner or ECS Fargate plus RDS, roughly
> ₹2,550/month. For the cheaper single-box path actually in use — Lightsail with
> Caddy, the app, and Postgres on one instance, about ₹1,100/month — see
> [lightsail-deployment.md](lightsail-deployment.md). Prefer this managed setup
> if your AWS account is still inside its 12-month free tier, which may cover
> the RDS instance outright.

## Shape

| Piece | AWS service | Notes |
| --- | --- | --- |
| App container | ECS Fargate behind an ALB, or App Runner | 1 vCPU / 2 GB is ample for a single location |
| Database | RDS PostgreSQL 16 | `db.t4g.micro` to start; enable automated backups |
| Secrets | Secrets Manager or SSM Parameter Store | `DATABASE_URL` at minimum |
| Images | ECR | built from the repo `Dockerfile` |
| Logs | CloudWatch | the container logs to stdout |

App Runner is the lower-operations option and terminates TLS for you. ECS behind
an ALB is the right call if you want a VPC-private database with no public
endpoint, which is what you should want.

## Build and push

```bash
aws ecr create-repository --repository-name chills-erp
aws ecr get-login-password --region ap-south-1 \
  | docker login --username AWS --password-stdin <account>.dkr.ecr.ap-south-1.amazonaws.com

docker build -t chills-erp .
docker tag chills-erp:latest <account>.dkr.ecr.ap-south-1.amazonaws.com/chills-erp:latest
docker push <account>.dkr.ecr.ap-south-1.amazonaws.com/chills-erp:latest
```

Use `ap-south-1` (Mumbai) — the staff are in Raipur and latency matters more than
anything else here.

> On an Apple Silicon Mac, add `--platform linux/amd64` to `docker build` unless
> your task definition is set to ARM64.

## Runtime environment

Set these on the service. Only `DATABASE_URL` is required.

```
DATABASE_URL=postgresql://USER:PASSWORD@your-rds-host:5432/chills_erp?schema=public&sslmode=require
NODE_ENV=production
APP_NAME=Chills ERP
NEXT_PUBLIC_APP_NAME=Chills ERP
NEXT_PUBLIC_APP_URL=https://erp.yourdomain.com
```

Put `DATABASE_URL` in Secrets Manager and reference it from the task definition —
never in the task definition as plain text, and never in the image.

There are **no credentials in environment variables**. Sign-in accounts live in
the `staff_accounts` table with bcrypt-hashed passwords. Anything prefixed
`NEXT_PUBLIC_` is compiled into the JavaScript served to every browser and can
never hold a secret.

Optional, only if invoice SMS is switched on: `SMS_PROVIDER` plus the matching
`TWILIO_*` or `MSG91_*` values.

## First deploy

Run migrations as a one-off task from the same image, so the schema always
matches the code that needs it:

```bash
# ECS one-off task, or locally against the RDS endpoint
DATABASE_URL="postgresql://..." npm run migrate:deploy
```

Then create the sign-in accounts once:

```bash
DATABASE_URL="postgresql://..." ADMIN_INITIAL_PASSWORD="<choose one>" npm run auth:seed:prod
```

The script prints each account's password **once**. Write them down — only the
hash is stored, so nothing can read them back. Everyone is forced to choose
their own password on first sign-in. After that, an admin resets passwords from
**Settings → Staff accounts**.

Import the master data if this is a fresh database:

```bash
DATABASE_URL="postgresql://..." npm run import:masters
```

## Health check

Point the ALB target group or App Runner health check at:

```
GET /api/health
```

It returns `200 {"status":"ok"}` only when the database is reachable, so a
container that has lost its database is replaced rather than left serving errors.
It is the one route that does not require a session.

## TLS and cookies

The session cookie is issued with `Secure` whenever `NODE_ENV=production`, so
**the app must be served over HTTPS in production or nobody can sign in.**
Terminate TLS at the ALB (ACM certificate) or let App Runner handle it.

## Scheduled housekeeping

One optional job, as an EventBridge rule firing a scheduled ECS task:

```bash
npm run auth:purge-sessions   # nightly; deletes expired session rows
```

Nothing breaks if it never runs — session lookups are by token hash, so stale
rows only take up space.

## Database sizing note

Odometer photos live in `daily_vehicle_reports` as base64 JPEGs, capped at about
1.4 MB each, two per employee per day. With seven field staff that is roughly
**7 GB a year**. Budget storage for it, and when it becomes awkward the fix is to
move the two `*ImageData` columns to S3 and keep object keys in the row.

## Mobile app

The Android and iOS wrappers point at a server URL rather than bundling the app:

```bash
CAPACITOR_SERVER_URL="https://erp.yourdomain.com" npx cap sync
```

Rebuild and redistribute the APK after the domain changes.

## Pre-flight checklist

- [ ] RDS is in a private subnet; the app's security group is the only ingress
- [ ] `DATABASE_URL` comes from Secrets Manager, with `sslmode=require`
- [ ] HTTPS is terminated in front of the app (required for login to work)
- [ ] `npm run migrate:deploy` has run against the production database
- [ ] `npm run auth:seed:prod` has run and the printed passwords are recorded
- [ ] The admin password has been changed from the seeded one
- [ ] Automated RDS backups are on, with a retention window you are happy with
- [ ] The ALB health check targets `/api/health`
