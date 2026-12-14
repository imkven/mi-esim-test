import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANNEL_RULES, type ChannelRule } from '../src/domain/channel-rules';
import type { Channel } from '../src/domain/constants';
import {
  checkPlans,
  naiveGrouping,
  parseCatalogue,
  planListings,
  type ProviderProductRow,
} from '../src/grouping/engine';

// These tests need no database. They use the real catalogue in data/.
const catalogue = parseCatalogue(
  JSON.parse(readFileSync(join(process.cwd(), 'data', 'provider-products.json'), 'utf8')),
);
const pricing = { markupPercent: 150, fxUsdMyrE4: 40000 };
const products = catalogue.products;
const CHANNELS: Channel[] = ['WEBSITE', 'SHOPEE', 'LAZADA'];

const plansFor = (channel: Channel, limit?: ChannelRule) =>
  planListings(products, channel, pricing, limit);

// Build a small grid for a unit test. The price is the provider cost in cents.
function syntheticGrid(
  days: number[],
  tiers: number[],
  costOf: (day: number, tier: number) => number,
  planType: 'DATA_PACK' | 'DAILY_PACK' = 'DATA_PACK',
): ProviderProductRow[] {
  const rows: ProviderProductRow[] = [];
  for (const day of days) {
    for (const tier of tiers) {
      rows.push({
        productCode: `S-${day}D-${tier}GB`,
        productName: `Synthetic ${tier}GB / ${day} Days`,
        planType,
        countryCodes: ['CN'],
        usagePeriodDays: day,
        validityPeriodDays: 60,
        dataLimited: planType === 'DATA_PACK',
        dataTotalGb: planType === 'DATA_PACK' ? tier : null,
        highSpeedPerDayGb: planType === 'DAILY_PACK' ? tier : null,
        unlimitedPerDay: false,
        cardType: null,
        activeType: 'AUTO_ACTIVATE',
        ruleDesc: 'synthetic',
        netPriceUsdCents: costOf(day, tier),
        lastModifiedAt: null,
      });
    }
  }
  return rows;
}

describe('catalogue import', () => {
  it('reads 570 products for 5 destinations and 2 plan types', () => {
    expect(catalogue.total).toBe(570);
    expect(products).toHaveLength(570);
    expect(new Set(products.map((product) => product.countryCodes.join(','))).size).toBe(5);
    expect(new Set(products.map((product) => product.planType))).toEqual(
      new Set(['DAILY_PACK', 'DATA_PACK']),
    );
  });
});

describe('grouping for each channel', () => {
  it.each(CHANNELS)('covers every product exactly once on %s', (channel) => {
    const plans = plansFor(channel);
    const check = checkPlans(plans, channel, products.length);

    expect(check.ok).toBe(true);
    expect(check.uniqueProducts).toBe(570);
    expect(check.totalVariations).toBe(570);
    expect(check.issues).toEqual([]);
  });

  it.each(['SHOPEE', 'LAZADA'] as Channel[])(
    'keeps every %s listing inside the SKU cap and the price ratio cap',
    (channel) => {
      const limit = CHANNEL_RULES[channel];
      for (const plan of plansFor(channel)) {
        expect(plan.skus).toBeLessThanOrEqual(limit.maxSkus);
        expect(plan.skus).toBeGreaterThan(0);
        if (limit.maxPriceRatioX100 !== null) {
          expect(plan.ratioX100).not.toBeNull();
          expect(plan.ratioX100!).toBeLessThanOrEqual(limit.maxPriceRatioX100);
        }
      }
    },
  );

  it('uses one listing for each country and plan type on the website', () => {
    const plans = plansFor('WEBSITE');
    expect(plans).toHaveLength(10);
    expect(new Set(plans.map((plan) => `${plan.countryCode}|${plan.planType}`)).size).toBe(10);
  });

  it('needs more listings on Shopee than on Lazada, because of the 7x cap', () => {
    expect(plansFor('SHOPEE').length).toBeGreaterThan(plansFor('LAZADA').length);
  });

  it('shows that the simple country and type grouping breaks the Shopee rules', () => {
    const naive = naiveGrouping(products, 'SHOPEE');
    expect(naive.listings).toBe(10);
    expect(naive.illegal).toBe(10);
  });

  it('gives every listing a unique title inside its channel', () => {
    for (const channel of CHANNELS) {
      const titles = plansFor(channel).map((plan) => plan.title);
      expect(new Set(titles).size).toBe(titles.length);
    }
  });

  it('maps each variation to one provider product, and each product to one variation', () => {
    for (const channel of CHANNELS) {
      const codes = plansFor(channel).flatMap((plan) =>
        plan.variations.map((variation) => variation.productCode),
      );
      expect(new Set(codes).size).toBe(570);
      expect(codes).toHaveLength(570);
    }
  });

  it('matches the China data plan bands from the assignment example', () => {
    const china = plansFor('SHOPEE').filter(
      (plan) => plan.countryCode === 'CN' && plan.planType === 'DATA_PACK',
    );
    expect(china.map((plan) => plan.title)).toEqual([
      'China Data Plan 1GB-5GB / 3-30 Days',
      'China Data Plan 10GB-50GB / 3-30 Days',
    ]);
    expect(china.map((plan) => ({ skus: plan.skus, low: plan.minPriceMyrCents, high: plan.maxPriceMyrCents }))).toEqual([
      { skus: 18, low: 732, high: 3144 },
      { skus: 24, low: 4392, high: 23040 },
    ]);
  });
});

