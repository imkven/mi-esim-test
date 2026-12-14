import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { IsEnum, IsInt, Min } from 'class-validator';
import { Type } from 'class-transformer';
import type { Channel } from '../domain/constants';
import { ListingsService } from './listings.service';
import { PrismaService } from '../prisma/prisma.service';

class ListListingsQuery {
  @IsEnum(['WEBSITE', 'SHOPEE', 'LAZADA'])
  channel: Channel = 'WEBSITE';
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
    const { variation, channel } = await this.listings.overridePrice(id, body.priceMyrCents);
    const needsPush = channel !== 'WEBSITE';

    return {
      variation,
      pricePushRequired: needsPush,
      message: needsPush
        ? `Price saved. Send the ${channel} price list with POST /api/listings/${channel}/price-push.`
        : 'Price saved on the website.',
    };
  }

  // The admin pushes the current price list of a channel by hand.
  @Post('api/listings/:channel/price-push')
  async pushPrices(@Param('channel') channel: Channel) {
    return this.listings.pushChannelPrices(channel);
  }
}
