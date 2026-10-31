# Chills ERP — System Design Analysis

Analysis date: 31 October 2026

## 1. Executive assessment

Chills ERP is a mobile-first, single-deployment ERP built as a Next.js 15 application with PostgreSQL 16, Prisma, React 19, and Capacitor wrappers for Android and iOS. The same Next.js process serves the web UI, server-rendered reports, and JSON APIs.

The codebase is a good fit for a small, single-location operation and modest concurrent usage, but it is not yet safe to treat as a production financial or stock system. The primary constraints are not raw throughput. They are authentication, authorization, data consistency, write amplification, concurrency, auditability, and the current offline-state model.

Headline inventory:

- 32 UI page routes.
- 25 React component files.
- 19 API route files exposing 30 HTTP method handlers.
- 20 Prisma models / PostgreSQL business tables.
- 12 database enums.
- Approximately 8,043 lines of TypeScript/TSX under `src`.
- One PostgreSQL database; no Redis, message broker, object store, or worker process.
- Two cache layers already exist: browser/session memory and a process-local server cache.

Recommended position:

- Do not add a general-purpose queue merely for scale today.
- Do add a durable job mechanism for SMS and future PDF/share operations before those are considered reliable.
- Keep caching narrow. Master data benefits from caching; orders, invoices, payments, and stock should favor correctness and targeted queries.
- Replace client-side authentication and UI-only role checks before wider rollout.
- Redesign invoice/payment/stock writes so they update deltas instead of deleting and recreating entire child collections.
- Introduce database-backed idempotency, sequence allocation, optimistic locking, and audit records.

## 2. Runtime architecture

```text
Android / iOS (Capacitor)       Desktop / mobile browser
             \                         /
              \---- Next.js UI ------/
                        |
                 React client store
              (orders/invoices/stock)
                        |
                 Next.js route handlers
                        |
                 Prisma ORM + raw SQL
                        |
                    PostgreSQL 16

External side effect:
Next.js API --> Twilio or MSG91 SMS API
```

### Deployment units

The current application has three practical deployment artifacts:

1. The Next.js web/API server.
2. PostgreSQL.
3. Capacitor shells that load the web application on Android/iOS.

There is no independent backend service, worker, scheduler, broker, distributed cache, or blob store. This keeps deployment simple, but it also means background work and cache state live inside a web process and are lost on restart.

### Main request/state model

On application mount, `ErpStoreProvider` calls `GET /api/bootstrap`. The response contains up to 250 orders, 250 invoices, and the complete delivery-stock snapshot. Most screens then filter and aggregate those arrays in the browser. Screens that need party/product masters separately call `GET /api/master-data` and cache the result in module memory plus `sessionStorage`.

This is effective at small volumes because route navigation usually performs no additional request. It becomes increasingly expensive as transaction history grows because every authenticated session receives broad operational datasets even when the current screen needs only a small subset.

## 3. UI inventory

There are 32 filesystem page routes. Several are aliases or transitional routes, so the number of distinct user experiences is lower than 32.

### Primary operational screens

| Area | Routes | Main implementation |
|---|---:|---|
| Login | 1 | `/login` |
| Dashboard | 1 | `/` |
| Orders and order builder | 8 | `/orders`, `/orders/new`, `/items`, category/item routes, order detail aliases |
| Delivery and vehicle stock | 7 | `/delivery`, order detail, item picker, stock view/edit, day report, new delivery invoice |
| Invoices | 2 | `/invoices`, `/invoices/[id]/edit` |
| Payments | 2 | `/payments`, `/payments/[id]` |
| Parties | 2 | `/parties`, `/parties/[id]` |
| Reports | 2 | `/reports`, `/daily-report` |
| Settings | 1 | `/settings` |
| Legacy/hidden master and operations pages | 6 | dispatch, products, price lists, returns, stock |

### Navigation reality

