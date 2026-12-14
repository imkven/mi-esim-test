# eSIM order manager

A backend for travel eSIM resale on three channels: our website, Shopee MY and Lazada MY.

This repository is the answer to the take-home assignment in `pack/README.md`.

## 1. What the system does

- It imports the provider catalogue of 570 products.
- It groups the products into listings for each channel.
- It calculates the selling price in MYR from the provider cost in USD.
- It receives orders from the website, Shopee and Lazada.
- It buys one provider eSIM for each unit of each order.
- It receives the asynchronous result of the provider and delivers the eSIM.
- It records refunds, with two separate amounts: the buyer refund and the provider credit.
- It shows the profit of each order and a profit report.

## 2. Technology and reasons

| Technology | Reason |
|---|---|
| NestJS 10 | The modules keep the code in clear parts: orders, refunds, listings, webhooks. NestJS also gives dependency injection, validation and a test module. The reviewer can find a function quickly. |
| TypeScript | The schema types come from Prisma. A wrong field name is a compile error. |
| Prisma ORM | The assignment requires it. Prisma gives a clear schema, typed queries and a transaction API. |
| SQLite | One file. No server. The reviewer starts the project with two commands. The schema uses no SQLite-only feature, so you can move to PostgreSQL with one line. |
| class-validator | The DTO classes reject bad input before the service runs. |
| Jest and Supertest | The tests call the real HTTP routes. They must not use a mock of the controller. |

Money is an integer in the smallest unit: sen for MYR and cents for USD.
This rule prevents rounding errors.
SQLite has no exact decimal type.

## 3. Database structure

See `prisma/schema.prisma`.

| Model | What it holds | Why it is shaped this way |
|---|---|---|
| `AppConfig` | `markupPercent`, `fxUsdMyrE4` | One row. An admin changes the markup and the exchange rate without a deploy. |
| `ProviderProduct` | One catalogue product, `netPriceUsdCents`, `dataTotalGb`, `highSpeedPerDayGb`, `unlimitedPerDay` | The provider product is the buy unit. The order flow needs its `productCode` and its cost. |
| `Listing` | One listing on one channel: title, country, plan type | The listing is the shop page unit. The limits apply to the listing. |
| `Variation` | One SKU: tier values, day value, `priceMyrCents`, `priceOverridden` | A variation maps to exactly one provider product. A price can change on one channel only. |
| `PlatformVariationMap` | Shopee item/model id or Lazada sku id to variation | The marketplaces send their own ids, not ours. |
| `Order` | Channel, `channelOrderNo`, status, `fxUsdMyrE4`, `escrowMyrCents`, `escrowSource` | The exchange rate stays on the order, so a report is stable. The escrow amount is the revenue on a marketplace. |
| `OrderItem` | One order line: variation, quantity, price, cost snapshot | The cost snapshot keeps the profit correct after a price change. |
| `EsimUnit` | One row per eSIM we buy: `idempotencyKey`, ICCID, LPA string, provider status, refund link | **This is the most important row.** One unit has one provider order, one idempotency key and one refund. An order can have many units. |
| `Delivery` | Stub delivery record per unit, `revokedAt` | A refund revokes the delivery. A revoked delivery cannot send again. |
| `ProviderCall` | The provider create calls, unique `idempotencyKey` | The stub provider uses it. The real provider uses the same key. The table shows that a retry never buys a second eSIM. |
| `ProviderWebhookEvent` | Every webhook body, unique `eventKey`, `signatureValid` | The unique key is the idempotency lock for webhooks. The row also helps support and debugging. |
| `Refund` | `buyerAmountMyrCents`, `providerCreditUsdCents`, status | The two amounts stay separate, as the assignment requires. |
| `ChannelSyncJob` | Outbox for Shopee and Lazada price pushes | A platform push can fail. The job stays until the push succeeds. |

### Key rules in the schema

