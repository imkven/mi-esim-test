# eSIM order manager

A backend for travel eSIM resale on three channels: our website, Shopee MY and Lazada MY.

This repository is an answer to the take-home assignment in `pack/README.md`.
It is not a complete code base.

To print the listing plan for the three channels, run `npm run grouping`.
To write the plan to files, run `npm run grouping:write`.
The result is in [`docs/GROUPING.md`](docs/GROUPING.md) and [`docs/grouping.json`](docs/grouping.json).

## 0. Repository map

| Path | Content |
|---|---|
| `src/grouping/engine.ts` | Cuts the grid into legal blocks. Section 4.2 gives the rule. |
| `src/domain/channel-rules.ts` | Platform limits: SKUs, tiers, price ratio. |
| `prisma/schema.prisma` | Data model. Section 3 walks through it. |
| `src/listings/` | Build the listings, override a price, push a channel price list. |
| `src/orders/` | Intake, provider calls, webhook result, delivery, profit. |
| `src/refunds/` | Refund request and provider credit. |
| `src/webhooks/` | Provider events, Shopee and Lazada pushes. |
| `docs/GROUPING.md`, `docs/grouping.json` | Listing tables for the three channels. |
| `test/` | 26 tests: grouping, order flow, refund flow. |

No product is dropped. Each channel sells 570 of 570 products.

## 1. What the system does

- It imports the provider catalogue of 570 products.
- It groups the products into listings for each channel.
- It calculates the selling price in MYR from the provider cost in USD.
- It receives orders from the website, Shopee and Lazada.
- It buys one provider eSIM for each unit of each order.
- It receives the asynchronous provider result and delivers the eSIM.
- It records refunds, with two separate amounts: the buyer refund and the provider credit.
- It shows the profit of each order and a profit report.

## 2. Technology and reasons

| Technology | Reason |
|---|---|
| NestJS 10 | Modules keep the code in clear parts: orders, refunds, listings, webhooks. Dependency injection and the test module keep the tests short. |
| TypeScript | The Prisma types make a wrong field name a compile error. |
| Prisma ORM | The schema is the main design document. Typed queries and transactions. |
| SQLite | One file and no server, so a clean start needs two commands. No SQLite-only feature is used. PostgreSQL needs one line. |
| class-validator | The DTO classes reject bad input before a service runs. |
| Jest and Supertest | The flow tests call the real HTTP routes. |

Money is always an integer in the smallest unit: sen for MYR and cents for USD. This rule prevents rounding errors. SQLite has no exact decimal type.

## 3. Database structure

```mermaid
erDiagram
  ProviderProduct ||--o{ Variation : "supplies"
  Listing ||--o{ Variation : "holds"
  Variation ||--o{ OrderItem : "sold as"
  Order ||--o{ OrderItem : "has"
  OrderItem ||--o{ EsimUnit : "buys"
  EsimUnit ||--o| Delivery : "sent as"
  Refund ||--o{ EsimUnit : "refunds"
  Order ||--o{ Refund : "has"
```

### 3.1 The tables

