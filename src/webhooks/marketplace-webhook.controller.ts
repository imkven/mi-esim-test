import { Body, Controller, Headers, Post, UnauthorizedException } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { config } from '../config';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { lazadaCallbackSignature, shopeePushSignature } from '../common/webhook-signature';

// Marketplace intake. Shopee and Lazada push new orders to us. We map each
// platform item/model id to a variation, then use the same placeOrder flow.
//
// These routes are stubs: the shapes follow the public documentation, but this
// project has no live partner credentials.

class ShopeeItemDto {
  @IsString()
  item_id!: string;

  @IsOptional()
  @IsString()
  model_id?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  model_quantity_purchased!: number;
}

class ShopeePushDto {
  @IsString()
  order_sn!: string;

  @IsOptional()
  @IsString()
  buyer_username?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  escrow_amount?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ShopeeItemDto)
  item_list!: ShopeeItemDto[];
}

class LazadaItemDto {
  @IsString()
  sku_id!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity!: number;
}

class LazadaPushDto {
  @IsString()
  order_id!: string;

  @IsOptional()
  @IsString()
  buyer_name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  escrow_amount?: number;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => LazadaItemDto)
  order_items!: LazadaItemDto[];
}

@Controller('webhooks')
export class MarketplaceWebhookController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
  ) {}

  // The platform sends its own ids. We store our listing id on Listing and the
  // platform sku on Variation when we publish the listing. The lookup is then
  // one query and no extra table.
  private async mapVariation(
    channel: 'SHOPEE' | 'LAZADA',
    itemId: string,
    modelId?: string,
  ): Promise<number | null> {
    const listing = await this.prisma.listing.findFirst({
      where: { channel, platformListingId: itemId },
      include: { variations: true },
    });
    if (!listing) return null;

    if (modelId !== undefined) {
      return listing.variations.find((variation) => variation.platformSku === modelId)?.id ?? null;
    }

    // A push without a model id belongs to a listing that has one variation.
    return listing.variations.length === 1 ? listing.variations[0].id : null;
  }

  // Shopee push: new order. A status-only push has no item list.
  @Post('shopee')
  async shopee(@Body() body: ShopeePushDto, @Headers('x-shopee-signature') signature?: string) {
    if (config.shopeePartnerKey && signature) {
      const expected = shopeePushSignature(
        'https://our-shop.example.com/webhooks/shopee',
        JSON.stringify(body),
        config.shopeePartnerKey,
      );
      if (expected !== signature) throw new UnauthorizedException('invalid signature');
    }

    const items: Array<{ variationId: number; quantity: number }> = [];
    for (const item of body.item_list ?? []) {
      const variationId = await this.mapVariation('SHOPEE', item.item_id, item.model_id);
      if (!variationId) continue;
      items.push({ variationId, quantity: item.model_quantity_purchased });
    }

    if (items.length === 0) {
      return { ok: true, ignored: 'no mapped order lines' };
    }

    return this.orders.placeOrder({
      channel: 'SHOPEE',
      channelOrderNo: `SHP-${body.order_sn}`,
      externalOrderNo: body.order_sn,
      buyerName: body.buyer_username,
      escrowMyrCents: body.escrow_amount ? Math.round(body.escrow_amount * 100) : undefined,
      escrowSource: body.escrow_amount ? 'shopee.escrow (push payload)' : undefined,
      items,
    });
  }

  // Lazada push. The live flow calls /order/get after the push to read the
  // full order. The stub accepts the item list in the body.
  @Post('lazada')
  async lazada(@Body() body: LazadaPushDto, @Headers('x-lazada-signature') signature?: string) {
    if (config.lazadaAppSecret && signature) {
      const expected = lazadaCallbackSignature(
        { body: JSON.stringify(body) },
        config.lazadaAppSecret,
      );
      if (expected !== signature) throw new UnauthorizedException('invalid signature');
    }

    const items: Array<{ variationId: number; quantity: number }> = [];
    for (const item of body.order_items) {
      const variationId = await this.mapVariation('LAZADA', item.sku_id);
      if (!variationId) continue;
      items.push({ variationId, quantity: item.quantity });
    }

    if (items.length === 0) {
      return { ok: true, ignored: 'no mapped order lines' };
    }

    return this.orders.placeOrder({
      channel: 'LAZADA',
      channelOrderNo: `LZD-${body.order_id}`,
      externalOrderNo: body.order_id,
      buyerName: body.buyer_name,
      escrowMyrCents: body.escrow_amount ? Math.round(body.escrow_amount * 100) : undefined,
      escrowSource: body.escrow_amount ? 'lazada.finance (push payload)' : undefined,
      items,
    });
  }
}
