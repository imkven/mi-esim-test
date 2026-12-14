// This file turns the provider catalogue into listings.
//
// Model: each grid cell is one provider product. A listing is a rectangle in
// the grid: a range of data tiers and a range of days. A rectangle is legal
// when it obeys the channel rules (SKU cap, price ratio cap, tier count) and
// every cell in it exists.
//
// We find the best partition with an exact search (dynamic programming over
// all sub-rectangles). "Best" means:
//   1. the fewest listings,
//   2. then the fewest listings with less than three variations,
//   3. then the most balanced set (larger listings first).
//
// The grid is small: at most 30 days by 4 tiers for day passes and 6 days by
// 7 tiers for data plans. The search is therefore cheap and it completes.

import { COUNTRY_NAMES, countryKey, type PlanType } from '../domain/constants';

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
  cardType: string | null;
  activeType: string;
  ruleDesc: string;
  netPriceUsdCents: number;
  lastModifiedAt: Date | null;
}

export interface ParsedCatalogueResponse {
  total: number;
  products: ProviderProductRow[];
}

const KNOWN_CARD_TYPES = ['K7', 'ab2', 'MQ'];

// The provider response in this pack has no cardType field. The product code
// contains the card family. We take the last token that matches a known type.
export function cardTypeFromCode(productCode: string): string | null {
  const tokens = productCode.split('-');
  const matches = tokens.filter((token) => KNOWN_CARD_TYPES.includes(token));
  return matches.length > 0 ? matches[matches.length - 1] : null;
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
      cardType: cardTypeFromCode(productCode),
      activeType: String(item.activeType ?? 'AUTO_ACTIVATE'),
      ruleDesc: String(item.ruleDesc ?? ''),
      netPriceUsdCents: Math.round(Number(item.netPrice) * 100),
      lastModifiedAt: item.lastModifiedTime ? new Date(String(item.lastModifiedTime)) : null,
    } satisfies ProviderProductRow;
  });

  return { total: body.data?.total ?? products.length, products };
}

// ---------------------------------------------------------------------------
// Channel rules
// ---------------------------------------------------------------------------

export type ChannelName = 'WEBSITE' | 'SHOPEE' | 'LAZADA';

export interface ChannelLimit {
  channel: string;
  // Variation tiers, for example tier 1 = data and tier 2 = days.
  maxTiers: number;
  maxSkus: number;
  // null = no price ratio limit. 700 = 7.00x
  maxPriceRatioX100: number | null;
}

// Rule values from the assignment. The database table ChannelRule holds the
// live values, so an admin can change a rule without a deploy.
export const DEFAULT_LIMITS: Record<ChannelName, ChannelLimit> = {
  WEBSITE: { channel: 'WEBSITE', maxTiers: 2, maxSkus: 100_000, maxPriceRatioX100: null },
  SHOPEE: { channel: 'SHOPEE', maxTiers: 2, maxSkus: 50, maxPriceRatioX100: 700 },
  LAZADA: { channel: 'LAZADA', maxTiers: 2, maxSkus: 60, maxPriceRatioX100: null },
};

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
  channel: ChannelName;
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

// Rectangles hold inclusive index ranges into the day list and the tier list.
interface Rect {
  d0: number;
  d1: number;
  t0: number;
  t1: number;
}

interface Grid {
  days: number[];
  tiers: Tier[];
  cells: Array<Array<PricedCell | undefined>>;
}