| Model | What it holds | Why it is shaped this way |
|---|---|---|
| `AppConfig` | `markupPercent`, `fxUsdMyrE4` | One row. `PATCH /api/admin/pricing` changes it. The answer says that the listing prices are now stale. |
| `ProviderProduct` | One catalogue product, `netPriceUsdCents`, `dataTotalGb`, `highSpeedPerDayGb`, `unlimitedPerDay` | The provider product is the buy unit. The order needs its `productCode` and its cost. |
| `Listing` | One listing on one channel: `countryCode`, `planType`, `title`, `tier1Name`, `tier2Name`, `status`, `platformListingId` | The listing is the shop page unit. The two tier names belong to the listing, not to each variation. `platformListingId` is the Shopee or Lazada item id. |
| `Variation` | One SKU: `tier1Value`, `tier2Value`, `priceMyrCents`, `priceOverridden`, `status`, `platformSku` | A variation maps to exactly one provider product. A price is per listing, so each channel has its own price. `platformSku` is the Shopee model id or the Lazada sku id. |
| `Order` | Channel, `channelOrderNo`, `externalOrderNo`, status, `fxUsdMyrE4`, `escrowMyrCents`, `escrowSource` | The exchange rate stays on the order, so an old report never changes. The escrow amount is the revenue on a marketplace. |
| `OrderItem` | Variation, quantity, `unitPriceMyrCents`, `unitCostUsdCents` | The cost snapshot keeps the profit correct after a catalogue price change. |
| `EsimUnit` | One row for each eSIM we buy: `idempotencyKey`, ICCID, LPA string, provider status, `refundId` | **The unit is the aggregate.** One unit has one provider order, one idempotency key and one refund. An order with quantity 3 has three units. |
| `Delivery` | Stub delivery row for each unit, `revokedAt` | A refund revokes the delivery. A revoked row cannot send again. |
| `Refund` | `buyerAmountMyrCents`, `providerCreditUsdCents` (nullable, 0 allowed), status | The two amounts stay separate, because the buyer refund and the provider credit are different money. |

### 3.2 Why a double order cannot happen

The design follows one rule: **write the key before you act, and let the database refuse the second row.** Application code can forget a check. A unique constraint cannot.

| Boundary | What can arrive twice | The database rule | Remarks |
|---|---|---|---|
| Website order | The buyer presses pay twice, or the request is retried | `Order(channel, channelOrderNo)` unique | Returns the first order with `created: false`. Example key: `(WEBSITE, WEB-20251214083000-412)`, or the `clientOrderId` from the website. |
| Shopee or Lazada push | The platform sends the same order again | `Order(channel, externalOrderNo)` unique | Returns the first order. Example keys: `(SHOPEE, SHP-240601ABC)` and `(SHOPEE, 240601ABC)`. |
| One eSIM | A retry after a timeout | `EsimUnit.idempotencyKey` unique, and the key is stored before the call | Sends the same key again. Example key: `550e8400-e29b-41d4-a716-446655440000`. The provider sees `channelOrderNo` `SHP-240601ABC-1` for unit 1. |
| Provider webhook | The provider repeats event 1, 4 or 5 | `EsimUnit.status` final state, and `Delivery.unitId` unique | Answers `{"code":"0000","msg":"success"}` and does no work. Example: event 1 for the key `550e8400-...` arrives twice, and one delivery row stays. |
| Refund | Two admins refund the same eSIM | `EsimUnit.refundId` holds one value | Answers HTTP 409 Conflict. Example: unit 12 already belongs to refund 4. |
| Listing build | The build runs two times | `Variation(listingId, tier1Value, tier2Value)` unique, and `(listingId, providerProductId)` unique | Updates the same variation in place. Example: listing 13 holds `1GB / 3 Days` one time. |

`channelOrderNo` is **our** order number, not the marketplace number. The prefix names the channel: `WEB-`, `SHP-` or `LZD-`. The marketplace number is `externalOrderNo`: the Shopee `order_sn` or the Lazada `order_id`. The provider sends `channelOrderNo` back, so support can find the order from either side.

#### The order path

1. `placeOrder` writes the order and one `EsimUnit` for each eSIM in one transaction. `quantity: 3` gives three units.
2. The transaction commits. The provider calls start after the commit.
3. Each call sends `EsimUnit.idempotencyKey`. A timeout keeps the unit `PENDING`, and the retry sends the same key.
4. The webhook finds the unit by that key. A unit in a final state ignores the event.

A double order needs two different `channelOrderNo` values. A double eSIM needs two different units. A retry can create neither.

#### What the database does not cover, and the code does

- **Refund:** one column cannot say "no second refund", so the service reads `refundId` and answers 409. A unique index on `EsimUnit.orderItemId` would be wrong, because one item can hold several eSIMs.
- **Race on the order insert:** two requests at the same moment both miss the read, then the unique constraint rejects one. The answer is 409, and a retry returns the first order. The database never holds two orders for one key.
- **Provider call:** it is safe only because the key is stored before the call. If a call could start before the commit, a crash would lose the key and a retry would buy a second eSIM.