Role-aware navigation intentionally hides products, price lists, dispatch, returns, and some stock routes. The corresponding code still exists and can often be reached by URL. `AppShell` performs client-side route gating, but this is not a security boundary.

### UI/data coupling

Most screens consume one of two broad contexts:

- `ErpStoreProvider`: orders, invoices, and delivery stock.
- `useMasterData`: parties and products.

Benefits:

- Fast client-side navigation after bootstrap.
- Optimistic updates are straightforward.
- A relatively simple component model.

Costs:

- Large initial payload and memory footprint.
- Stale cross-device state unless the user reloads.
- No query-level subscription or invalidation.
- A failed fire-and-forget write can leave the UI believing data was saved.
- Full-array comparisons use `JSON.stringify`, adding client CPU cost as datasets grow.

## 4. API inventory

The implemented API has 19 route files and 30 HTTP handlers.

### Implemented endpoints

| Endpoint | Methods | Purpose |
|---|---|---|
| `/api/bootstrap` | GET | Orders + invoices + vehicle stock bootstrap |
| `/api/master-data` | GET | Parties + products + price tiers |
| `/api/orders` | GET, POST | Filter/list or upsert/bulk replace orders |
| `/api/local/orders` | GET, POST | Legacy full-list order sync |
| `/api/local/orders/[id]` | GET, PATCH | Read/patch one order |
| `/api/invoices` | GET, POST | Filter/list or upsert/bulk replace invoices |
| `/api/local/invoices` | GET, POST | Legacy full-list invoice sync |
| `/api/local/invoices/[id]` | GET, PATCH | Read/patch one invoice |
| `/api/local/stock` | GET, POST | Read/replace vehicle-stock snapshots |
| `/api/payments` | GET, POST | Flatten invoice payments or apply a payment |
| `/api/parties` | GET, POST | Party list/statistics and party creation |
| `/api/products` | GET | Product master |
| `/api/products/categories` | GET | Product counts by category |
| `/api/price-lists` | GET | Price rules |
| `/api/pricing/resolve` | GET | Resolve price for party/product |
| `/api/delivery/today` | GET | Filter operational orders |
| `/api/daily-reports` | GET, POST, PATCH | Odometer submission and verification |
| `/api/reports/accounts/outstanding` | GET | Outstanding by party, limited to 100 parties |
| `/api/invoices/[id]/sms` | POST | Submit invoice SMS to provider asynchronously |

### Documentation drift

`docs/api-routes.md` describes a larger REST design including auth, routes, vehicles, dispatch mutations, returns, schemes, stock transactions, ledgers, PDF generation, and multiple reports. Most of those planned endpoints are not implemented. Conversely, bootstrap, local sync, daily reports, and SMS are implemented but are not fully represented by the older route plan.

The live code should become the source of truth, ideally through an OpenAPI contract generated or checked in alongside tests.

## 5. Database inventory

The Prisma schema declares 20 models.

### Identity and access

| Table | Purpose | Current use |
|---|---|---|
| `roles` | Database role definitions | Seed/schema support; not used for live UI authentication |
| `users` | Users and relationships to created records | Writes generally select the oldest user as the actor |
| `audit_logs` | Intended immutable change history | Schema exists; application does not write audit records |

### Master data

| Table | Purpose | Current use |
|---|---|---|
| `parties` | Customers, contacts, credit settings, route | Active |
| `products` | Product/SKU, tax and default price | Active |
| `price_lists` | Party/category/date-specific prices | Read by master/pricing APIs |
| `routes` | Sales/delivery beats | Active for party/order association |
| `vehicles` | Delivery/marketing vehicles | Active, but partially duplicated in browser local storage |
| `schemes` | Offers/free items/discount rules | Schema only; no implemented workflow |

### Sales and fulfillment

