# Factory database — one database, synced entries

## The picture

There is **one** factory database and it lives on the AWS server, in the same
PostgreSQL container as the app's own database:

```
AWS Lightsail box
└── Postgres container
    ├── chills_erp          ← the app's database (Prisma schema)
    └── ChillsAmo_ERP2627   ← the factory database (tbl_order_header, …)
```

Nobody keeps a copy. Everyone reads and writes the same database:

| Who                    | How it connects                                         |
| ---------------------- | ------------------------------------------------------- |
| Chills ERP app         | `FACTORY_DATABASE_URL` (internal network, same box)     |
| PgAdmin at the factory | a registered Server pointing at the AWS box             |
| Access forms           | ODBC DSN pointing at the AWS box                        |

PgAdmin does **not** "pull" from AWS. PgAdmin is only a window: when the
server registered in it is the AWS one, every query it runs happens directly
on AWS, and every row typed into it lands on AWS. The same goes for Access
through ODBC. (This was set up in the earlier session: the PgAdmin server and
the two Access pass-through queries both point at the AWS host.)

## What the app mirrors into the factory database

Set `FACTORY_DATABASE_URL` (see `deploy/env.example`) and every app write is
mirrored automatically:

| App event        | Factory rows written                                                       |
| ---------------- | -------------------------------------------------------------------------- |
| Order placed     | `tbl_order_header` (status `OrderReceived`) + `tbl_order_details`          |
| Bill generated   | `tbl_masteraccountstable`: **debit** party, **credit** `Sales`;            |
|                  | `tbl_itemstockledger`: `quantityout` per item with running closing stock;  |
|                  | the matching `tbl_order_header` row gets `bill_no` + `InvoiceGenerated`    |
| Payment received | `tbl_masteraccountstable`: **debit** cash/UPI/bank account, **credit** party |

All of it goes through an outbox (`factory_sync_jobs` in the app database):
the job is committed in the same transaction as the bill itself, then pushed.
If the factory database is briefly unreachable, billing still works and the
rows land on the next flush (any later write, or the load-balancer health
probe). Admin can inspect or retry via `GET/POST /api/admin/factory-sync`
(`{"action":"flush"}` or `{"action":"retry"}`).

## Who entered this row? (`entry_source`)

`npm run factory:setup` (one-time, idempotent) adds an `entry_source` column
to the four tables above with **`DEFAULT 'Factory'`**, and registers the `APP`
source module:

- rows typed in PgAdmin or Access never mention the column → stamped `Factory`
- rows mirrored from the app are written with `Application`

so `SELECT * FROM tbl_masteraccountstable WHERE entry_source = 'Application'`
is exactly "everything that came from the app".

On the server:

```bash
cd ~/chills-erp/deploy
docker compose -f docker-compose.prod.yml --profile admin run --rm admin npm run factory:setup
```

## Item and party mapping

- A product's factory identity is `tbl_itemmaster.item_name` (e.g.
  `1250CVPP`), carried in the app's product master as `sourceCode`.
  A SKU with no mapping fails that sync job with a clear message instead of
  writing a wrong item.
- Parties are matched by name — the same convention the factory's own
  entries use in `tbl_masteraccountstable.debit_account` / `credit_account`.

## Known limits (by design, keep it simple)

- Editing an already-billed invoice in the app does not re-post the factory
  accounting entry (first posting wins). Corrections are made in PgAdmin.
- Returns / credit notes are not mirrored yet.
