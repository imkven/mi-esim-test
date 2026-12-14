# Checklist

Status of each assignment requirement.
Legend: `[x]` done, `[~]` thin or stub, `[ ]` not done.

The effort follows the assignment: requirement 1 and the database structure get the work.
The other requirements work, but they stay thin.

## Hard requirements

- [x] TypeScript.
- [x] NestJS framework.
- [x] Prisma ORM.
- [x] SQLite database. Any Prisma database works. Change one line for PostgreSQL.
- [x] `README.md` with all required sections.

## 1. Catalogue and listings (main effort)

- [x] Import all 570 provider products.
- [x] Group by country and plan type: 10 groups.
- [x] Two tiers for each listing: data and days.
- [x] One variation maps to exactly one provider product.
- [x] Grid model: a listing is a data range × a day range.
- [x] Exact search for the smallest listing count.
- [x] Tie-break 1: fewer listings below three variations.
- [x] Tie-break 2: larger listings.
- [x] Shopee: 2 tiers, 50 SKUs, 7x price ratio. Result: 34 listings.
- [x] Lazada: 2 tiers, 60 SKUs, no price ratio. Result: 11 listings.
- [x] Website: free grouping. Result: 10 listings.
- [x] Rule check for each listing. All PASS.
- [x] Coverage check: 570 of 570 products on each channel.
- [x] Nothing dropped.
- [x] Tables for each channel and destination in `docs/GROUPING.md`.
- [x] Machine-readable output in `docs/grouping.json`.
- [x] Command to print the tables: `npm run grouping`.
- [x] Command to write the files: `npm run grouping:write`.
- [x] Comparison with the simple grouping that fails 10 of 10 Shopee groups.
- [x] 16 grouping tests in `test/grouping.spec.ts`.

Where: `src/grouping/engine.ts`, `src/scripts/print-grouping.ts`, `docs/GROUPING.md`.

## 2. Database structure (main effort)

- [x] Money as integers: sen for MYR, cents for USD.
- [x] Platform limits in one typed file, `src/domain/channel-rules.ts`, with the source of each value.
- [x] `AppConfig` table: markup and exchange rate are data.
- [x] Catalogue product, listing, variation in three clear tables.
- [x] Tier names on the listing, tier values on the variation. No repeated words.
- [x] `Variation.status` and `discontinuedAt`: delist without a delete.
- [x] Platform ids use two columns, not a map table: `Listing.platformListingId` and `Variation.platformSku`.
- [x] Order, order item and eSIM unit in three levels. The unit carries idempotency, delivery and refund.
- [x] Cost and exchange rate snapshots on the order and the item.
- [x] Unique keys for order, provider call, SKU, unit number and delivery.
- [x] Price history is not a table. See README 3.4 for the reason.
- [x] Indexes for the shop page, the webhook path, the retry worker and the report.
- [x] Diagram and walk-through in the README.
- [x] Notes on the design choices a reviewer may question.

Where: `prisma/schema.prisma`, README section 3.

## 3. Pricing

- [x] Cost in USD, sell in MYR.
- [x] Default price: cost x 1.5 at 1 USD = 4.00 MYR.
- [x] Markup and exchange rate configurable in `AppConfig` through `PATCH /api/admin/pricing`.
- [x] The pricing answer states that the listing prices are stale and gives the next two steps.
- [x] Admin override for one variation.
- [x] A price can differ between the three channels.
- [x] A price change on Shopee or Lazada answers with `pricePushRequired` and the push route.
- [x] A pricing change needs a rebuild, then a price push. The API answer says so.
- [x] A rebuild keeps an admin price.
- [x] The admin pushes a channel price list by hand with `POST /api/listings/:channel/price-push`.
- [~] That push calls no real platform endpoint. It is a stub.

## 4. Incoming orders

- [x] Website order endpoint.
- [x] Shopee intake: push route with signature check and item map.
- [x] Lazada intake: push route with signature check and item map.
- [x] One `order/create` call for each eSIM unit.
- [x] Quantity 3 buys 3 eSIMs.
- [x] Asynchronous result through webhook `eventType = 1`.
- [x] Success path: ICCID, LPA string, activation fields, delivery.
- [x] Failure path: failure code and unit `FAILED`.
- [x] Duplicate order protection.
- [x] Duplicate provider call protection.
- [x] Duplicate webhook protection from the eSIM unit state, not from an event table.
- [x] Signature check. A wrong signature gets HTTP 401.
- [x] Webhook answers `{"code":"0000","msg":"success"}`.
- [~] The delivery is a stub row. No email or chat.

## 5. Refunds

- [x] Refund before activation.
- [x] Refund after some days of use.
- [x] Partial refund: the other eSIMs stay active.
- [x] Buyer refund and provider credit are separate fields.
- [x] The provider credit can be 0.
- [x] The admin records the provider credit.
- [x] A refunded eSIM cannot be delivered again.
- [x] A refunded eSIM is hidden in the order view.
- [x] A second refund for the same eSIM is refused.
- [~] A marketplace refund callback must map its body to `POST /api/refunds`. There is no separate Shopee or Lazada refund route.

## 6. Profit for each order

- [x] Revenue minus provider cost minus buyer refunds plus provider credits.
- [x] Revenue source is named: Shopee escrow, Lazada finance, or website checkout.
- [x] Provider cost uses the USD cost and the exchange rate on the order.
- [x] Each number in the API answer carries its source.
- [x] The exchange rate is stored, so an old report does not change.

## 7. Reporting

- [x] One report: profit by day, channel and country.
- [x] README explains why I chose it.

## Deliverables

- [x] README: framework, database and library reasons.
- [x] README: schema diagram, table walk-through and design reasons.
- [x] README: grouping method, result and limit proof.
- [x] README: start steps from a clean machine.
- [x] README: test steps and test coverage.
- [x] README: assumptions, thin parts and next steps.
- [x] Seed data: 570 products, 55 listings, 1710 variations, demo platform ids, one demo order.

## Quality checks

- [x] `npm run typecheck` passes.
- [x] `npm run build` passes.
- [x] `npm test` passes: 26 tests in 3 files.
- [x] `npm run grouping` prints PASS for all three channels.
- [x] Money uses integers, not floats.
- [x] Two-table writes use a transaction.
- [x] Every listing rule is checked by a test, not only by the script.

## Known gaps

- [ ] No authentication on the admin routes.
- [ ] No real Shopee, Lazada or provider HTTP calls.
- [ ] No scheduler. The catalogue sync, the price push and a unit retry are manual commands.
- [ ] No reconciliation with the provider order list.
- [ ] No UI.
