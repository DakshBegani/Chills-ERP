# Chills ERP Architecture

Chills ERP is a mobile-first ERP for an ice cream distribution company. The MVP uses Next.js, PostgreSQL, Prisma, role-based access, and invoice generation. The daily flow is vehicle stock, order entry, mobile delivery confirmation, editable invoice creation, payment collection, and party-wise outstanding reports.

## Suggested Folder Structure

```text
chills-erp/
  prisma/
    schema.prisma
    seed.ts
  docs/
    architecture.md
    api-routes.md
    frontend-plan.md
    implementation-sequence.md
  src/
    app/
      page.tsx
      layout.tsx
      globals.css
      parties/
      products/
      price-lists/
      orders/
      dispatch/
      delivery/
      invoices/
      payments/
      reports/
      settings/
    components/
      AppShell.tsx
      StatCard.tsx
      DataTable.tsx
      InvoicePreview.tsx
      MobileActionBar.tsx
    lib/
      access-control.ts
      demo-data.ts
      pricing.ts
      finance.ts
      routes.ts
    server/
      api/
        route-map.ts
```

## Architecture Choices

- Frontend: Next.js App Router with React server components for data-heavy pages and client components for forms.
- Backend: Next.js route handlers. They can later be split into a separate Express service if the ERP grows.
- Database: PostgreSQL with Prisma ORM.
- Authentication: email/password with hashed passwords and role-based permissions.
- Invoice PDFs: generated from stored invoice data, with a default compact challan-style template now and customizable templates later.
- Deployment target: AWS-ready, using environment variables and PostgreSQL.

## Business Rules Captured

- Invoice quantities come from delivery confirmation, not the original order.
- Pricing priority is party-specific price, then category price, then product default price.
- Sales/delivery staff can confirm deliveries, generate invoices, and record collections, but cannot edit masters or price lists.
- Accountants control payments, ledgers, outstanding balances, and reports.
- Orders are assigned to a delivery vehicle when created; there is no separate dispatch step in the active workflow.
- Generated invoices remain editable, with vehicle stock and order totals updated with the change.
- Admin/Owner can override credit limit warnings and access all modules.
- Audit logs are created for price changes, invoices, payments, and master edits.

## Invoice UI Direction

The provided sample bill is compact and line-item heavy. The MVP invoice template should keep that operational density while improving clarity:

- top strip with title, challan/invoice number, date, and party phone
- party block with billing address, GST number, and route/beat
- compact product table with item, unit pack, boxes, pieces, BBD/discount, rate, taxable value, GST, and amount
- total quantity and final bill amount
- old balance, payment received, and total balance due
- print/download/share actions on mobile and desktop
