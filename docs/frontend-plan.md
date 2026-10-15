# Frontend Page And Component Plan

## Navigation

- Dashboard
- Parties
- Products
- Price Lists
- Orders
- Dispatch
- Delivery
- Invoices
- Payments
- Returns
- Stock
- Reports
- Settings

## Shared Components

- `AppShell` - responsive sidebar on desktop and bottom nav on mobile
- `StatCard` - dashboard metrics
- `DataTable` - responsive table/card hybrid
- `InvoicePreview` - printable invoice preview based on the sample bill
- `MobileActionBar` - sticky mobile actions for delivery and invoice screens

## Main Pages

- Dashboard: sales today, pending dispatch, collections, outstanding, credit alerts
- Parties: customer master, category, route, credit limit, balance
- Products: SKU, pack size, units per box, GST, MRP, active status
- Price Lists: category pricing, party-specific overrides, effective dates
- Orders: order creation, pricing auto-fill, status workflow
- Dispatch: assign route, vehicle, delivery staff, loading sheet
- Delivery: mobile-first assigned orders, quantity confirmation, returns
- Invoices: challan-style invoice preview, PDF, print, share
- Payments: unpaid invoices, partial allocation, receipts
- Reports: sales, dispatch, accounts, stock, product movement
- Settings: users, roles, vehicles, routes, audit logs

## Mobile Delivery Flow

1. Sales staff logs in.
2. Today’s assigned route and orders appear first.
3. Staff opens an order.
4. Ordered quantity is prefilled as delivered quantity.
5. Staff adjusts boxes/pieces, marks returns or meltage, and confirms delivery.
6. ERP generates invoice from confirmed quantities.
7. Staff records cash/UPI/bank payment or marks pending.
8. Staff downloads, prints, or shares invoice.

## Visual Direction

- Minimal, professional, high contrast, and touch friendly.
- Light background with chilled blue accents and selective dark text.
- Dense operational tables on desktop.
- Cards and sticky action bars on mobile.
- Invoice preview remains compact for many line items.
