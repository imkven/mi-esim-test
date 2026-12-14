import { COUNTRY_NAMES, countryKey, type PlanType } from '../domain/constants';

// This file reads the provider catalogue and turns it into listings.
// Grouping rule: one listing holds one country, one plan type, a range of
// data tiers and a range of days. We start with the full grid and split it
// until the grid obeys the channel limits. Then we merge neighbours again to
// keep the number of listings low.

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
    const name = String(item.productName);

    return {
      productCode,
      productName: name,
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
// Grouping engine
// ---------------------------------------------------------------------------

export type ChannelName = 'WEBSITE' | 'SHOPEE' | 'LAZADA';

export interface ChannelLimit {
  maxSkus: number;
  // null = no price ratio limit. 700 = 7.00x
  maxRatioX100: number | null;
}

export const CHANNEL_LIMITS: Record<ChannelName, ChannelLimit> = {
  WEBSITE: { maxSkus: Number.MAX_SAFE_INTEGER, maxRatioX100: null },
  SHOPEE: { maxSkus: 50, maxRatioX100: 700 },
  LAZADA: { maxSkus: 60, maxRatioX100: null },
};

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
  ratio: number | null;
}

interface PricedCell {
  product: ProviderProductRow;
  priceMyrCents: number;
}

interface Tier {
  value: string;
  order: number;
}

interface Rect {
  dayIdx: number[];
  tierIdx: number[];
}

interface Grid {
  days: number[];
  tiers: Tier[];
  cells: PricedCell[][]; // cells[dayIndex][tierIndex]
}

function buildTier(product: ProviderProductRow): Tier {
  if (product.planType === 'DATA_PACK') {
    return { value: `${product.dataTotalGb}GB`, order: product.dataTotalGb ?? 0 };
  }
  if (product.unlimitedPerDay) {
    return { value: 'Unlimited', order: 100000 };
  }
  return { value: `${product.highSpeedPerDayGb}GB`, order: product.highSpeedPerDayGb ?? 0 };
}

function priceOf(product: ProviderProductRow, markupPercent: number, fxUsdMyrE4: number): number {
  return Math.round((product.netPriceUsdCents * markupPercent * fxUsdMyrE4) / (100 * 10000));
}

function buildGrids(
  products: ProviderProductRow[],
  markupPercent: number,
  fxUsdMyrE4: number,
): Map<string, Grid> {
  const groups = new Map<string, ProviderProductRow[]>();
  for (const product of products) {
    const key = `${countryKey(product.countryCodes)}|${product.planType}`;
    const list = groups.get(key) ?? [];
    list.push(product);
    groups.set(key, list);
  }

  const grids = new Map<string, Grid>();
  for (const [key, list] of groups) {
    const days = [...new Set(list.map((product) => product.usagePeriodDays))].sort((a, b) => a - b);
    const tierMap = new Map<string, Tier>();
    for (const product of list) {
      const tier = buildTier(product);
      tierMap.set(tier.value, tier);
    }
    const tiers = [...tierMap.values()].sort((a, b) => a.order - b.order);

    const cells: PricedCell[][] = days.map(() => new Array(tiers.length));
    for (const product of list) {
      const dayIndex = days.indexOf(product.usagePeriodDays);
      const tierValue = buildTier(product).value;
      const tierIndex = tiers.findIndex((tier) => tier.value === tierValue);
      cells[dayIndex][tierIndex] = {
        product,
        priceMyrCents: priceOf(product, markupPercent, fxUsdMyrE4),
      };
    }

    grids.set(key, { days, tiers, cells });
  }

  return grids;
}

function priceBounds(grid: Grid, rect: Rect): { min: number; max: number } {
  let min = Number.MAX_SAFE_INTEGER;
  let max = 0;
  for (const dayIndex of rect.dayIdx) {
    for (const tierIndex of rect.tierIdx) {
      const cell = grid.cells[dayIndex]?.[tierIndex];
      if (!cell) continue;
      min = Math.min(min, cell.priceMyrCents);
      max = Math.max(max, cell.priceMyrCents);
    }
  }
  return { min, max };
}

function ratioOk(high: number, low: number, maxRatioX100: number | null): boolean {
  if (maxRatioX100 === null) return true;
  if (low <= 0) return false;
  return high * 100 <= low * maxRatioX100;
}