### 3.3 Indexes and why they exist

| Index | Use |
|---|---|
| `ProviderProduct(countryCodes, planType)` | The grouping engine reads one destination and plan type at a time. |
| `Listing(channel, countryCode)` | The shop page and the listing tables read one channel. |
| `Variation(listingId, priceMyrCents)` | The shop page sorts the variations by price. |
| `Order(placedAt)` and `Order(channel, placedAt)` | The profit report filters by date and channel. |
| `EsimUnit(status)` | A retry worker finds the units that are still `PENDING`. |
| `EsimUnit(iccid)` and `EsimUnit(providerOrderNo)` | A provider webhook finds its unit by ICCID or by provider order number. |
| `Refund(orderId)` | The order view loads the refunds of one order. |

## 4. Listing grouping (requirement 1)

The full tables are in [`docs/GROUPING.md`](docs/GROUPING.md). The same data in machine-readable form is in [`docs/grouping.json`](docs/grouping.json).

### 4.1 The grid model

1. Group the catalogue by country and plan type. There are 10 groups: 5 destinations × 2 plan types.
2. Put the data value on tier 1: `1GB`, `3GB`, `Unlimited`, `100GB`.
3. Put the day value on tier 2: `1`, `2`, … `30`.
4. Draw a grid. One cell is one provider product.
5. A listing is a block of the grid: a data range and a day range.

A block is legal when:
- every cell in it exists,
- the SKU count is not above the channel cap,
- the price ratio (highest ÷ lowest) is not above the channel cap.

The grid is small: 30 days × 4 tiers at most for day passes, 6 days × 7 tiers for data plans.

### 4.2 How the engine chooses the cut

The engine uses four steps. It does not search, and it does not compare plans.

1. Cut the data values into bands that fit one day. The engine uses the dearest day, because that day has the widest price range. A cut that holds on the dearest day also holds on the cheaper days.
2. Start a listing at the first day of the band.
3. Add the next day while the block stays legal: SKU count within the cap, price ratio within the cap, every cell present.
4. When the next day would break a rule, close the listing and start the next one after it.

One case needs a second pass. A band can pass on one day and fail on another, because the price of an expensive variation grows faster than the price of a cheap one. If one single day is over the cap, the engine cuts the band again at that day and repeats step 2.

Effect:

- Every listing is legal. `checkPlans()` proves it, and the tests assert it.
- Every product is in exactly one variation. `checkPlans()` proves it.
- The number of listings is not the smallest possible. An exhaustive search gives 34 listings for Shopee and 38 for the window rule. The window rule wins, because an operator can read it and any person can check one listing by hand.

### 4.3 Result

The full tables for each channel and destination are in [**`docs/GROUPING.md`**](docs/GROUPING.md).
The same data as JSON: [`docs/grouping.json`](docs/grouping.json).

### 4.4 Why the simple grouping is not possible

The simple grouping is one listing for each country and plan type: 10 listings.
It breaks a rule in **10 of 10 groups** on Shopee.

| Group | SKUs | Price ratio | Shopee result |
|---|---|---|---|
| China daily | 60 | 79.8x | fails the 50 SKU cap and the 7x cap |
| China data | 42 | 31.5x | fails the 7x cap |
| Hong Kong & Macau daily | 120 | 55.4x | fails the 50 SKU cap and the 7x cap |
| other daily groups | 60 | 67–79x | fail the 50 SKU cap and the 7x cap |
| other data groups | 42 | 20–33x | fail the 7x cap |

The 7x cap is the hard limit. One short day pass costs 79x less than one long day pass.

