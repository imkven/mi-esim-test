# Checklist

Status of each assignment requirement.
Legend: `[x]` done, `[~]` stub or part done, `[ ]` not done.

## Hard requirements

- [x] TypeScript.
- [x] NestJS framework.
- [x] Prisma ORM.
- [x] SQLite database. Any Prisma database works. Change one line for PostgreSQL.
- [x] `README.md` with all required sections.

## 1. Catalogue and listings

- [x] Import all 570 provider products.
- [x] Group by country and plan type.
- [x] Two tiers for each listing: data and days.
- [x] One variation maps to exactly one provider product.
- [x] Shopee: 2 tiers, 50 SKUs, 7x price ratio.
- [x] Lazada: 2 tiers, 60 SKUs, no price ratio.
- [x] Website: free grouping.
- [x] Generate the listing tables for all three channels.
- [x] Check that each listing obeys its limits.
- [x] Check that each product appears exactly once for each channel.
- [x] Explain the method and the result.
- [x] Explain why nothing is dropped.
- [x] Print the tables with a command: `npm run grouping`.

Where: `src/grouping/engine.ts`, `src/scripts/print-grouping.ts`, `docs/GROUPING.md`.

## 2. Pricing

- [x] Cost in USD, sell in MYR.
- [x] Default price: cost x 1.5 at 1 USD = 4.00 MYR.
- [x] The markup and the exchange rate are configurable. `AppConfig` row and `.env`.
- [x] Admin override for one variation.
- [x] A price can differ between the three channels.
- [x] Price change on Shopee or Lazada writes a push job.
- [~] The push job worker calls no real platform endpoint. It is a stub.

Where: `src/pricing/pricing.service.ts`, `src/listings/listings.service.ts`, `src/domain/money.ts`.

## 3. Incoming orders

- [x] Website order endpoint.
- [x] Shopee order intake. Push route with signature check and item map.
- [x] Lazada order intake. Push route with signature check and item map.
- [x] One `order/create` call for each eSIM unit.
- [x] An item with quantity 3 buys 3 eSIMs.
- [x] Asynchronous result through provider webhook `eventType = 1`.
- [x] Success path: store ICCID, LPA string, activation fields.
- [x] Failure path: store the failure code and set the unit to `FAILED`.
- [x] Duplicate order protection: unique channel order number and `clientOrderId`.
- [x] Duplicate provider call protection: unique `idempotencyKey` for each unit.
- [x] Duplicate webhook protection: unique event key in `ProviderWebhookEvent`.
- [x] Webhook signature check. Wrong signature gets HTTP 401.
- [x] Webhook answers `{"code":"0000","msg":"success"}`.
- [x] Delivery stub. Stores the LPA string in a delivery row.

Where: `src/orders/`, `src/webhooks/`, `src/provider/`.

## 4. Refunds

- [x] Refund before activation.
- [x] Refund after some days of use.
- [x] Partial refund of some eSIMs. The other eSIMs stay active.
- [x] Buyer refund amount and provider credit amount are separate fields.
- [x] The provider credit can be 0.
- [x] The admin records the provider credit.
- [x] The refunded eSIM cannot be delivered again.
- [x] The refunded eSIM is not shown again in the order view.
- [x] A second refund for the same eSIM is refused.
- [x] Refund intake from the website, Shopee and Lazada. The `source` field names the channel.
- [~] The marketplace refund callback routes are not separate. The shared refund route accepts `source = SHOPEE` or `LAZADA`. A live callback must read the marketplace refund body and call it.

Where: `src/refunds/`.

## 5. Profit for each order

- [x] Revenue minus provider cost minus buyer refunds plus provider credits.
- [x] Revenue source is named: Shopee escrow, Lazada finance, or website checkout.
- [x] Provider cost uses the USD cost and the exchange rate on the order.
- [x] Refund adjustment uses both refund amounts.
- [x] The API returns each number with its source and currency.
- [x] The order exchange rate is stored, so an old report does not change.

Where: `src/orders/profit.service.ts`.

## 6. Reporting

- [x] One report: profit by day, channel and country.
- [x] The README explains why I chose it.

Where: `src/orders/profit.service.ts`, `src/admin/reports.controller.ts`.

## Deliverables

- [x] README: framework, database and library reasons.
- [x] README: schema walk-through and the reason for the shape.
- [x] README: the listing tables and the limit check.
- [x] README: start steps from a clean machine.
- [x] README: test steps and test coverage.
- [x] README: assumptions and next steps.
- [x] Seed data: 570 products, 61 listings, 1710 variations, one demo order.
- [x] Tests for the order flow.
- [x] Tests for the refund flow.

## Quality checks

- [x] `npm run typecheck` passes.
- [x] `npm run build` passes.
- [x] `npm test` passes: 10 tests.
- [x] `npm run grouping` prints PASS for all three channels.
- [x] Money uses integers, not floats.
- [x] Database writes use transactions where two tables change together.

## Known gaps

- [ ] No authentication on the admin routes.
- [ ] No real Shopee, Lazada or provider HTTP calls.
- [ ] No scheduler. The price push and the catalogue sync are manual commands.
- [ ] No unit retry loop for a provider timeout. The service keeps the unit `PENDING`, but a worker must call it again.
- [ ] No reconciliation with the provider order list.
- [ ] No UI.
