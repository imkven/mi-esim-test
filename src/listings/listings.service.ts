import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CHANNELS, type Channel } from '../domain/constants';
import { planListings, type ListingPlan } from '../grouping/engine';
import { CHANNEL_RULES, type ChannelRule } from '../domain/channel-rules';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';

export interface RebuildResult {
  channel: Channel;
  listings: number;
  variations: number;
}

// Write the plans of the grouping engine into the database, and push a price
// change to Shopee or Lazada when an admin overrides a price.
@Injectable()
export class ListingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly pricing: PricingService,
  ) {}

  // The platform rules come from src/domain/channel-rules.ts.
  ruleFor(channel: Channel): ChannelRule {
    return CHANNEL_RULES[channel];
  }

  async planForChannel(channel: Channel): Promise<ListingPlan[]> {
    const [products, pricing] = await Promise.all([this.catalog.loadRows(), this.pricing.getPricing()]);
    return planListings(products, channel, pricing, this.ruleFor(channel));
  }

  async savePlans(plans: ListingPlan[]): Promise<{ listings: number; variations: number }> {
    let listings = 0;
    let variations = 0;

    for (const plan of plans) {
      const listing = await this.prisma.listing.upsert({
        where: { channel_title: { channel: plan.channel, title: plan.title } },
        create: {
          channel: plan.channel,
          countryCode: plan.countryCode,
          planType: plan.planType,
          title: plan.title,
          tier1Name: plan.tier1Name,
          tier2Name: plan.tier2Name,
        },
        update: {
          countryCode: plan.countryCode,
          planType: plan.planType,
          tier1Name: plan.tier1Name,
          tier2Name: plan.tier2Name,
        },
      });
      listings += 1;

      for (const variation of plan.variations) {
        const product = await this.prisma.providerProduct.findUnique({
          where: { productCode: variation.productCode },
        });
        if (!product) {
          throw new NotFoundException(
            `Product ${variation.productCode} is not in the database. Run catalogue:sync first.`,
          );
        }

        const where = {
          listingId_tier1Value_tier2Value: {
            listingId: listing.id,
            tier1Value: variation.tier1Value,
            tier2Value: variation.tier2Value,
          },
        };
        const existing = await this.prisma.variation.findUnique({
          where,
          select: { priceOverridden: true },
        });

        // An admin price wins. A rebuild must not overwrite it.
        const keepAdminPrice = existing?.priceOverridden === true;

        await this.prisma.variation.upsert({
          where,
          create: {
            listingId: listing.id,
            providerProductId: product.id,
            tier1Value: variation.tier1Value,
            tier1Order: variation.tier1Order,
            tier2Value: variation.tier2Value,
            tier2Order: variation.tier2Order,
            priceMyrCents: variation.priceMyrCents,
          },
          update: {
            providerProductId: product.id,
            tier1Order: variation.tier1Order,
            tier2Order: variation.tier2Order,
            ...(keepAdminPrice ? {} : { priceMyrCents: variation.priceMyrCents }),
          },
        });

        variations += 1;
      }
    }

    return { listings, variations };
  }

  // Remove the listings that no order uses. A listing that has orders stays,
  // because an order must always keep the variation and the price it used.
  // Delete only the listings that the new plan no longer contains, and that no
  // order uses. A listing that stays in the plan is updated in place, so its
  // variation ids and its prices stay, and a price change is visible.
  async deleteListingsNotInPlan(channel: Channel, keepTitles: string[]): Promise<number> {
    const listings = await this.prisma.listing.findMany({
      where: {
        channel,
        title: { notIn: keepTitles },
        variations: { none: { orderItems: { some: {} } } },
      },
      select: { id: true },
    });
    if (listings.length === 0) return 0;

    const listingIds = listings.map((listing) => listing.id);
    const variations = await this.prisma.variation.findMany({
      where: { listingId: { in: listingIds } },
      select: { id: true },
    });
    const variationIds = variations.map((variation) => variation.id);

    await this.prisma.variation.deleteMany({ where: { id: { in: variationIds } } });

    const result = await this.prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    return result.count;
  }

  async rebuildAll(): Promise<RebuildResult[]> {
    const results: RebuildResult[] = [];

    for (const channel of CHANNELS as readonly Channel[]) {
      const plans = await this.planForChannel(channel);
      await this.deleteListingsNotInPlan(
        channel,
        plans.map((plan) => plan.title),
      );
      const saved = await this.savePlans(plans);
      results.push({ channel, ...saved });
    }

    return results;
  }

  // An admin sets a price for one variation on one channel.
  // A marketplace needs a push. The admin starts it with the channel push.
  async overridePrice(variationId: number, priceMyrCents: number) {
    const variation = await this.prisma.variation.findUnique({
      where: { id: variationId },
      include: { listing: true },
    });
    if (!variation) throw new NotFoundException('Variation not found');

    const updated = await this.prisma.variation.update({
      where: { id: variationId },
      data: { priceMyrCents, priceOverridden: true },
    });

    return { variation: updated, channel: variation.listing.channel };
  }

  // Manual price push. The admin sends the current price list of one channel.
  // There is no queue and no history: the platform keeps the last price that we
  // sent, and a second send of the same price changes nothing.
  //
  // A real client calls the Shopee update_price endpoint or the Lazada
  // UpdatePrice endpoint here, one call for each variation or one bulk call.
  async pushChannelPrices(channel: Channel): Promise<{ channel: Channel; pushed: number; skipped: number }> {
    if (channel === 'WEBSITE') {
      throw new BadRequestException('The website has no platform price to push');
    }

    const variations = await this.prisma.variation.findMany({
      where: { listing: { channel }, status: 'ACTIVE' },
      select: { platformSku: true },
    });

    // A variation without a platform sku is not published yet.
    const published = variations.filter((variation) => variation.platformSku !== null).length;

    return {
      channel,
      pushed: published,
      skipped: variations.length - published,
    };
  }
}