### 4.5 China on Shopee, as the engine plans it

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| China Daily 1GB-Unlimited/Day / 1-2 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2 | 8 | 6.60 - 38.04 | 5.76x |
| China Daily 1GB-Unlimited/Day / 3-5 Days | 1GB, 2GB, 3GB, Unlimited | 3, 4, 5 | 12 | 14.88 - 91.44 | 6.15x |
| China Daily 1GB-Unlimited/Day / 6-9 Days | 1GB, 2GB, 3GB, Unlimited | 6, 7, 8, 9 | 16 | 24.72 - 157.92 | 6.39x |
| China Daily 1GB-Unlimited/Day / 10-15 Days | 1GB, 2GB, 3GB, Unlimited | 10, 12, 15 | 12 | 39.72 - 263.28 | 6.63x |
| China Daily 1GB-Unlimited/Day / 20-30 Days | 1GB, 2GB, 3GB, Unlimited | 20, 25, 30 | 12 | 76.80 - 526.56 | 6.86x |
| China Data Plan 1GB-10GB / 3-10 Days | 1GB, 3GB, 5GB, 10GB | 3, 5, 7, 10 | 16 | 7.32 - 50.40 | 6.89x |
| China Data Plan 1GB-10GB / 15-30 Days | 1GB, 3GB, 5GB, 10GB | 15, 30 | 8 | 13.20 - 56.28 | 4.26x |
| China Data Plan 20GB-50GB / 3-30 Days | 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 18 | 80.40 - 230.40 | 2.87x |

Each row keeps the 50 SKU cap and the 7x price cap. The data plans need three listings, because a 20GB plan costs more than 7 times a 1GB plan on the same day.

### 4.6 Why Shopee needs 38 listings and Lazada needs 11

- Lazada has no price limit, so the only limit is 60 SKUs. China daily fits in one listing with 60 variations.
- Shopee has a 50 SKU limit and a 7x price limit. The price limit is the stronger of the two. A long day range with all data tiers crosses 7x, so the engine splits the day range.
- The website has no limits, so it shows 2 listings for each destination: one for the day passes and one for the data plans.

### 4.7 Decisions and limits of the model

1. A listing holds one country and one plan type.
2. Data values in a listing are a contiguous price range (`1GB-3GB`). A jump such as `1GB, 3GB` is not used.
3. Day values are a contiguous range of the day list (`12, 15, 20, 25, 30`). The title shows `12-30 Days` and the table lists every day.
4. The engine does not search for the minimum number of listings. It keeps a rule that is easy to read. Fewer listings are easier to manage, but a rule that an operator cannot follow costs more.
5. The rules are in `src/domain/channel-rules.ts`. A platform limit is a fact of the platform API, like a base URL, so it lives in code with a type, not in a table.
6. If a platform changes a limit, change one value in that file and run `npm run listings:build`.
7. If a platform adds a rule (for example "maximum 3 images for each variation"), add a field to `ChannelRule` and a check in `isLegal`.

## 5. Pricing

- The provider cost is `netPrice` in USD.
- The default price is cost × 1.5 at 1 USD = 4.00 MYR.
- Both values are in `AppConfig`. Environment variables are the fallback.
- `PATCH /api/variations/:id/price` overrides one variation and names the push route.
- An override answers with `pricePushRequired: true` and the push route.
- `POST /api/listings/CHANNEL/price-push` sends the current price list of one channel.
  It is a stub: it counts the published variations and skips the rest.

Example: cost USD 10.00 → 1000 cents → 1000 × 1.5 × 4 = 6000 sen = MYR 60.00.

### 5.1 How a price changes: build the listings, then push

The stored listing price and the checkout price are two different numbers.

| Path | Price used |
|---|---|
| Shop page (`GET /api/listings`) | `Variation.priceMyrCents`, written by the last build |
| New order, price not overridden | Provider cost x the current `AppConfig` values |
| New order, price overridden | `Variation.priceMyrCents`, the admin value |

So a change of the markup or of the exchange rate starts a sequence:

1. `PATCH /api/admin/pricing` changes `AppConfig`. The answer sets
   `listingPricesStale: true` and gives the next two steps. No shop price
   changes yet.
2. `npm run listings:build` writes the new price on every variation that has no
   admin override.
3. `POST /api/listings/SHOPEE/price-push` and
   `POST /api/listings/LAZADA/price-push` send the channel price lists. The stub
   counts the published variations.