| Table | Purpose | Current use |
|---|---|---|
| `orders` | Order header and assignment | Active |
| `order_items` | Ordered/delivered/returned line quantities | Active |
| `dispatches` | Legacy dispatch batch header | Not used by active workflow |
| `dispatch_items` | Orders in dispatch batches | Not used by active workflow |
| `daily_vehicle_reports` | Odometer readings and image evidence | Active |

### Billing and accounts

| Table | Purpose | Current use |
|---|---|---|
| `invoices` | Invoice header and payment totals | Active |
| `invoice_items` | Billed lines | Active |
| `payments` | Collections linked to party/invoice | Active, but recreated during invoice saves |
| `party_ledger_entries` | Double-entry-like party running balance | Schema exists; no active write path |
| `returns` | Product returns and credit metadata | Schema exists; no active API workflow |

### Inventory

| Table | Purpose | Current use |
|---|---|---|
| `stock_transactions` | Sales and manual vehicle-stock records | Active, but also used to store replaceable snapshots |

### Important modeling observations

1. The schema aims at an auditable ERP, but the active implementation behaves more like synchronized document snapshots.
2. Vehicle stock is represented as rows in a transaction ledger, yet the active stock endpoint deletes all vehicle snapshot rows and recreates them. That weakens the ledger semantics.
3. Party ledger entries are not maintained, so `runningBalance` is not a dependable source of truth.
4. Invoice `paidAmount`, `balanceAmount`, and `paymentStatus` duplicate values derivable from payments. Without enforced invariants they can drift.
5. User identity on writes is usually the first-created database user, not the signed-in browser identity.
6. Daily report images are base64 strings inside PostgreSQL rows. This is expensive in database size, backups, WAL, query payload, and replication.

## 6. Database touch analysis

The counts below are explicit Prisma/raw-SQL calls visible in application code. A Prisma call with nested `include` can result in more than one physical SQL statement depending on Prisma's relation-loading strategy and version. Therefore these are best treated as minimum logical database operations, not guaranteed wire-level query counts.

### Read paths

| User/system action | Logical DB calls on cache miss | Notes |
|---|---:|---|
| App bootstrap | 3 | Orders, invoices, stock run in parallel; each returns broad nested data |
| App bootstrap within 3 seconds, same process | 0 | Process-local cache hit |
| Load master data | 2 | Parties and products run in parallel; products include all price lists |
| Master data within 60 seconds, same process | 0 | Process-local cache hit |
| List orders | 1 normally, 2 with vehicle filter | Vehicle lookup plus order query |
| Get one order | 1 logical call | Includes party/route/vehicle/user/items/products |
| List invoices | 1 normally, 2 with vehicle filter | Broad invoice graph including payments |
| Get one invoice | 1 logical call | Includes party/order/items/payments |
| Load vehicle stock | 1 | Reads all matching manual stock rows, then de-duplicates in Node.js |
| Payments list | 1 broad invoice graph | Loads as many as 250 invoices and all included payments, then flattens in memory |
| Party list dashboard | 5 in parallel | Full list, party count, route count, missing-phone count, category group |
| Products | 1 | All products including price lists |
| Price lists | 1 | All rules including product and party |
| Resolve a price | 2 | Party lookup and product+price-list lookup |
| Outstanding report API | 1 broad query | First 100 parties plus every invoice for each selected party |
| Daily server-rendered report | 4 in parallel | Orders, invoices, payments, vehicle stock |
| Daily vehicle report list | 1 raw query | Includes base64 image columns even when a list view may not need them |

### Write paths

