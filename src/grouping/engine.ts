// This file turns the provider catalogue into listings.
//
// Model: each grid cell is one provider product. A listing is a block of the
// grid: a range of data values and a range of days.
//
// The rule, in four steps:
//   1. Group the products by country and plan type.
//   2. Cut the data values into bands that fit one day. We use the dearest
//      day, because it has the widest price range, so the cut holds for the
//      cheaper days too.
//   3. For each band, start a listing at the first day and add the next day
//      while the block stays legal.
//   4. When the next day would break a rule, close the listing and start the
//      next one after it. If one single day is still over the price ratio for
//      a band, cut the band again and repeat.
//
// A block is legal when it obeys the channel rules (SKU cap, price ratio cap,
// tier count) and every cell in it exists.
//
// The grouping does not claim the fewest listings. It claims that every
// listing is legal and that every product is sold exactly once. checkPlans()
// verifies both claims.

import { COUNTRY_NAMES, countryKey, type Channel, type PlanType } from '../domain/constants';
import { CHANNEL_RULES, type ChannelRule } from '../domain/channel-rules';

export interface ProviderProductRow {
  productCode: string;
  productName: string;
  planType: string;
  countryCodes: string[];
  usagePeriodDays: number;
  validityPeriodDays: number;
  dataLimited: boolean;
  dataTotalGb: number | null;
  highSpeedPerDayGb: number | null;
  unlimitedPerDay: boolean;
  activeType: string;
  ruleDesc: string;
  netPriceUsdCents: number;
  lastModifiedAt: Date | null;
}

export interface ParsedCatalogueResponse {
  total: number;
  products: ProviderProductRow[];
}

export function parseCatalogue(json: unknown): ParsedCatalogueResponse {
  const body = json as { data?: { total?: number; list?: unknown[] } };
  const list = body.data?.list ?? [];

  const products = list.map((raw) => {
    const item = raw as Record<string, unknown>;
    const productCode = String(item.productCode);
    const dataLimited = item.dataLimited === 'Y';
    const highSpeed = typeof item.highSpeed === 'string' ? item.highSpeed : null;
    const highSpeedGb = highSpeed ? Number.parseInt(highSpeed, 10) : null;

    return {
      productCode,
      productName: String(item.productName),
      planType: String(item.productType),
      countryCodes: Array.isArray(item.countryCodeList) ? item.countryCodeList.map(String) : [],
      usagePeriodDays: Number(item.usagePeriod),
      validityPeriodDays: Number(item.validityPeriod),
      dataLimited,
      dataTotalGb: dataLimited && item.dataTotal !== undefined ? Number(item.dataTotal) : null,
      highSpeedPerDayGb: dataLimited ? null : highSpeedGb,
      unlimitedPerDay: !dataLimited && highSpeed === null,
      activeType: String(item.activeType ?? 'AUTO_ACTIVATE'),
      ruleDesc: String(item.ruleDesc ?? ''),
      netPriceUsdCents: Math.round(Number(item.netPrice) * 100),
      lastModifiedAt: item.lastModifiedTime ? new Date(String(item.lastModifiedTime)) : null,
    } satisfies ProviderProductRow;
  });

  return { total: body.data?.total ?? products.length, products };
}

// ---------------------------------------------------------------------------
// Planned output
// ---------------------------------------------------------------------------

export interface PlannedVariation {
  productCode: string;
  tier1Value: string;
  tier1Order: number;
  tier2Value: string;
  tier2Order: number;
  priceMyrCents: number;
}

export interface ListingPlan {
  channel: Channel;
  countryCode: string;
  planType: PlanType;
  title: string;
  tier1Name: string;
  tier2Name: string;
  days: number[];
  tierValues: string[];
  variations: PlannedVariation[];
  skus: number;
  minPriceMyrCents: number;
  maxPriceMyrCents: number;
  ratioX100: number | null;
}