Until step 2 finishes, the shop page shows the previous price while the
checkout uses the new rate. This is the known gap of the simple design. The
answer of step 1 warns the admin for this reason. The seed makes both numbers
agree, so a fresh database has no gap.

A rebuild never overwrites an admin override. The override price stays, so the
marketplace keeps the price that support agreed with the buyer.

`PATCH /api/admin/pricing` answers like this:

```json
{
  "config": { "markupPercent": 200, "fxUsdMyrE4": 40000 },
  "previous": { "markupPercent": 150, "fxUsdMyrE4": 40000 },
  "listingPricesStale": true,
  "affectedVariations": 1710,
  "message": "The default price changed. The listings still show the previous price. Run the listings build, then push the prices to Shopee and Lazada.",
  "nextSteps": [
    { "step": 1, "action": "npm run listings:build", "what": "write the new price on every variation" },
    { "step": 2, "action": "POST /api/listings/SHOPEE/price-push", "what": "send the Shopee prices" },
    { "step": 3, "action": "POST /api/listings/LAZADA/price-push", "what": "send the Lazada prices" }
  ]
}
```

Each order keeps `Order.fxUsdMyrE4`, and each item keeps its price. A later
change never rewrites an old profit.

## 6. Orders and idempotency

| Channel | Method | Route |
|---|---|---|
| Our website | Direct API call | `POST /api/orders` |
| Shopee | Webhook push | `POST /webhooks/shopee` |
| Lazada | Webhook push | `POST /webhooks/lazada` |

The order flow:

1. Read the variation and the price.
2. Write the order, the order items and one unit for each eSIM in one transaction.
3. Commit the transaction.
4. Call `order/create` one time for each unit.
5. Store the provider order number and set the unit to `REQUESTED`.
6. Wait for webhook `eventType = 1`.
7. On success, store the ICCID, the LPA string and the activation fields. Deliver the eSIM.
8. On failure, set the unit to `FAILED` and store the failure code.

Idempotency:
- A repeated website order returns the same order with `created: false`.
- A unit holds its `idempotencyKey` before the provider call. A retry sends the same key.
- A timeout keeps the unit `PENDING`, so the retry cannot buy a second eSIM.
- A duplicate webhook gets `{"code":"0000","msg":"success"}` and does no work. The eSIM unit holds the state, so no event table is needed.
- If our handler fails, the answer is `503` and the provider sends the event again. A unit that is `ISSUED` without a delivery is delivered on that retry.
- A unit in a final state ignores a new event.

Webhook signature: remove `sign`, flatten with dot paths, join key and value, sort, then `md5(secret + joined + secret)`.
Array rule: the index goes into the path (`data.data.0.iccid`). The provider documents no rule, so this README states ours.

## 7. Refunds

The provider has no refund API. An admin sends the request to provider support by hand.

| Step | Route | Effect |
|---|---|---|
| Record the request | `POST /api/refunds` | Stores `buyerAmountMyrCents`. Sets the units to `REFUND_PENDING`. Revokes the delivery. |
| Record the credit | `PATCH /api/refunds/:id/provider-credit` | Stores `providerCreditUsdCents` (0 allowed). Sets the units to `REFUNDED`. |

The three cases work on every channel:
1. Before activation (`providerStatus = NOTACTIVE`).
2. After some days of use. The credit can be lower than the cost, or 0.
3. Partial refund of a subset of units. The other units stay active.

A refunded eSIM is blocked three times: `deliverUnit` refuses it, the delivery row is revoked, and the order API returns `null` for the ICCID and the install string.

## 8. Profit

`GET /api/orders/:id/profit`

```
profit = revenue - provider cost - buyer refunds + provider credits
```

| Number | Source |
|---|---|
| Revenue | Shopee escrow amount, Lazada finance total, or the website checkout total. `escrowSource` names it. |
| Provider cost | `OrderItem.unitCostUsdCents` × `Order.fxUsdMyrE4` for each bought unit. |
| Buyer refunds | Sum of `Refund.buyerAmountMyrCents`. |
| Provider credits | Sum of `Refund.providerCreditUsdCents` × the order exchange rate. |