1. `EsimUnit.idempotencyKey` is unique. The key goes to the provider before the retry.
2. `Order` has a unique `(channel, channelOrderNo)`. A repeated order from one channel is one order.
3. `ProviderWebhookEvent.eventKey` is unique. A repeated webhook does no work.
4. `EsimUnit.refundId` is one value. A second refund for the same eSIM gets HTTP 409.
5. `Variation.priceMyrCents` belongs to one listing, so one variation has one price for each channel.

## 4. Listing grouping

The full tables are in `docs/GROUPING.md`.
Run `npm run grouping` to print them. Run `npm run grouping:write` to write the file again.

### Limits

| Limit | Shopee MY | Lazada MY | Our website |
|---|---|---|---|
| Tiers | 2 | 2 | no limit |
| SKUs for each listing | 50 | 60 | no limit |
| Price range for each listing (high / low) | 7x | no limit | no limit |

### Method

1. Group the products by country and plan type.
2. Put the data value on tier 1. Examples: `1GB`, `10GB`, `Unlimited`.
3. Put the day value on tier 2. Example: `7 Days`.
4. Start with the full grid for one country and one plan type.
5. Split the grid on the longer side while it breaks the SKU limit.
6. Split the grid on the day range while the price ratio breaks the limit.
7. Merge two neighbour grids again while all limits stay true.
8. Keep all tiers in each listing, so the buyer sees every data option for a trip length.

### Result

| Channel | Listings | Variations | Limits check |
|---|---|---|---|
| Our website | 10 | 570 | PASS |
| Shopee MY | 40 | 570 | PASS |
| Lazada MY | 11 | 570 | PASS |

Every provider product appears in exactly one variation of each channel.
The system drops no product.

### Example: China on Shopee

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| China Daily 1GB-Unlimited/Day / 1-2 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2 | 8 | 6.60 - 38.04 | 5.76x |
| China Daily 1GB-Unlimited/Day / 5-8 Days | 1GB, 2GB, 3GB, Unlimited | 5, 6, 7, 8 | 16 | 21.12 - 140.40 | 6.65x |
| China Data Plan 1GB-10GB / 3-10 Days | 1GB, 3GB, 5GB, 10GB | 3, 5, 7, 10 | 16 | 7.32 - 50.40 | 6.89x |
| China Data Plan 20GB-50GB / 3-30 Days | 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 18 | 80.40 - 230.40 | 2.87x |

### Why Shopee needs many more listings

The 7x price limit is the hard limit.
One long day pass costs 79x more than one short day pass.
Example: China Unlimited for 1 day is MYR 20.52. China Unlimited for 30 days is MYR 526.56.
A day window must therefore stay short if the listing keeps all data tiers.
Lazada has no price limit, so China needs one listing with 60 SKUs.
The website has no limit, so each country and plan type is one listing.

## 5. Pricing

- The provider cost is `netPrice` in USD.
- The default price is cost x 1.5 at 1 USD = 4.00 MYR.
- Both values are in `AppConfig`. Environment variables are the fallback.
- `PATCH /api/variations/:id/price` overrides the price for one variation.
- An override on Shopee or Lazada writes a `ChannelSyncJob`.
- `POST /api/jobs/price-push` is the worker stub. It marks each job `DONE`.
  In the real system a scheduler runs it and calls the platform price endpoint.

Example: cost USD 10.00 -> 1000 cents -> 1000 x 1.5 x 4 = 6000 sen = MYR 60.00.

## 6. Orders and idempotency

### Intake

| Channel | Method | Route |
|---|---|---|
| Our website | Direct API call | `POST /api/orders` |
| Shopee | Webhook push | `POST /webhooks/shopee` |
| Lazada | Webhook push | `POST /webhooks/lazada` |

Shopee and Lazada push the order.
The live Shopee flow sends an order notification. We then call the order detail endpoint.
The live Lazada flow works in the same way with `/order/get`.
This repository has no partner credentials, so the push body carries the order lines.
The code map step and the order flow are real.

### The order flow