interface Solution {
  listings: Rect[];
  count: number;
  // Listings with less than three variations. We keep this number small.
  thin: number;
  // Sum of the squared SKU counts. A larger value means larger listings.
  balance: number;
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
// Geometry helpers
// ---------------------------------------------------------------------------

function rectDays(grid: Grid, rect: Rect): number[] {
  return grid.days.slice(rect.d0, rect.d1 + 1);
}

function rectTiers(grid: Grid, rect: Rect): Tier[] {
  return grid.tiers.slice(rect.t0, rect.t1 + 1);
}

function skuCount(rect: Rect): number {
  return (rect.d1 - rect.d0 + 1) * (rect.t1 - rect.t0 + 1);
}

// Min and max price of a rectangle. A missing cell makes the rectangle
// illegal, because the provider cannot sell that combination.
function priceBounds(
  grid: Grid,
  rect: Rect,
): { min: number; max: number; missing: number } {
  let min = Number.MAX_SAFE_INTEGER;
  let max = 0;
  let missing = 0;

  for (let d = rect.d0; d <= rect.d1; d += 1) {
    for (let t = rect.t0; t <= rect.t1; t += 1) {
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

function ratioOk(high: number, low: number, maxRatioX100: number | null): boolean {
  if (maxRatioX100 === null) return true;
  if (low <= 0) return false;
  return high * 100 <= low * maxRatioX100;
}

function isLegal(grid: Grid, rect: Rect, limit: ChannelLimit): boolean {
  // The tier count is always two (Data and Days). limit.maxTiers therefore
  // does not limit the number of data values in one listing.
  if (skuCount(rect) > limit.maxSkus) return false;

  const { min, max, missing } = priceBounds(grid, rect);
  if (missing > 0) return false;
  return ratioOk(max, min, limit.maxPriceRatioX100);
}

// ---------------------------------------------------------------------------
// Exact partition search
// ---------------------------------------------------------------------------

function better(candidate: Solution, current: Solution | null): boolean {
  if (!current) return true;
  if (candidate.count !== current.count) return candidate.count < current.count;
  if (candidate.thin !== current.thin) return candidate.thin < current.thin;
  return candidate.balance > current.balance;
}

function solve(
  grid: Grid,
  rect: Rect,
  limit: ChannelLimit,
  memo: Map<string, Solution>,
): Solution {
  const key = `${rect.d0}:${rect.d1}:${rect.t0}:${rect.t1}`;
  const cached = memo.get(key);
  if (cached) return cached;

  const skus = skuCount(rect);
  if (isLegal(grid, rect, limit)) {
    const single: Solution = {
      listings: [rect],
      count: 1,
      thin: skus < 3 ? 1 : 0,
      balance: skus * skus,
    };
    memo.set(key, single);
    return single;
  }

  let best: Solution | null = null;

  for (let split = rect.d0; split < rect.d1; split += 1) {
    const left = solve(grid, { ...rect, d1: split }, limit, memo);
    const right = solve(grid, { ...rect, d0: split + 1 }, limit, memo);
    best = pickBest(best, {
      listings: [...left.listings, ...right.listings],
      count: left.count + right.count,
      thin: left.thin + right.thin,
      balance: left.balance + right.balance,
    });
  }

  for (let split = rect.t0; split < rect.t1; split += 1) {
    const low = solve(grid, { ...rect, t1: split }, limit, memo);
    const high = solve(grid, { ...rect, t0: split + 1 }, limit, memo);
    best = pickBest(best, {
      listings: [...low.listings, ...high.listings],
      count: low.count + high.count,
      thin: low.thin + high.thin,
      balance: low.balance + high.balance,
    });
  }

  // A single illegal cell (missing price, for example) cannot be split. Keep
  // it as one listing and let checkPlans() report the problem.
  const result: Solution =
    best ??
    ({
      listings: [rect],
      count: 1,
      thin: 1,
      balance: 0,
    } satisfies Solution);

  memo.set(key, result);
  return result;
}

function pickBest(current: Solution | null, candidate: Solution): Solution {
  return better(candidate, current) ? candidate : (current as Solution);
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
  channel: ChannelName,
  pricing: { markupPercent: number; fxUsdMyrE4: number },
  limit: ChannelLimit = DEFAULT_LIMITS[channel],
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

    const solution = solve(
      grid,
      { d0: 0, d1: grid.days.length - 1, t0: 0, t1: grid.tiers.length - 1 },
      limit,
      new Map(),
    );

    // Read the rectangles in price order, so the shop page starts cheap.
    const ordered = [...solution.listings].sort(
      (a, b) =>
        grid.cells[a.d0][a.t0]!.priceMyrCents - grid.cells[b.d0][b.t0]!.priceMyrCents,
    );

    for (const rect of ordered) {
      const days = rectDays(grid, rect);
      const tiers = rectTiers(grid, rect);
      const variations: PlannedVariation[] = [];

      for (let d = rect.d0; d <= rect.d1; d += 1) {
        for (let t = rect.t0; t <= rect.t1; t += 1) {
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

      const { min, max } = priceBounds(grid, rect);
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
  channel: ChannelName,
  productCount: number,
  limit: ChannelLimit = DEFAULT_LIMITS[channel],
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
// Baseline for the README
// ---------------------------------------------------------------------------

// The simple grouping that the assignment describes: one listing for each
// country and plan type. It shows the problem that the limits create.
export function naiveGrouping(
  products: ProviderProductRow[],
  channel: ChannelName,
  limit: ChannelLimit = DEFAULT_LIMITS[channel],
): { listings: number; illegal: number } {
  const groups = new Map<string, ProviderProductRow[]>();
  for (const product of products) {
    const key = `${countryKey(product.countryCodes)}|${product.planType}`;
    groups.set(key, [...(groups.get(key) ?? []), product]);
  }

  let illegal = 0;
  for (const group of groups.values()) {
    const grid = buildGrid(group, 150, 40_000);
    const rect: Rect = {
      d0: 0,
      d1: grid.days.length - 1,
      t0: 0,
      t1: grid.tiers.length - 1,
    };
    if (!isLegal(grid, rect, limit)) illegal += 1;
  }

  return { listings: groups.size, illegal };
}