Report: `GET /api/reports/profit` gives profit by day, channel and country. It answers two weekly questions: which channel earns money, and which destination earns money.

## 9. API summary

| Method | Route | Purpose |
|---|---|---|
| GET | `/health` | Liveness check |
| GET | `/api/listings?channel=SHOPEE` | Listings and variations of one channel |
| PATCH | `/api/admin/pricing` | Change the markup or the exchange rate |
| PATCH | `/api/variations/:id/price` | Admin price override |
| POST | `/api/listings/:channel/price-push` | Push the price list of one channel |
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

| Command | Purpose | Use it when | Reads | Writes |
|---|---|---|---|---|
| `npm run db:push` | Create the tables, no migration history | First start, or after a schema change | `prisma/schema.prisma`, `.env` | The database file |
| `npm run db:migrate` | Create a migration and apply it | You want a migration history | `prisma/schema.prisma`, `.env` | `prisma/migrations/`, the database |
| `npm run seed` | Fill a clean database | First start | `data/provider-products.json`, `prisma/seed.ts` | `AppConfig`, `ProviderProduct`, `Listing`, `Variation`, one demo order |
| `npm run start` | Start the API | You want to call the API | The database, `.env` | HTTP answers and `Delivery` rows at run time |
| `npm run dev` | Start with watch mode | You change the code | The database, `.env` | Same as `start` |
| `npm run catalogue:sync` | Import the provider catalogue | The provider changes a product or a price | `data/provider-products.json` | `ProviderProduct` |
| `npm run listings:build` | Build the listings and the variations | A channel rule, the markup, the FX rate or the catalogue changes | `ProviderProduct`, `AppConfig`, the rules in `src/domain/channel-rules.ts` | `Listing`, `Variation`. It deletes the listings that no order uses. |
| `npm run grouping` | Print the grouping tables | You want to read the plan | `data/provider-products.json`, `src/domain/channel-rules.ts` | The screen |
| `npm run grouping:write` | Write the grouping files | You changed the engine or the catalogue | Same as `grouping` | `docs/GROUPING.md`, `docs/grouping.json` |
| `npm test` | Run the 26 tests | Before you send the work | `data/provider-products.json`, `prisma/schema.prisma` | `prisma/test.db` |
| `npm run typecheck` | Type check, no output files | Before a commit | `src/`, `test/`, `prisma/` | Nothing, only the screen |
| `npm run build` | Compile the code | You want a compiled build | `src/` | `dist/` |
| `npm run db:studio` | Open the database browser | You want to look at the rows | The database | Nothing |

To try the flow by hand:

```bash
curl -s "localhost:3000/api/listings?channel=SHOPEE" | head -40

curl -s -X POST localhost:3000/api/orders \
  -H 'content-type: application/json' \
  -d '{"clientOrderId":"WEB-1","buyerEmail":"a@b.com","items":[{"variationId":1,"quantity":1}]}'

curl -s localhost:3000/api/orders/1/profit
```

The provider webhook needs a valid signature. `test/helpers.ts` shows how to build one.

### If the seed stops with "disk I/O error"

SQLite can fail inside a cloud-synced folder. macOS iCloud can sync `Documents` and `Desktop`.
Two fixes:

- Move the project to a local folder, for example `~/dev/mi-esim-test`.
- Or set an absolute path outside the synced folder in `.env`:

```bash
DATABASE_URL="file:/Users/you/.esim-data/dev.db"
```

Run `npm run db:push` and `npm run seed` again.

The seed writes demo platform ids: `Listing.platformListingId = ITEM-<id>` and
`Variation.platformSku = SKU-<id>`. A real system gets these ids from Shopee or
Lazada when it publishes the listing. With the demo ids you can call the
marketplace webhook by hand:

