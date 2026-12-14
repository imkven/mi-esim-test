import { Injectable, NotFoundException } from '@nestjs/common';
import { CHANNELS } from '../domain/constants';
import {
  DEFAULT_LIMITS,
  planListings,
  type ChannelLimit,
  type ChannelName,
  type ListingPlan,
} from '../grouping/engine';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';

export interface RebuildResult {
  channel: ChannelName;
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

  // The platform rules come from the ChannelRule table. The constant is the
  // fallback when the table is empty.
  async limitForChannel(channel: ChannelName): Promise<ChannelLimit> {
    const row = await this.prisma.channelRule.findUnique({ where: { channel } });
    if (!row) return DEFAULT_LIMITS[channel];
    return {
      channel: row.channel,
      maxTiers: row.maxTiers,
      maxSkus: row.maxSkus,
      maxPriceRatioX100: row.maxPriceRatioX100,
    };
  }

  async planForChannel(channel: ChannelName): Promise<ListingPlan[]> {
    const [products, pricing, limit] = await Promise.all([
      this.catalog.loadRows(),
      this.pricing.getPricing(),
      this.limitForChannel(channel),
    ]);
    return planListings(products, channel, pricing, limit);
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

        await this.prisma.variation.upsert({
          where: {
            listingId_tier1Value_tier2Value: {
              listingId: listing.id,
              tier1Value: variation.tier1Value,
              tier2Value: variation.tier2Value,
            },
          },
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
            priceMyrCents: variation.priceMyrCents,
          },
        });
        variations += 1;
      }
    }

    return { listings, variations };
  }

  // Remove the listings that no order uses. A listing that has orders stays,
  // because an order must always keep the variation and the price it used.
  async deleteUnusedListings(channel: ChannelName): Promise<number> {
    const listings = await this.prisma.listing.findMany({
      where: { channel, variations: { none: { orderItems: { some: {} } } } },
      select: { id: true },
    });
    if (listings.length === 0) return 0;

    const listingIds = listings.map((listing) => listing.id);
    const variations = await this.prisma.variation.findMany({
      where: { listingId: { in: listingIds } },
      select: { id: true },
    });
    const variationIds = variations.map((variation) => variation.id);

    await this.prisma.channelSyncJob.deleteMany({ where: { variationId: { in: variationIds } } });
    await this.prisma.platformVariationMap.deleteMany({
      where: { variationId: { in: variationIds } },
    });
    await this.prisma.variation.deleteMany({ where: { id: { in: variationIds } } });

    const result = await this.prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    return result.count;
  }

  async rebuildAll(): Promise<RebuildResult[]> {
    const results: RebuildResult[] = [];

    for (const channel of CHANNELS as readonly ChannelName[]) {
      await this.deleteUnusedListings(channel);
      const plans = await this.planForChannel(channel);
      const saved = await this.savePlans(plans);
      results.push({ channel, ...saved });
    }

    return results;
  }

  // An admin sets a price for one variation on one channel.
  // Shopee and Lazada need a push, so this writes a sync job.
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

    // Keep the old price. Finance and support must see every change.
    if (variation.priceMyrCents !== priceMyrCents) {
      await this.prisma.priceChange.create({
        data: {
          variationId,
          oldPriceMyrCents: variation.priceMyrCents,
          newPriceMyrCents: priceMyrCents,
          source: 'ADMIN',
        },
      });
    }

    if (variation.listing.channel !== 'WEBSITE') {
      await this.prisma.channelSyncJob.create({
        data: {
          channel: variation.listing.channel,
          variationId,
          type: 'PRICE_UPDATE',
          payload: JSON.stringify({ priceMyrCents, platformSku: variation.platformSku }),
        },
      });
    }

    return updated;
  }

  // Price push worker stub. A scheduler runs this in the real system.
  async runPendingPricePush(): Promise<number> {
    const jobs = await this.prisma.channelSyncJob.findMany({
      where: { status: 'PENDING' },
      take: 100,
    });

    for (const job of jobs) {
      // The real client calls the Shopee or Lazada price update endpoint here.
      await this.prisma.channelSyncJob.update({
        where: { id: job.id },
        data: { status: 'DONE', attempts: job.attempts + 1, doneAt: new Date() },
      });
    }

    return jobs.length;
  }
}
