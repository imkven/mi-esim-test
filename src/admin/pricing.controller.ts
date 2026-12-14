import { BadRequestException, Body, Controller, Patch } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Pricing, PricingService } from '../pricing/pricing.service';

export class UpdatePricingDto {
  // 150 = cost x 1.5
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  markupPercent?: number;

  // 40000 = 1 USD = 4.00 MYR
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  fxUsdMyrE4?: number;
}

@Controller('api/admin')
export class PricingController {
  constructor(
    private readonly pricing: PricingService,
    private readonly prisma: PrismaService,
  ) {}

  // An admin changes the markup or the exchange rate.
  // The answer says what still must happen. The listing prices do not change
  // here, because a new price must also go to Shopee and Lazada.
  @Patch('pricing')
  async update(@Body() body: UpdatePricingDto) {
    if (body.markupPercent === undefined && body.fxUsdMyrE4 === undefined) {
      throw new BadRequestException('Give markupPercent, fxUsdMyrE4, or both');
    }

    const previous: Pricing = await this.pricing.getPricing();
    const config: Pricing = await this.pricing.updatePricing(body);

    // An overridden price does not follow the markup or the exchange rate.
    const affectedVariations = await this.prisma.variation.count({
      where: { priceOverridden: false, status: 'ACTIVE' },
    });

    return {
      config,
      previous,
      listingPricesStale: true,
      affectedVariations,
      message:
        'The default price changed. The listings still show the previous price. ' +
        'Run the listings build, then push the prices to Shopee and Lazada.',
      nextSteps: [
        { step: 1, action: 'npm run listings:build', what: 'write the new price on every variation' },
        { step: 2, action: 'POST /api/listings/SHOPEE/price-push', what: 'send the Shopee prices' },
        { step: 3, action: 'POST /api/listings/LAZADA/price-push', what: 'send the Lazada prices' },
      ],
    };
  }
}