1. Read the variation and the price.
2. Write the order, the order items and one unit for each eSIM in one transaction.
3. Commit the transaction.
4. Call `order/create` one time for each unit.
5. Store the provider order number and set the unit to `REQUESTED`.
6. Wait for webhook `eventType = 1`.
7. On success, store the ICCID, the LPA string and the activation fields.
8. Deliver the eSIM. The delivery is a stub row with the LPA string.
9. On failure, set the unit to `FAILED` and store the failure code.

### Idempotency

- The website sends `clientOrderId`. A repeat returns the same order with `created: false`.
- A unit row holds the `idempotencyKey` before the provider call. A retry sends the same key.
- A timeout keeps the unit in `PENDING`. The retry uses the same key, so no second eSIM.
- The provider webhook key is unique in the database. A repeat gets `{"code":"0000","msg":"success"}` and no work.
- A unit in a final state (`ISSUED`, `FAILED`, `REFUND_PENDING`, `REFUNDED`) ignores a new event.

### Webhook signature

1. Remove `sign`.
2. Flatten the body with dot paths.
3. Join key and value. Skip empty values.
4. Sort the strings ascending.
5. `md5(secret + joined + secret)`.

Array rule: the array index goes into the path, for example `data.data.0.iccid`.
The provider documents no array rule.
The index keeps every key unique.
The sort order is then stable and a second array element never hides the first.

## 7. Refunds

The provider has no refund API.
An admin sends the request to provider support by hand.
The system records the decision and the credit.

| Step | Route | Effect |
|---|---|---|
| 1. Record the request | `POST /api/refunds` | Stores `buyerAmountMyrCents`. Sets each unit to `REFUND_PENDING`. Revokes the delivery. |
| 2. Record the provider credit | `PATCH /api/refunds/:id/provider-credit` | Stores `providerCreditUsdCents` (can be 0). Sets each unit to `REFUNDED`. |

The three required cases work on every channel:

1. Refund before activation: the unit has `providerStatus = NOTACTIVE`.
2. Refund after some days of use: the unit has `providerStatus = INUSE` or `USED`.
   The provider credit can be less than the cost, or 0.
3. Partial refund: the request names a subset of the units.
   The other units stay `ISSUED` and stay delivered.

A refunded eSIM is blocked in three places:

1. `deliverUnit` stops when `refundId` is not null.
2. The delivery row gets `revokedAt`.
3. The order API returns `null` for the ICCID and the install string.

## 8. Profit and report

`GET /api/orders/:id/profit` returns each number with its source.

```
profit = revenue - provider cost - buyer refunds + provider credits
```

| Number | Source |
|---|---|
| Revenue | Shopee escrow amount, Lazada finance total, or the website checkout total. The field `escrowSource` names the source. |
| Provider cost | `OrderItem.unitCostUsdCents` x `Order.fxUsdMyrE4` for each bought unit. |
| Buyer refunds | Sum of `Refund.buyerAmountMyrCents`. |
| Provider credits | Sum of `Refund.providerCreditUsdCents` x the order exchange rate. |

The chosen report is `GET /api/reports/profit`: profit by day, channel and country.
Reason: it answers two weekly questions. Which channel earns money? Which destination earns money?
The report splits the channel revenue across the items by subtotal.

## 9. API summary

| Method | Route | Purpose |
|---|---|---|
| GET | `/health` | Liveness check |
| GET | `/api/listings?channel=SHOPEE` | Listings and variations of one channel |
| PATCH | `/api/variations/:id/price` | Admin price override |
| POST | `/api/jobs/price-push` | Price push worker stub |
| POST | `/api/orders` | Website order |
| GET | `/api/orders/:id` | Order, items, units, refunds |
| GET | `/api/orders/:id/profit` | Profit breakdown |
| POST | `/api/refunds` | Refund request |
| PATCH | `/api/refunds/:id/provider-credit` | Record the provider credit |
| GET | `/api/refunds` | List refunds |
| POST | `/webhooks/provider` | Provider events 1, 4 and 5 |
| POST | `/webhooks/shopee` | Shopee order push |
| POST | `/webhooks/lazada` | Lazada order push |
| GET | `/api/reports/profit?from=&to=` | Profit report |

