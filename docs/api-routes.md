# Backend API Route Plan

All routes should enforce authentication and role permissions before reading or mutating data.

## Auth

- `POST /api/auth/login` - login with email/password
- `POST /api/auth/logout` - clear session
- `GET /api/auth/me` - current user and permissions

## Masters

- `GET /api/parties`
- `POST /api/parties`
- `GET /api/parties/:id`
- `PATCH /api/parties/:id`
- `GET /api/products`
- `POST /api/products`
- `GET /api/products/:id`
- `PATCH /api/products/:id`
- `GET /api/price-lists`
- `POST /api/price-lists`
- `PATCH /api/price-lists/:id`
- `GET /api/routes`
- `POST /api/routes`
- `GET /api/vehicles`
- `POST /api/vehicles`

## Orders

- `GET /api/orders`
- `POST /api/orders`
- `GET /api/orders/:id`
- `PATCH /api/orders/:id`
- `POST /api/orders/:id/confirm`
- `POST /api/orders/:id/cancel`
- `GET /api/pricing/resolve?partyId=&productId=&date=`

## Legacy Dispatch (not used by the active UI workflow)

- `GET /api/dispatches`
- `POST /api/dispatches`
- `GET /api/dispatches/:id/loading-sheet`
- `PATCH /api/dispatches/:id/status`
- `POST /api/dispatches/:id/items`

## Delivery

- `GET /api/delivery/today`
- `GET /api/delivery/orders/:id`
- `POST /api/delivery/orders/:id/confirm`
- `POST /api/delivery/orders/:id/returns`

## Invoices

- `GET /api/invoices`
- `POST /api/invoices/from-delivery`
- `GET /api/invoices/:id`
- `GET /api/invoices/:id/pdf`
- `POST /api/invoices/:id/cancel`
- `POST /api/invoices/:id/share-link`

## Payments And Ledger

- `GET /api/payments`
- `POST /api/payments`
- `PATCH /api/payments/:id`
- `DELETE /api/payments/:id`
- `GET /api/parties/:id/ledger`
- `GET /api/parties/:id/outstanding`

## Stock, Returns, Schemes

- `GET /api/returns`
- `POST /api/returns`
- `GET /api/stock/products`
- `POST /api/stock/transactions`
- `GET /api/schemes`
- `POST /api/schemes`

## Reports

- `GET /api/reports/sales/daily`
- `GET /api/reports/sales/product-wise`
- `GET /api/reports/sales/party-wise`
- `GET /api/reports/dispatch/pending`
- `GET /api/reports/accounts/outstanding`
- `GET /api/reports/accounts/ageing`
- `GET /api/reports/collections/daily`