function obeyLimits(grid: Grid, rect: Rect, limit: ChannelLimit): boolean {
  const skus = rect.dayIdx.length * rect.tierIdx.length;
  if (skus > limit.maxSkus) return false;
  const { min, max } = priceBounds(grid, rect);
  return ratioOk(max, min, limit.maxRatioX100);
}

function half<T>(list: T[]): [T[], T[]] {
  const middle = Math.ceil(list.length / 2);
  return [list.slice(0, middle), list.slice(middle)];
}

function split(grid: Grid, rect: Rect, limit: ChannelLimit): Rect[] {
  if (obeyLimits(grid, rect, limit)) return [rect];

  const skus = rect.dayIdx.length * rect.tierIdx.length;
  const skuOver = skus > limit.maxSkus;

  if (skuOver) {
    // Split the longer dimension first.
    if (rect.dayIdx.length >= rect.tierIdx.length) {
      const [a, b] = half(rect.dayIdx);
      return [...split(grid, { ...rect, dayIdx: a }, limit), ...split(grid, { ...rect, dayIdx: b }, limit)];
    }
    const [a, b] = half(rect.tierIdx);
    return [...split(grid, { ...rect, tierIdx: a }, limit), ...split(grid, { ...rect, tierIdx: b }, limit)];
  }

  // The price range is too wide. A split on either dimension can fix it, but
  // the day range is the usual cause, so we try the day range first.
  if (rect.dayIdx.length > 1) {
    const [a, b] = half(rect.dayIdx);
    return [...split(grid, { ...rect, dayIdx: a }, limit), ...split(grid, { ...rect, dayIdx: b }, limit)];
  }
  if (rect.tierIdx.length > 1) {
    const [a, b] = half(rect.tierIdx);
    return [...split(grid, { ...rect, tierIdx: a }, limit), ...split(grid, { ...rect, tierIdx: b }, limit)];
  }

  // A single variation always passes, unless its own price is zero.
  return [rect];
}

function canMerge(grid: Grid, left: Rect, right: Rect, limit: ChannelLimit): boolean {
  const sameDays =
    left.dayIdx.length === right.dayIdx.length &&
    left.dayIdx.every((value, index) => value === right.dayIdx[index]);
  const sameTiers =
    left.tierIdx.length === right.tierIdx.length &&
    left.tierIdx.every((value, index) => value === right.tierIdx[index]);
  if (!sameDays && !sameTiers) return false;

  const merged: Rect = {
    dayIdx: sameDays ? left.dayIdx : [...left.dayIdx, ...right.dayIdx].sort((a, b) => a - b),
    tierIdx: sameTiers ? left.tierIdx : [...left.tierIdx, ...right.tierIdx].sort((a, b) => a - b),
  };
  return obeyLimits(grid, merged, limit);
}

// Merge adjacent rectangles while the limits stay true. This keeps the
// listing count low and the titles short.
function mergeRects(grid: Grid, rects: Rect[], limit: ChannelLimit): Rect[] {
  let current = [...rects];
  let changed = true;

  while (changed) {
    changed = false;
    for (let i = 0; i < current.length && !changed; i += 1) {
      for (let j = i + 1; j < current.length && !changed; j += 1) {
        if (!canMerge(grid, current[i], current[j], limit)) continue;
        const sameDays =
          current[i].dayIdx.length === current[j].dayIdx.length &&
          current[i].dayIdx.every((value, index) => value === current[j].dayIdx[index]);
        const merged: Rect = {
          dayIdx: sameDays
            ? current[i].dayIdx
            : [...current[i].dayIdx, ...current[j].dayIdx].sort((a, b) => a - b),
          tierIdx: sameDays
            ? [...current[i].tierIdx, ...current[j].tierIdx].sort((a, b) => a - b)
            : current[i].tierIdx,
        };
        current = [...current.filter((_, index) => index !== i && index !== j), merged];
        changed = true;
      }
    }
  }

  return current;
}

function rangeLabel(values: number[]): string {
  if (values.length === 1) return String(values[0]);
  return `${values[0]}-${values[values.length - 1]}`;
}

