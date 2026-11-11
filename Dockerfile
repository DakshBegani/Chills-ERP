# Chills ERP — production image for AWS (ECS Fargate / App Runner / EC2).
#
# Multi-stage so the final image carries only the standalone server output and
# the Prisma engines, not the toolchain. Build with:
#
#   docker build -t chills-erp .
#   docker run -p 3000:3000 --env-file .env.production chills-erp

# ───────────────────────────────── deps ─────────────────────────────────
FROM node:22-alpine AS deps
WORKDIR /app

# Prisma's engines need OpenSSL on Alpine.
RUN apk add --no-cache libc6-compat openssl

COPY package.json package-lock.json ./
RUN npm ci

# ───────────────────────────────── build ────────────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app

RUN apk add --no-cache libc6-compat openssl

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# The client has to exist before `next build` typechecks anything importing it.
RUN npx prisma generate

# A DATABASE_URL must be present for the build to load the Prisma client. It is
# never connected to, because the root layout sets `dynamic = "force-dynamic"`
# and no page is prerendered. The real value is injected at runtime.
#
# If a build ever fails here with "Can't reach database server at 127.0.0.1:5432",
# something has reintroduced static rendering — fix that rather than pointing
# this at a real database.
ENV DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build?schema=public"
ENV NEXT_TELEMETRY_DISABLED=1

# Pinned here rather than generated inside next.config.ts, which Next may
# evaluate more than once per build — a drifting value would hand the client a
# different id from the server and make VersionWatcher reload forever.
ARG BUILD_ID
ENV BUILD_ID=${BUILD_ID:-unset}

RUN npm run build

# ───────────────────────────────── runtime ──────────────────────────────
FROM node:22-alpine AS runner
WORKDIR /app

RUN apk add --no-cache libc6-compat openssl

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# Run unprivileged.
RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Migrations and the schema ship with the image so `prisma migrate deploy` can be
# run as a one-off task against the same version of the code that needs them.
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma

USER nextjs
EXPOSE 3000

# The ALB / App Runner health check should point at this path.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