export interface GroupingCheck {
  ok: boolean;
  issues: string[];
  totalListings: number;
  totalVariations: number;
  uniqueProducts: number;
  averageSkus: number;
  skuUtilization: number;
}

interface PricedCell {
  product: ProviderProductRow;
  priceMyrCents: number;
}

interface Tier {
  value: string;
  order: number;
}

interface Grid {
  days: number[];
  tiers: Tier[];
  cells: Array<Array<PricedCell | undefined>>;
}

// A band is a range of data values. Days are handled by the window.
interface Band {
  t0: number;
  t1: number;
}

// ---------------------------------------------------------------------------
// Grid build
// ---------------------------------------------------------------------------

function tierOf(product: ProviderProductRow): Tier {
  if (product.planType === 'DATA_PACK') {
    return { value: `${product.dataTotalGb}GB`, order: product.dataTotalGb ?? 0 };
  }
  if (product.unlimitedPerDay) {
    return { value: 'Unlimited', order: 1_000_000 };
  }
  return { value: `${product.highSpeedPerDayGb}GB`, order: product.highSpeedPerDayGb ?? 0 };
}

function priceOf(product: ProviderProductRow, markupPercent: number, fxUsdMyrE4: number): number {
  return Math.round((product.netPriceUsdCents * markupPercent * fxUsdMyrE4) / (100 * 10000));
}

