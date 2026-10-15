# PostgreSQL Docker Setup

This project uses PostgreSQL through Prisma. The local Docker service is defined in `docker-compose.yml`.

## Start Postgres

```bash
npm run db:up
```

The database runs at:

```text
postgresql://postgres:postgres@127.0.0.1:5433/chills_erp?schema=public
```

Make sure `.env` contains:

```bash
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/chills_erp?schema=public"
```

For Neon or another hosted PostgreSQL database, set `DATABASE_URL` to the hosted connection string instead. Neon URLs should keep `sslmode=require`.

## Apply Migrations

```bash
npm run db:migrate
```

This applies the checked-in Prisma migration under `prisma/migrations`.

## Seed Base Data

```bash
npm run db:seed
```

This creates roles, the default admin user, one starter route, one vehicle, one starter party, and one starter product.

Default admin:

```text
Email: admin@chillserp.local
Password: ChangeMe@123
```

Change this password before real production use.

## Import Master Data

```bash
npm run import:masters
```

This imports:

- product master rows from `data/product-master-price-list.json`
- category price-list rows from product price tiers
- party/customer master rows from the imported client list
- route/beat rows found in the client list

Dry-run checks:

```bash
npm run import:products -- --dry-run
npm run import:clients -- --dry-run
```

## Useful Commands

```bash
npm run db:logs
npm run prisma:studio
npm run db:down
```