| User/system action | Logical DB operations | Main concern |
|---|---:|---|
| Create/update order | about 8–10 | Party lookup, actor lookup, optional vehicle upsert/route lookup, order upsert, delete all items, product lookup, create all items, reread full order |
| Bulk replace N orders | about N × (8–10) + final list | Sequential loop; poor latency and partial-completion behavior across records |
| Create/update invoice | about 10–13 | Rewrites invoice items, payments, and sale stock transactions, then rereads invoice |
| Apply one payment | about 11–14 | Reads invoice, mutates in memory, then performs a full invoice rewrite including all child data |
| Bulk replace N invoices | about N × (10–13) + final list | Sequential and highly write-amplified |
| Replace vehicle stock | about 4–5 | Actor lookup, delete all snapshots, product lookup, recreate all snapshots, reread all stock |
| Create party without route | 2 | Calculate next number, insert party |
| Create party with route | 3 | Route upsert, calculate next number, insert party |
| Submit daily vehicle report | 1 | Atomic SQL upsert |
| Verify/correct daily report | 1 | Conditional atomic SQL update |

### Physical-query caveat

Nested Prisma includes can turn one logical operation into several SQL round trips. For example, an order list requests parties, party routes, assigned routes, vehicles, delivery people, items, and products. Instrumentation is required to obtain the exact number of SQL statements and timing in the deployed version.

Recommended measurement:

- Enable Prisma query events in a non-production environment.
- Add request IDs and per-request counters for SQL count, SQL duration, response bytes, and API duration.
- Record p50/p95/p99 by route.
- Run representative datasets at 1k, 10k, 100k orders/invoices rather than measuring the empty local database.

## 7. Current caching and whether more cache is needed

### Existing caches

1. `server-cache.ts` keeps values and in-flight promises in a global in-process `Map`.
2. API responses add private browser cache headers, usually with short stale-while-revalidate windows.
3. `ErpStoreProvider` memoizes the bootstrap promise for the browser tab's module lifetime.
4. Master data is held in module memory and `sessionStorage`.

### Strengths

- Request coalescing avoids duplicate concurrent loads inside one process.
- A 60-second master-data TTL is sensible for a small catalog.
- Very short order/invoice/stock TTLs reduce repeated navigation traffic.

### Weaknesses

- The server cache is not shared between instances or serverless invocations.
- Invalidation only affects the process that handled the write.
- The map has no size bound or eviction policy beyond opportunistic expiry checks.
- Cache keys containing arbitrary cursors/statuses/vehicles can accumulate.
- Browser bootstrap promises never automatically refresh after another device changes data.
- `private, stale-while-revalidate` can briefly show old financial/stock data.

### Recommendation

Do not introduce Redis just because the code has a cache abstraction. At current scale, first fix query shape and consistency.

Use this policy:

- Products, parties, routes, vehicles, and active price rules: cache 30–300 seconds with versioned invalidation.
- Order/invoice list screens: query by user/vehicle/status/date with cursor pagination; use at most a few seconds of cache if stale data is acceptable.
- Order/invoice detail, payments, credit checks, and stock mutation confirmation: no stale cache.
- Reports: cache by report date and filters only if invalidated or versioned after writes.

Add Redis or another shared cache only when running multiple web instances and after observing repeated expensive reads. If introduced, use it for master data and computed reports, not as the authoritative order/stock state.

## 8. Queue analysis

### Queue needed now: SMS

The SMS endpoint starts `sendSms()` and immediately returns 202 using an unawaited promise. In serverless or autoscaled environments the process may terminate before completion. Failures are only logged, and there is no retry, idempotency key, delivery state, or user-visible outcome.

Use a durable outbox/job table or queue:

```text
invoice transaction
  -> insert notification_outbox row
  -> commit
worker claims row
  -> calls SMS provider
  -> records provider ID / success / retry / permanent failure
```

For a small operation, a PostgreSQL outbox plus a worker/cron is enough; Redis/RabbitMQ/Kafka would be unnecessary complexity.

### Queue useful later

- PDF generation and invoice share links.
- Bulk imports/exports.
- Large report generation.
- Image processing/thumbnailing if odometer photos move to object storage.
- Webhook processing from payment or messaging providers.

### Queue not needed

- Normal order creation.
- Invoice creation and stock deduction.
- Payment posting.
- Credit-limit checks.
- Daily report verification.