function buildGrid(
  products: ProviderProductRow[],
  markupPercent: number,
  fxUsdMyrE4: number,
): Grid {
  const days = [...new Set(products.map((product) => product.usagePeriodDays))].sort((a, b) => a - b);

  const tierMap = new Map<string, Tier>();
  for (const product of products) {
    const tier = tierOf(product);
    tierMap.set(tier.value, tier);
  }
  const tiers = [...tierMap.values()].sort((a, b) => a.order - b.order);

  const cells: Array<Array<PricedCell | undefined>> = days.map(() => new Array(tiers.length));
  for (const product of products) {
    const dayIndex = days.indexOf(product.usagePeriodDays);
    const tierIndex = tiers.findIndex((tier) => tier.value === tierOf(product).value);
    cells[dayIndex][tierIndex] = {
      product,
      priceMyrCents: priceOf(product, markupPercent, fxUsdMyrE4),
    };
  }

  return { days, tiers, cells };
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

// Min and max price of a block. A missing cell makes the block illegal,
// because the provider cannot sell that combination.
function priceBounds(
  grid: Grid,
  d0: number,
  d1: number,
  t0: number,
  t1: number,
): { min: number; max: number; missing: number } {
  let min = Number.MAX_SAFE_INTEGER;
  let max = 0;
  let missing = 0;

  for (let d = d0; d <= d1; d += 1) {
    for (let t = t0; t <= t1; t += 1) {
      const cell = grid.cells[d]?.[t];
      if (!cell) {
        missing += 1;
        continue;
      }
      if (cell.priceMyrCents < min) min = cell.priceMyrCents;
      if (cell.priceMyrCents > max) max = cell.priceMyrCents;
    }
  }

  return { min, max, missing };
}

function isLegal(
  grid: Grid,
  d0: number,
  d1: number,
  band: Band,
  limit: ChannelRule,
): boolean {
  // The tier count is always two (Data and Days). limit.maxTiers therefore
  // does not limit the number of data values in one listing.
  const skus = (d1 - d0 + 1) * (band.t1 - band.t0 + 1);
  if (skus > limit.maxSkus) return false;

  const { min, max, missing } = priceBounds(grid, d0, d1, band.t0, band.t1);
  if (missing > 0) return false;
  if (limit.maxPriceRatioX100 === null) return true;
  if (min <= 0) return false;
  return max * 100 <= min * limit.maxPriceRatioX100;
}

// Cut a band of data values in two: the widest part that fits one day, then
// the rest. A band of one value always fits, so this always ends.
function splitBand(grid: Grid, dayIndex: number, band: Band, limit: ChannelRule): Band[] {
  let t1 = band.t0;
  while (t1 + 1 <= band.t1 && isLegal(grid, dayIndex, dayIndex, { t0: band.t0, t1: t1 + 1 }, limit)) {
    t1 += 1;
  }

  if (t1 === band.t1) return [band];

  return [
    { t0: band.t0, t1 },
    { t0: t1 + 1, t1: band.t1 },
  ];
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

function tierLabel(tiers: Tier[], planType: string): string {
  const suffix = planType === 'DAILY_PACK' ? '/Day' : '';
  if (tiers.length === 1) return `${tiers[0].value}${suffix}`;

  const first = tiers[0].value;
  const last = tiers[tiers.length - 1].value;
  return `${first}-${last}${suffix}`;
}

function daysLabel(days: number[]): string {
  if (days.length === 1) return days[0] === 1 ? '1 Day' : `${days[0]} Days`;
  return `${days[0]}-${days[days.length - 1]} Days`;
}

// ---------------------------------------------------------------------------
// Public planning function
// ---------------------------------------------------------------------------

export function planListings(
  products: ProviderProductRow[],
  channel: Channel,
  pricing: { markupPercent: number; fxUsdMyrE4: number },
  limit: ChannelRule = CHANNEL_RULES[channel],
): ListingPlan[] {
  const groups = new Map<string, ProviderProductRow[]>();
  for (const product of products) {
    const key = `${countryKey(product.countryCodes)}|${product.planType}`;
    const list = groups.get(key) ?? [];
    list.push(product);
    groups.set(key, list);
  }

  const plans: ListingPlan[] = [];

  for (const [key, group] of groups) {
    const [countryCode, planTypeRaw] = key.split('|');
    const planType = planTypeRaw as PlanType;
    const grid = buildGrid(group, pricing.markupPercent, pricing.fxUsdMyrE4);

    const emit = (d0: number, d1: number, band: Band) => {
      const days = grid.days.slice(d0, d1 + 1);
      const tiers = grid.tiers.slice(band.t0, band.t1 + 1);
      const variations: PlannedVariation[] = [];

      for (let d = d0; d <= d1; d += 1) {
        for (let t = band.t0; t <= band.t1; t += 1) {
          const cell = grid.cells[d][t]!;
          variations.push({
            productCode: cell.product.productCode,
            tier1Value: grid.tiers[t].value,
            tier1Order: grid.tiers[t].order,
            tier2Value: `${grid.days[d]} Days`,
            tier2Order: grid.days[d],
            priceMyrCents: cell.priceMyrCents,
          });
        }
      }

      const { min, max } = priceBounds(grid, d0, d1, band.t0, band.t1);
      const planLabel = planType === 'DAILY_PACK' ? 'Daily' : 'Data Plan';

      plans.push({
        channel,
        countryCode,
        planType,
        title: `${COUNTRY_NAMES[countryCode] ?? countryCode} ${planLabel} ${tierLabel(
          tiers,
          planType,
        )} / ${daysLabel(days)}`,
        tier1Name: 'Data',
        tier2Name: 'Days',
        days,
        tierValues: tiers.map((tier) => tier.value),
        variations,
        skus: variations.length,
        minPriceMyrCents: min,
        maxPriceMyrCents: max,
        ratioX100: min > 0 ? Math.round((max * 100) / min) : null,
      });
    };

    // Walk one band from a start day to the end of the day list.
    const walk = (from: number, band: Band) => {
      let d = from;

      while (d < grid.days.length) {
        if (!isLegal(grid, d, d, band, limit)) {
          // One day is already too wide a price range for this band.
          // Cut the band, then start again at the same day.
          for (const part of splitBand(grid, d, band, limit)) {
            walk(d, part);
          }
          return;
        }

        let end = d;
        while (end + 1 < grid.days.length && isLegal(grid, d, end + 1, band, limit)) {
          end += 1;
        }

        emit(d, end, band);
        d = end + 1;
      }
    };

    // Cut the bands once, at the dearest day, then fill each band with days.
    const dearestDay = grid.days.length - 1;
    const bands = splitBand(grid, dearestDay, { t0: 0, t1: grid.tiers.length - 1 }, limit);
    for (const band of bands) {
      walk(0, band);
    }
  }

  return plans.sort(
    (a, b) =>
      a.countryCode.localeCompare(b.countryCode) ||
      a.planType.localeCompare(b.planType) ||
      a.minPriceMyrCents - b.minPriceMyrCents,
  );
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

// Guard: the plan must cover each product exactly once and obey the rules.
export function checkPlans(
  plans: ListingPlan[],
  channel: Channel,
  productCount: number,
  limit: ChannelRule = CHANNEL_RULES[channel],
): GroupingCheck {
  const issues: string[] = [];
  const seen = new Map<string, number>();

  for (const plan of plans) {
    if (plan.skus > limit.maxSkus) {
      issues.push(`${plan.title}: ${plan.skus} SKUs above the limit ${limit.maxSkus}`);
    }
    const tierDimensions = new Set([plan.tier1Name, plan.tier2Name]).size;
    if (tierDimensions > limit.maxTiers) {
      issues.push(`${plan.title}: ${tierDimensions} tiers above the limit ${limit.maxTiers}`);
    }
    if (plan.ratioX100 !== null && limit.maxPriceRatioX100 !== null) {
      if (plan.ratioX100 > limit.maxPriceRatioX100) {
        issues.push(`${plan.title}: price ratio ${(plan.ratioX100 / 100).toFixed(2)}x above the limit`);
      }
    }
    if (new Set(plan.days).size !== plan.days.length) {
      issues.push(`${plan.title}: duplicate day value`);
    }
    if (new Set(plan.tierValues).size !== plan.tierValues.length) {
      issues.push(`${plan.title}: duplicate tier value`);
    }

    for (const variation of plan.variations) {
      const count = (seen.get(variation.productCode) ?? 0) + 1;
      seen.set(variation.productCode, count);
      if (count > 1) {
        issues.push(`${variation.productCode}: used in more than one variation`);
      }
    }
  }

  if (seen.size !== productCount) {
    issues.push(`coverage ${seen.size} of ${productCount} products`);
  }

  const totalVariations = plans.reduce((sum, plan) => sum + plan.skus, 0);
  const maxSkus = limit.maxSkus === 100_000 ? totalVariations : limit.maxSkus;

  return {
    ok: issues.length === 0,
    issues,
    totalListings: plans.length,
    totalVariations,
    uniqueProducts: seen.size,
    averageSkus: plans.length > 0 ? totalVariations / plans.length : 0,
    skuUtilization: plans.length > 0 && maxSkus > 0 ? totalVariations / (plans.length * maxSkus) : 0,
  };
}

// ---------------------------------------------------------------------------
// Baseline comparison
// ---------------------------------------------------------------------------

// The simple grouping: one listing for each country and plan type.
// It shows the problem that the limits create.
export function naiveGrouping(
  products: ProviderProductRow[],
  channel: Channel,
  limit: ChannelRule = CHANNEL_RULES[channel],
): { listings: number; illegal: number } {
  const groups = new Map<string, ProviderProductRow[]>();
  for (const product of products) {
    const key = `${countryKey(product.countryCodes)}|${product.planType}`;
    groups.set(key, [...(groups.get(key) ?? []), product]);
  }

  let illegal = 0;
  for (const group of groups.values()) {
    const grid = buildGrid(group, 150, 40_000);
    const band: Band = { t0: 0, t1: grid.tiers.length - 1 };
    if (!isLegal(grid, 0, grid.days.length - 1, band, limit)) illegal += 1;
  }

  return { listings: groups.size, illegal };
}
