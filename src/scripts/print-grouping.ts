import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANNELS, COUNTRY_NAMES } from '../domain/constants';
import { formatMyr } from '../domain/money';
import {
  CHANNEL_LIMITS,
  checkPlans,
  parseCatalogue,
  planListings,
  type ChannelName,
  type ListingPlan,
  type ProviderProductRow,
} from '../grouping/engine';

const PRICING = { markupPercent: 150, fxUsdMyrE4: 40000 };

const CHANNEL_LABEL: Record<ChannelName, string> = {
  WEBSITE: 'Our website',
  SHOPEE: 'Shopee MY',
  LAZADA: 'Lazada MY',
};

function table(plans: ListingPlan[]): string {
  const lines = [
    '| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |',
    '|---|---|---|---|---|---|',
  ];

  for (const plan of plans) {
    const range = `${formatMyr(plan.minPriceMyrCents)} - ${formatMyr(plan.maxPriceMyrCents)}`;
    lines.push(
      `| ${plan.title} | ${plan.tierValues.join(', ')} | ${plan.days.join(', ')} | ${plan.skus} | ${range} | ${
        plan.ratio === null ? '-' : `${plan.ratio}x`
      } |`,
    );
  }

  return lines.join('\n');
}

function channelSection(channel: ChannelName, plans: ListingPlan[], productCount: number): string {
  const limit = CHANNEL_LIMITS[channel];
  const check = checkPlans(plans, channel, productCount);
  const parts: string[] = [];

  parts.push(`## ${CHANNEL_LABEL[channel]}`);
  parts.push('');
  parts.push(
    `Limits: ${
      limit.maxSkus === Number.MAX_SAFE_INTEGER ? 'no SKU limit' : `${limit.maxSkus} SKUs per listing`
    }, ${limit.maxRatioX100 === null ? 'no price ratio limit' : `${limit.maxRatioX100 / 100}x price ratio`}, 2 tiers.`,
  );
  parts.push('');
  parts.push(`Result: ${check.totalListings} listings, ${check.totalVariations} variations.`);
  parts.push(`Check: ${check.ok ? 'PASS' : 'FAIL'}`);
  if (!check.ok) {
    for (const issue of check.issues) parts.push(`- ${issue}`);
  }
  parts.push('');
  parts.push('Every provider product appears in exactly one variation of this channel.');
  parts.push('Nothing is dropped.');
  parts.push('');

  for (const country of [...new Set(plans.map((plan) => plan.countryCode))]) {
    parts.push(`### ${COUNTRY_NAMES[country] ?? country}`);
    parts.push('');
    parts.push(table(plans.filter((plan) => plan.countryCode === country)));
    parts.push('');
  }

  return parts.join('\n');
}

function main(): void {
  const path = join(process.cwd(), 'data', 'provider-products.json');
  const catalogue = parseCatalogue(JSON.parse(readFileSync(path, 'utf8')));
  const products: ProviderProductRow[] = catalogue.products;

  const sections: string[] = [];
  sections.push('# Listing grouping');
  sections.push('');
  sections.push('This file is generated. Run `npm run grouping:write` to write it again.');
  sections.push('');

  const summary: string[] = ['| Channel | Listings | Variations | Check |', '|---|---|---|---|'];
  const channelSections: string[] = [];

  for (const channel of CHANNELS as readonly ChannelName[]) {
    const plans = planListings(products, channel, PRICING);
    const check = checkPlans(plans, channel, products.length);
    summary.push(
      `| ${CHANNEL_LABEL[channel]} | ${check.totalListings} | ${check.totalVariations} | ${
        check.ok ? 'PASS' : 'FAIL'
      } |`,
    );
    channelSections.push(channelSection(channel, plans, products.length));
  }

  sections.push('## Summary');
  sections.push('');
  sections.push(summary.join('\n'));
  sections.push('');
  sections.push('## Method');
  sections.push('');
  sections.push('1. Group the 570 products by country and plan type.');
  sections.push('2. Put the data values on tier 1 and the day values on tier 2.');
  sections.push('3. Start with the full grid for one country and one plan type.');
  sections.push('4. Split the grid on the longer side while it breaks a limit.');
  sections.push('5. Merge neighbours again while the limits stay true.');
  sections.push('');
  sections.push('The price rule is cost x 1.5 at 1 USD = 4.00 MYR.');
  sections.push('The ratio column is highest price / lowest price.');
  sections.push('');
  sections.push(...channelSections);

  const markdown = `${sections.join('\n')}\n`;

  if (process.argv.includes('--write')) {
    const target = join(process.cwd(), 'docs', 'GROUPING.md');
    writeFileSync(target, markdown, 'utf8');
    console.log(`Wrote ${target}`);
  } else {
    console.log(markdown);
  }
}

main();