Those operations require synchronous success/failure and database transactions.

## 9. Highest-risk findings

### Critical: authentication is client-side

The login implementation compares usernames and passwords in browser code. Defaults and `NEXT_PUBLIC_*` values are shipped to clients. The server APIs generally do not authenticate or authorize requests. The daily-report API is an exception, but its cookie contains client-controlled JSON and is not cryptographically signed.

Impact:

- Any caller can invoke most APIs directly.
- Role restrictions can be bypassed.
- Actor identity and audit ownership cannot be trusted.
- Password-like secrets are exposed in the JavaScript bundle.

Required design:

- Server-side login against `users.passwordHash` using bcrypt.
- Signed, HttpOnly, Secure, SameSite session cookie or a mature auth library.
- Middleware/helper enforcement on every API handler and server page.
- Permission checks on the server, not just navigation visibility.
- CSRF protection for cookie-authenticated mutations.
- Rate limiting and login lockout/backoff.

### Critical: destructive document rewrites

Saving an invoice deletes its invoice items, all its payments, and its SALE stock transactions before recreating them. Posting a payment invokes the same full rewrite.

Impact:

- Payment IDs/history can be replaced or lost.
- Concurrent changes overwrite each other.
- Stock history is mutable rather than auditable.
- Write volume grows with invoice size and payment history.

Required design:

- Invoice header and line editing should use targeted upserts/deletes with immutable audit events.
- Payments should be append-only records with void/reversal operations.
- Stock should use immutable movements plus materialized/current balances.
- Financial corrections should create adjustment entries rather than rewrite history.

### Critical: fire-and-forget persistence

Several context setters call `void fetch(...)` and never inspect the response. A network or validation failure can silently lose data while the UI continues with optimistic state.

Required design:

- All critical writes return and surface success/failure.
- Queue unsent device changes in a real sync log if offline mode is required.
- Show per-record sync status and retry controls.
- Use idempotency keys for retries.

### High: race-prone human-readable numbering

Party numbers use `MAX(regex-extracted-number) + 1`. Order and invoice numbers are derived from lists in browser memory. Concurrent devices can generate the same number.

Required design:

- Allocate numbers on the server using PostgreSQL sequences or a locked counter row.
- Keep the database unique constraint as the final guard.
- Distinguish internal immutable IDs from user-visible document numbers.

### High: lost-update concurrency

Orders, invoices, and stock snapshots have no version check. Last writer wins.

Required design:

- Add a `version` integer or enforce `updatedAt` compare-and-swap.
- Return HTTP 409 with current server state on conflict.
- Use row locks where stock allocation must be serialized.

### High: database images

Each daily report may place two base64 images of roughly 1 MB each into PostgreSQL. Base64 adds about 33% size overhead, and list queries currently select both images.

Required design:

- Upload directly or via signed URL to S3-compatible object storage.
- Store object key, MIME type, byte length, checksum, capture timestamp, and verification metadata in PostgreSQL.
- Fetch image bytes only on the detail/review screen.

### High: incomplete ledger/audit invariants

The schema includes party ledger and audit tables, but active writes do not maintain them. Outstanding is calculated from invoice balances plus opening balance; returns and adjustments are not comprehensively included.

Required design:

- Decide whether the ledger is authoritative or remove the appearance that it is.
- Prefer immutable ledger entries produced transactionally with invoices, payments, returns, and adjustments.
- Reconcile derived invoice balances against ledger balances.

## 10. Performance and scaling review

### Where the system will first hurt

The first scaling problem will be payload/query breadth, not CPU throughput:

- Bootstrap loads 250 rich orders and 250 rich invoices for every app session.
- Payments loads invoices to obtain payments instead of querying payments.
- Delivery today loads a broad order list and filters it in Node.js.
- Vehicle stock reads the transaction history and keeps only the first row per vehicle/SKU in Node.js.
- Outstanding loads full invoice objects for 100 parties and sums in Node.js.
- Several reports aggregate application-side rather than in SQL.