function tierLabel(tiers: Tier[], planType: string): string {
  if (tiers.length === 1) {
    return planType === 'DAILY_PACK' ? `${tiers[0].value}/Day` : tiers[0].value;
  }
  const first = tiers[0].value;
  const last = tiers[tiers.length - 1].value;
  const compact = (value: string) => value.replace('/Day', '').replace('Unlimited', 'Unlimited');
  const suffix = planType === 'DAILY_PACK' ? '/Day' : '';
  return `${compact(first)}-${compact(last)}${suffix}`;
}

export function planListings(
  products: ProviderProductRow[],
  channel: ChannelName,
  pricing: { markupPercent: number; fxUsdMyrE4: number },
): ListingPlan[] {
  const limit = CHANNEL_LIMITS[channel];
  const grids = buildGrids(products, pricing.markupPercent, pricing.fxUsdMyrE4);
  const plans: ListingPlan[] = [];

  for (const [key, grid] of grids) {
    const [countryCode, planTypeRaw] = key.split('|');
    const planType = planTypeRaw as PlanType;
    const fullRect: Rect = {
      dayIdx: grid.days.map((_, index) => index),
      tierIdx: grid.tiers.map((_, index) => index),
    };

    const splitRects = split(grid, fullRect, limit);
    const rects = mergeRects(grid, splitRects, limit);

    for (const rect of rects) {
      const variations: PlannedVariation[] = [];
      for (const dayIndex of rect.dayIdx) {
        for (const tierIndex of rect.tierIdx) {
          const cell = grid.cells[dayIndex]?.[tierIndex];
          if (!cell) continue;
          variations.push({
            productCode: cell.product.productCode,
            tier1Value: grid.tiers[tierIndex].value,
            tier1Order: grid.tiers[tierIndex].order,
            tier2Value: `${grid.days[dayIndex]} Days`,
            tier2Order: grid.days[dayIndex],
            priceMyrCents: cell.priceMyrCents,
          });
        }
      }

      const days = rect.dayIdx.map((index) => grid.days[index]);
      const selectedTiers = rect.tierIdx.map((index) => grid.tiers[index]);
      const { min, max } = priceBounds(grid, rect);
      const planLabel = planType === 'DAILY_PACK' ? 'Daily' : 'Data Plan';
      const title = `${COUNTRY_NAMES[countryCode] ?? countryCode} ${planLabel} ${tierLabel(
        selectedTiers,
        planType,
      )} / ${rangeLabel(days)} Days`;

      plans.push({
        channel,
        countryCode,
        planType,
        title,
        tier1Name: 'Data',
        tier2Name: 'Days',
        days,
        tierValues: selectedTiers.map((tier) => tier.value),
        variations,
        skus: variations.length,
        minPriceMyrCents: min,
        maxPriceMyrCents: max,
        ratio: min > 0 ? Number((max / min).toFixed(2)) : null,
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

export interface GroupingCheck {
  ok: boolean;
  issues: string[];
  totalVariations: number;
  totalListings: number;
  uniqueProducts: number;
}

// Guard: the plan must cover each product exactly once and obey the limits.
export function checkPlans(plans: ListingPlan[], channel: ChannelName, productCount: number): GroupingCheck {
  const limit = CHANNEL_LIMITS[channel];
  const issues: string[] = [];
  const seen = new Map<string, number>();

  for (const plan of plans) {
    if (plan.skus > limit.maxSkus) {
      issues.push(`${plan.title}: ${plan.skus} SKUs above the limit ${limit.maxSkus}`);
    }
    if (!ratioOk(plan.maxPriceMyrCents, plan.minPriceMyrCents, limit.maxRatioX100)) {
      issues.push(`${plan.title}: price ratio ${plan.ratio}x above the limit`);
    }
    if (new Set(plan.days).size !== plan.days.length) {
      issues.push(`${plan.title}: duplicate day value`);
    }
    for (const variation of plan.variations) {
      const count = (seen.get(variation.productCode) ?? 0) + 1;
      seen.set(variation.productCode, count);
      if (count > 1) issues.push(`${variation.productCode}: used in more than one variation`);
    }
  }

  if (seen.size !== productCount) {
    issues.push(`coverage ${seen.size} of ${productCount} products`);
  }

  return {
    ok: issues.length === 0,
    issues,
    totalVariations: plans.reduce((sum, plan) => sum + plan.skus, 0),
    totalListings: plans.length,
    uniqueProducts: seen.size,
  };
}