```bash
curl -s -X POST localhost:3000/webhooks/shopee -H 'content-type: application/json' \
  -d '{"order_sn":"SN-1","escrow_amount":50,"item_list":[{"item_id":"ITEM-13","model_id":"SKU-603","model_quantity_purchased":1}]}'
```

## 11. Tests

```bash
npm test
```

The suite has 26 tests in 3 files. Jest uses a separate database file, `prisma/test.db`. The global setup creates it with `prisma db push`.

### Grouping: `test/grouping.spec.ts` (16 tests)

1. The catalogue has 570 products, 5 destinations and 2 plan types.
2. Each channel covers all 570 products exactly once.
3. Each Shopee listing stays inside 50 SKUs and 7x.
4. Each Lazada listing stays inside 60 SKUs.
5. The website has one listing for each country and plan type.
6. Shopee needs more listings than Lazada.
7. The simple grouping breaks the Shopee rules in 10 of 10 groups.
8. Listing titles are unique inside a channel.
9. Each variation maps to a different provider product.
10. The China data plan bands match the published bands.
11. A grid splits when the SKU cap is smaller than the grid.
12. A grid splits when the price ratio is too wide.
13. A wider ratio cap gives fewer listings.
14. A single product stays one listing.
15. The rule check reports no issue for every channel.
16. The average SKU count and the coverage count are consistent.

### Order flow: `test/order.e2e-spec.ts` (5 tests)

1. The order buys one eSIM for each unit. A repeated order returns the same order and buys nothing.
2. The success webhook issues and delivers the eSIM.
3. A duplicate webhook does no work and sends one delivery.
4. A failed issue webhook sets the unit to `FAILED`.
5. A wrong signature gets HTTP 401.

### Refund flow: `test/refund.e2e-spec.ts` (5 tests)

1. Refund before activation keeps the other eSIMs active and hides the install string.
2. Refund after use with a provider credit of 0 is accepted.
3. The profit view keeps the buyer amount and the provider credit separate.
4. A second refund for the same eSIM gets HTTP 409.
5. A refund of every eSIM sets the order to `REFUNDED` and revokes every delivery.

## 12. Assumptions

1. The pack JSON has no `cardType` field, so the code does not invent one. When a flow needs the card family (usage or terminate), read it from `POST /eSIMApi/v2/products/detail` and store it then.
2. The pack JSON has no `periodType`, `limitSpeed` or `mccList`. All 570 products use `AUTO_ACTIVATE`, so no start date is needed.
3. A Hong Kong or Macau day pass with `100GB` in the code means 100GB for each day, then reduced speed. It is not a true unlimited plan.
4. The website has no channel escrow, so its revenue is the checkout total.
5. The provider cost and the exchange rate are snapshots on the order.
6. The grouping uses contiguous ranges of the data list and of the day list.
7. Shopee and Lazada push bodies are stubs. The live system must call the order detail and finance endpoints.
8. The provider webhook answers `0000` when it cannot find the order, and `503` when our handler fails. The `503` makes the provider retry, and the unit state makes the retry safe. No event table is kept.
9. Delivery is a stub row. Email and chat are out of scope.

## 13. Scope

| Requirement | State |
|---|---|
| 2. Pricing | Works. The platform push is a manual request with a stub client. |
| 3. Orders | Works. The Shopee and Lazada routes accept a push body with the order lines. No live partner client. |
| 4. Refunds | Works. A marketplace refund callback must map its body to `POST /api/refunds` with `source = SHOPEE` or `LAZADA`. |
| 5. Profit | Works from stored amounts. A live escrow and finance import is not included. |
| 6. Report | One report, profit by day, channel and country. |

## 14. Next steps

1. Add a real Shopee and Lazada client: order detail, escrow, finance, price update.
2. Add authentication and roles for the admin routes.
3. Add a queue and a scheduler for the catalogue sync and the unit retry.
4. Reconcile open units with `order/orders` and `order/list` to catch a missed webhook.
5. Add a read-only rules page for the admin, so a support agent can see the caps that a channel applies.
6. Add a contract test for the provider client against a recorded HTTP server.