### Query redesign priorities

1. Build purpose-specific endpoints with narrow `select` projections.
2. Push status/date/vehicle filters into SQL.
3. Query `payments` directly for the payments screen.
4. Use SQL `SUM`/`GROUP BY` for outstanding and reports.
5. Introduce a `vehicle_stock_balances` table or aggregate immutable movements.
6. Use cursor pagination based on a deterministic compound order such as `(createdAt, id)`.
7. Avoid returning image blobs in list queries.

### Index review

The schema already has useful indexes for order status/date/vehicle, invoice date/status/order, payment date, and stock references. Likely additions after query redesign:

- `orders (assignedVehicleId, status, orderDate, id)` for delivery queues.
- `invoices (partyId, paymentStatus, invoiceDate, id)` for party outstanding/history.
- `payments (invoiceId, paymentDate, id)` if payment history is frequent.
- Partial index for open invoices (`paymentStatus != 'PAID'`) if PostgreSQL query volume warrants it.
- A unique or constrained stock balance key `(vehicleId, productId)` in a dedicated balance table.
- Trigram/full-text indexes only if party/product search moves server-side and dataset size justifies them.

Do not add indexes speculatively; validate with `EXPLAIN (ANALYZE, BUFFERS)` on realistic data.

## 11. Data consistency design

### Proposed order write transaction

1. Authenticate and authorize the actor.
2. Validate party, products, vehicle, pricing date, and credit policy.
3. Allocate document number server-side.
4. Insert/update header with version check.
5. Apply targeted line changes.
6. Write audit event.
7. Commit.
8. Return canonical server representation.

### Proposed invoice/payment/stock transaction

```text
confirm delivery
  -> lock order/version
  -> validate delivered quantities
  -> create immutable invoice + lines
  -> append SALE stock movements
  -> append invoice ledger debit
  -> update order status
  -> insert notification outbox entry (optional)
  -> commit

record payment
  -> insert immutable payment
  -> append ledger credit
  -> recompute/update invoice payment summary under lock
  -> audit
  -> commit
```

This gives exactly-once business behavior when combined with an idempotency key unique per client command.

## 12. Offline/mobile design

The current system is not truly offline-first. It keeps state in React/browser storage but expects APIs for bootstrap and persistence. Cookies are also used as a fallback for serialized local data, which risks cookie-size limits and sends unnecessary bytes with requests.

If offline operation is a requirement:

- Use IndexedDB/SQLite, not cookies, for durable local records.
- Store commands in an append-only outbox: `commandId`, entity, operation, payload, baseVersion, createdAt, retry state.
- Sync commands to an idempotent server endpoint.
- Return conflicts explicitly instead of silently overwriting.
- Maintain a server change cursor for incremental pull.
- Separate “saved on device” from “synced to server” in the UI.

If offline operation is not required, remove the local full-array synchronization pattern and use server-authoritative request/query state.

## 13. Observability and operations

The application currently relies mainly on console errors. Add:

- Structured JSON logs with request ID, actor ID, route, status, duration, SQL count, and affected entity IDs.
- Error tracking for browser and server.
- Metrics: request latency/error rate, DB pool utilization, query latency, cache hit rate, job backlog, SMS success, sync conflicts.
- Slow-query logging and `pg_stat_statements`.
- Health/readiness endpoints that check database reachability without leaking details.
- Database backup policy with periodic restore drills.
- Audit retention and log redaction for phone/GST/address data.
- Alerts for failed jobs, unusual invoice/payment adjustments, and backup failures.

## 14. Security and privacy backlog

Priority controls:

