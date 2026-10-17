# PostgreSQL Docker Setup

This project uses PostgreSQL through Prisma. The local Docker service is defined in `docker-compose.yml`.

## Start Postgres

```bash
npm run db:up
```

The isolated development database runs at:

```text
postgresql://postgres:postgres@127.0.0.1:5433/chills_erp_dev?schema=public
```

Keep this in `.env.local` so Next.js development never writes to the source database:

```bash
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/chills_erp_dev?schema=public"
```

## Refresh from the main database

Set `SOURCE_DATABASE_URL` to a read-only Neon/PostgreSQL credential, then run:

```bash
npm run db:clone-dev
```

The clone command refuses non-local targets and target database names that do not contain `dev`. It recreates only `chills_erp_dev`; it never writes to the source.

For the hosted tester environment, an owner can refresh the isolated cloud database with:

```bash
npm run db:clone-staging
```

This command only accepts a database on the same hosted server whose name contains `staging`. It never recreates the source database.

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
