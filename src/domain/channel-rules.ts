import type { Channel } from './constants';

// Platform rules are facts of the Shopee and Lazada APIs, like a base URL.
// They change when a platform changes its limits, not during business hours.
// They therefore live in code, in one file, and not in a database table.
//
// The assignment values:
//   Shopee MY: 2 tiers, 50 SKUs for each listing, 7x price ratio
//   Lazada MY: 2 tiers, 60 SKUs for each listing, no price ratio limit
//   Our website: no limit
export interface ChannelRule {
  channel: Channel;
  // Variation tiers, for example tier 1 = data and tier 2 = days.
  maxTiers: number;
  maxSkus: number;
  // null = no price ratio limit. 700 = 7.00x
  maxPriceRatioX100: number | null;
}

export const CHANNEL_RULES: Record<Channel, ChannelRule> = {
  WEBSITE: { channel: 'WEBSITE', maxTiers: 2, maxSkus: 100_000, maxPriceRatioX100: null },
  SHOPEE: { channel: 'SHOPEE', maxTiers: 2, maxSkus: 50, maxPriceRatioX100: 700 },
  LAZADA: { channel: 'LAZADA', maxTiers: 2, maxSkus: 60, maxPriceRatioX100: null },
};

export function ruleFor(channel: Channel): ChannelRule {
  return CHANNEL_RULES[channel];
}