1. Server authentication and authorization.
2. Remove all secrets/default credentials from public client configuration.
3. Input schemas using Zod on every mutation and query filter.
4. CSRF protection, secure cookies, rate limits, and brute-force protection.
5. Avoid returning unnecessary PII to every client at bootstrap.
6. Encrypt transport; consider field-level protection for especially sensitive fields.
7. Record immutable actor-aware audit events.
8. Define retention for odometer photos and customer data.
9. Use constant-time credential comparison where applicable and rotate staging basic-auth secrets.
10. Add dependency, secret, and container scanning to CI.

## 15. Recommended target architecture

For the foreseeable workload, retain a modular monolith:

```text
Web / Capacitor clients
        |
Next.js application
  - server-authenticated UI
  - typed API/service layer
  - domain modules
        |
PostgreSQL
  - transactional source of truth
  - outbox/jobs
  - immutable ledger/stock movements
        |
Small worker / scheduled runner ---- SMS provider
        |
Object storage --------------------- odometer images / PDFs
```

Optional later:

- Shared Redis cache only for multi-instance hot master/report data.
- Read replica only after database measurements show read pressure.
- Dedicated backend service only if independent scaling/team ownership requires it.
- Dedicated broker only when PostgreSQL jobs are insufficient in volume or routing complexity.

Kafka, microservices, event sourcing across every entity, and a separate API gateway would be over-engineering for the present application.

## 16. Delivery roadmap

### Phase 0 — measurement and guardrails (1–2 weeks)

- Add request/query instrumentation and realistic seed/load datasets.
- Establish API schemas and baseline integration tests.
- Add backup/restore procedure.
- Make critical client writes await and surface errors.

### Phase 1 — production safety (2–4 weeks)

- Implement server-side sessions and route-level authorization.
- Move document numbering to PostgreSQL.
- Add idempotency keys and optimistic versioning.
- Make payments append-only.
- Write audit events transactionally.

### Phase 2 — financial and stock correctness (3–6 weeks)

- Define authoritative party ledger behavior.
- Convert stock snapshots/sales to immutable movements plus balances.
- Redesign invoice edits as adjustments or versioned targeted changes.
- Add reconciliation reports and invariants.

### Phase 3 — payload and query efficiency (2–4 weeks)

- Replace global bootstrap with role/screen-specific endpoints.
- Add narrow projections, SQL aggregation, and robust pagination.
- Query payments directly.
- Move daily-report photos to object storage.

### Phase 4 — resilience and async work (1–3 weeks)

- Add PostgreSQL outbox/job worker for SMS.
- Add retries, dead-letter state, idempotency, and operator visibility.
- Add PDF/export jobs only when implemented.

### Phase 5 — offline sync, only if required (4–8+ weeks)

- IndexedDB/SQLite local database.
- Command outbox and server change cursor.
- Conflict handling and sync-status UI.

## 17. Concrete sizing guidance

Without production traffic numbers, infrastructure sizing should stay conservative:

- One or two application instances are likely enough for an SME ERP.
- A managed PostgreSQL instance with automated backups is more valuable than adding multiple infrastructure products.
- Use connection pooling appropriate to the deployment platform.
- Keep web and worker deploys separate once durable background jobs exist.
- Load-test at least 5–10× expected simultaneous staff usage and with realistic historical rows.

The decision to add cache, queue, replicas, or split services should be based on measured p95 latency, database CPU/IO, connection pressure, payload sizes, and operational reliability—not merely endpoint count.

## 18. Immediate top ten actions

1. Move authentication and permissions to the server.
2. Stop exposing credentials through `NEXT_PUBLIC_*` and defaults.
3. Await every critical write and show sync failures.
4. Make payment and stock history append-only.
5. Replace full invoice rewrites with targeted transactional changes.
6. Allocate party/order/invoice numbers in PostgreSQL.
7. Add version-based concurrency control and idempotency keys.
8. Move odometer images out of PostgreSQL.
9. Add a PostgreSQL outbox worker for SMS.
10. Replace broad bootstrap/report reads with purpose-specific SQL queries and instrumentation.