## 10. Start the project on a clean machine

You need Node.js 20 or later.

```bash
cp .env.example .env
npm install
npm run db:push
npm run seed
npm run start
```

The API listens on port 3000.

To use a migration history instead of `db:push`:

```bash
npm run db:migrate
```

### Test the flow by hand

```bash
# Place a website order. Use a variation id from the seed data.
curl -s localhost:3000/api/listings?channel=WEBSITE | head -40

curl -s -X POST localhost:3000/api/orders \
  -H 'content-type: application/json' \
  -d '{"clientOrderId":"WEB-1","buyerEmail":"a@b.com","items":[{"variationId":1,"quantity":1}]}'

# Read the order and the profit.
curl -s localhost:3000/api/orders/1
curl -s localhost:3000/api/orders/1/profit
```

The provider webhook needs a valid signature.
`test/helpers.ts` shows how to build one.

### Other commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start with watch mode |
| `npm run catalogue:sync` | Import the provider catalogue again |
| `npm run listings:build` | Rebuild the listings of all channels |
| `npm run grouping` | Print the grouping tables |
| `npm run grouping:write` | Write `docs/GROUPING.md` |
| `npm run typecheck` | Type check without output |
| `npm run build` | Compile to `dist/` |

## 11. Tests

```bash
npm test
```

Jest uses a separate database file: `prisma/test.db`.
The global setup creates it with `prisma db push`.

The tests are the minimum set for the order and refund flows. They cover 10 cases.

`test/order.e2e-spec.ts`

1. The system buys one eSIM for each unit.
2. A repeated website order returns the same order and buys nothing again.
3. A provider webhook issues the eSIM and delivers it.
4. A duplicate provider webhook does no work. It sends one delivery only.
5. A failed issue webhook sets the unit to `FAILED`.
6. A webhook with a wrong signature gets HTTP 401.

`test/refund.e2e-spec.ts`

1. Refund before activation keeps the other eSIMs active and hides the install string.
2. Refund after use with a provider credit of 0 is accepted.
3. The profit view keeps the buyer amount and the provider credit separate.
4. A second refund for the same eSIM gets HTTP 409.
5. A refund of every eSIM sets the order to `REFUNDED` and revokes every delivery.

## 12. Assumptions

1. The pack JSON has no `cardType` field. The code reads the card family from `productCode` and takes the last known token.
2. The pack JSON has no `periodType`, `limitSpeed`, `mccList` or `startDate` need. All 570 products use `AUTO_ACTIVATE`.
3. The product code `...-unlimited` on a Hong Kong or Macau day pass means 100GB for each day, not a true unlimited plan. The code uses `highSpeedPerDayGb`.
4. The website has no channel escrow, so revenue is the checkout total.
5. The provider cost and the exchange rate are snapshots on the order. A later change does not change the old profit.
6. Nothing is dropped from the catalogue. The grouping covers 570 of 570 products on each channel.
7. Shopee and Lazada push bodies in this repository are stubs. The live system must call the order detail endpoint and the finance endpoint.
8. The provider webhook answers `0000` also when the handler fails. The event row keeps the error, so a replay is possible.
9. The delivery is a stub row. Email or chat is out of scope.

## 13. What I would do next

1. Add real Shopee and Lazada clients: order detail, escrow, finance, price update.
2. Add authentication and roles. The admin routes are open now.
3. Add a queue and a scheduler: catalogue sync, price push, unit retry, webhook replay.
4. Reconcile each open unit with `order/orders` and `order/list`, to catch a missed webhook.
5. Add a partial provider credit for each unit, not for each refund, if the provider answers unit by unit.
6. Add a small admin UI for the refund steps and the grouping preview.
7. Add a contract test for the provider client with a recorded HTTP server.
