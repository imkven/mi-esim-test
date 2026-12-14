import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { IsEnum, IsInt, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { ChannelName } from '../grouping/engine';
import { ListingsService } from './listings.service';
import { PrismaService } from '../prisma/prisma.service';

class ListListingsQuery {
  @IsEnum(['WEBSITE', 'SHOPEE', 'LAZADA'])
  channel: ChannelName = 'WEBSITE';
}

class PriceOverrideBody {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  priceMyrCents!: number;
}

@Controller()
export class ListingsController {
  constructor(
    private readonly listings: ListingsService,
    private readonly prisma: PrismaService,
  ) {}

  // The shop page reads the listings of one channel.
  @Get('api/listings')
  async list(@Query() query: ListListingsQuery) {
    const rows = await this.prisma.listing.findMany({
      where: { channel: query.channel },
      include: { variations: true },
      orderBy: [{ countryCode: 'asc' }, { title: 'asc' }],
    });

    return rows.map((listing) => ({
      id: listing.id,
      channel: listing.channel,
      countryCode: listing.countryCode,
      title: listing.title,
      skus: listing.variations.length,
      variations: listing.variations
        .sort((a, b) => a.tier1Order - b.tier1Order || a.tier2Order - b.tier2Order)
        .map((variation) => ({
          id: variation.id,
          data: variation.tier1Value,
          days: variation.tier2Value,
          priceMyrCents: variation.priceMyrCents,
          priceOverridden: variation.priceOverridden,
        })),
    }));
  }

  // An admin overrides the price of one variation on one channel.
  @Patch('api/variations/:id/price')
  async override(@Param('id', ParseIntPipe) id: number, @Body() body: PriceOverrideBody) {
    return this.listings.overridePrice(id, body.priceMyrCents);
  }

  @Post('api/jobs/price-push')
  async pushPrices() {
    const pushed = await this.listings.runPendingPricePush();
    return { pushed };
  }
}
