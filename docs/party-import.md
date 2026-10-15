# Client List Party Import

The WhatsApp workbook `ClientLIst.xlsm` was converted into a normalized ERP import file:

```text
data/client-list-parties.json
```

Import summary:

- 4,253 parties
- 94 normalized beat/route codes
- 489 parties with missing or invalid phone numbers
- Source workbook columns: `BeatCode`, `PartyName`, `Category`, `ContactNo`, `Mobile`, `Mobile1`

## Mapping

- `BeatCode` -> `beatCode`, `routeCode`, initial billing/delivery address placeholder
- `PartyName` -> `name`, `contactPerson`
- `Mobile`, then `ContactNo`, then `Mobile1` -> primary phone and WhatsApp number
- Source categories containing `Distributor` -> `DISTRIBUTOR`
- Source categories containing `Dealer`, plus parlour/railways/caterer/institutional -> `DEALER`
- Source categories containing `Retailer` -> `RETAILER`
- Everything else -> `OTHER`

## Commands

Preview the import without database writes:

```bash
npm run import:clients -- --dry-run
```

Import into PostgreSQL after `DATABASE_URL` is configured and migrations are applied:

```bash
npm run import:clients
```

The script upserts routes first, then upserts parties by `partyNumber`, so it is safe to rerun.