describe('grouping search', () => {
  const wideRatio: ChannelRule = {
    channel: 'WEBSITE',
    maxTiers: 2,
    maxSkus: 50,
    maxPriceRatioX100: null,
  };

  it('splits a grid when the SKU cap is smaller than the grid', () => {
    const grid = syntheticGrid([1, 2, 3, 4], [1, 2], () => 1000);
    const limit: ChannelRule = { channel: 'WEBSITE', maxTiers: 2, maxSkus: 4, maxPriceRatioX100: null };

    const plans = planListings(grid, 'WEBSITE', pricing, limit);
    const check = checkPlans(plans, 'WEBSITE', grid.length, limit);

    expect(check.ok).toBe(true);
    expect(plans).toHaveLength(2);
    expect(plans.map((plan) => plan.skus).sort()).toEqual([4, 4]);
  });

  it('splits a grid when the price ratio is too wide', () => {
    const grid = syntheticGrid([1, 2], [1, 2], (day, tier) => 100 * day * tier);
    const limit: ChannelRule = { channel: 'WEBSITE', maxTiers: 2, maxSkus: 50, maxPriceRatioX100: 700 };

    const plans = planListings(grid, 'WEBSITE', pricing, limit);
    const check = checkPlans(plans, 'WEBSITE', grid.length, limit);

    expect(check.ok).toBe(true);
    // 100 -> 400 is 4x, so the full grid is legal.
    expect(plans).toHaveLength(1);

    const narrow: ChannelRule = { ...limit, maxPriceRatioX100: 200 };
    const narrowPlans = planListings(grid, 'WEBSITE', pricing, narrow);
    expect(checkPlans(narrowPlans, 'WEBSITE', grid.length, narrow).ok).toBe(true);
    expect(narrowPlans.length).toBeGreaterThan(1);
  });

  it('uses fewer listings when the ratio cap is removed', () => {
    const withCap = planListings(products, 'SHOPEE', pricing, {
      ...CHANNEL_RULES.SHOPEE,
    });
    const withoutCap = planListings(products, 'SHOPEE', pricing, wideRatio);
    expect(withoutCap.length).toBeLessThan(withCap.length);
    expect(checkPlans(withoutCap, 'SHOPEE', products.length, wideRatio).ok).toBe(true);
  });

  it('keeps a single listing when one product has a single cell', () => {
    const grid = syntheticGrid([7], [10], () => 1000);
    const plans = planListings(grid, 'WEBSITE', pricing);
    expect(plans).toHaveLength(1);
    expect(plans[0].title).toBe('China Data Plan 10GB / 7 Days');
    expect(plans[0].variations).toHaveLength(1);
  });
});
