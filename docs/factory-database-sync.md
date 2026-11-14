# Factory database — one database, synced entries, both directions

## The picture

There are two databases, both on the AWS box, each in its own Postgres container:

```
AWS Lightsail box
├── chills-erp-postgres-prod  →  chills_erp          (the app's database, Prisma schema)
└── factory-db                →  ChillsAmo_ERP2627   (the factory's database, tbl_* tables)
                                  published on the Tailscale address 100.86.162.95:5433
```

Nobody keeps a copy. Everyone reads and writes the same factory database:

| Who                    | How it connects                                                        |
| ---------------------- | ---------------------------------------------------------------------- |
| Chills ERP app         | `FACTORY_DATABASE_URL` → `factory-db:5432` (internal docker network)    |
| PgAdmin at the factory | Server → `100.86.162.95`, port `5433`, user `postgres` (over Tailscale) |
| Access forms           | ODBC DSN pointing at the same Tailscale address and port               |

PgAdmin does **not** "pull" from AWS — it is a window onto the AWS database.
A row typed into it is already on AWS; a row the app writes is immediately
visible in it. The factory PC must be signed in to Tailscale for the address
to work.

## How the factory thinks about stock (important!)

The factory has no separate stock table in use. **Its orders table IS its
stock ledger.** For any location `L` (Factory, CowFiroz, CoWDharmendra,
CowUmesh, CoWGill):

- stock **into** `L`: orders where `party_name = L`
- stock **out of** `L`: orders where `dispatch_location = L`
- only orders with `status = 'DeliveryAccountsCompleted'` count

"Loading the CowFiroz cart" in Access is literally an order whose customer is
`CowFiroz`. The carts exist in `tbl_partymaster` with category `Transfer`.
The app's delivery vehicles use **exactly** those cart names, odd casing and
all, so both systems agree on every box.

## What syncs, when — the full read/write matrix

### App writes (mirrored to the factory through the outbox)

| App event              | Factory rows                                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| Order placed           | `tbl_order_header` (status `OrderReceived`, app order no. in `ledger_folio`) + `tbl_order_details`   |
| Bill generated         | header → `bill_no`, `dispatch_location = cart`, status `DeliveryAccountsCompleted` (stock out of the cart); details rewritten to billed quantities; `tbl_masteraccountstable`: debit party / credit `Sales` |
| Payment received       | `tbl_masteraccountstable`: debit `Cash Account Factory` / `UPI <account>` / `Bank Transfer` / `Cheque`, credit party, UPI/cheque reference in details |
| Stock loaded in app    | transfer order: `party_name = cart`, `dispatch_location = Factory`, completed (reverse for unload)   |

Every mirrored row carries `entry_source = 'Application'` and (on accounts
rows) `source_module = 'APP'`.

### Factory writes (pulled into the app)

| Factory event (Access / PgAdmin)                              | What the app does                                           |
| ------------------------------------------------------------- | ----------------------------------------------------------- |
| Completed order with `party_name` = a cart (stock load)       | Adds those boxes to that vehicle's stock on the phones      |
| Completed order with `dispatch_location` = a cart (stock out) | Removes those boxes from that vehicle's stock               |

The pull runs with every sync flush (every app write and every health probe,
i.e. within seconds to ~half a minute). Only orders with
`entry_source = 'Factory'` are pulled — the app never re-imports its own
mirrored rows. History from before the integration is never replayed (a
watermark is set at first run).

### Reliability

Both directions go through `factory_sync_jobs` in the app database: the job is
committed in the same transaction as the business row, then pushed/pulled. A
factory outage delays the mirror but never blocks or loses a bill. Inspect and
retry: `GET /api/admin/factory-sync`, `POST` with `{"action":"flush"}` or
`{"action":"retry"}`.

## Who entered this row? (`entry_source`)

`npm run factory:setup` (one-time, idempotent) adds `entry_source` (DEFAULT
`'Factory'`) to `tbl_order_header`, `tbl_order_details`,
`tbl_masteraccountstable`, `tbl_itemstockledger` and registers the `APP`
source module. Rows typed in PgAdmin/Access never mention the column → stamped
`Factory`; app rows say `Application`.

## Item and party mapping

- A product's factory identity is `tbl_itemmaster.item_name` (e.g. `1250CVPP`),
  carried in the app's product master as `sourceCode`. The pull also accepts
  item codes (`FG001`). An unmapped item fails that one sync job with a clear
  message instead of writing a wrong item.
- Parties and carts are matched by exact name — the factory's own convention.
- Missing from the factory item master as of Nov 2026: `LPFOL` (La Premio
  Fruit Over Load) and `Tub Paan` (Tub - Masala Paan). Bills containing them
  stay queued until the factory adds those FG items.

## Does the app's schema need to be in the factory database? (No.)

The app's own tables (staff accounts/passwords, sessions, QR party numbers,
odometer reports, counter visits, invoices…) live in the **app database on
AWS** (`chills_erp`) — NOT inside the APK. The phone app is a thin shell that
talks to the server; if a phone is lost, no data is on it. These tables don't
need to exist in the factory database: the two databases serve different jobs
(running the app vs. factory accounting), and everything the factory cares
about — orders, stock movements, money — is mirrored into factory tables in
the factory's own format. Copying app internals (password hashes, sessions)
into the factory DB would add risk, not uniformity.

## Known limits (by design)

- Editing an already-billed invoice in the app does not re-post the factory
  accounting entry (first posting wins). Corrections are made in PgAdmin.
- Returns / credit notes are not mirrored yet.
- Factory-side edits to an already-pulled order are not re-applied (each
  factory order is imported exactly once).
