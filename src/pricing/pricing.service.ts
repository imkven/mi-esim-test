import { Injectable } from '@nestjs/common';
import { config } from '../config';
import { PrismaService } from '../prisma/prisma.service';

export interface Pricing {
  markupPercent: number;
  fxUsdMyrE4: number;
}

// Pricing defaults live in AppConfig (one row). The environment variables are
// the fallback when the row is missing.
//
// A change here does NOT change a listing price by itself. The listing prices
// are stored on Variation, so an admin must rebuild the listings after a
// change. The update answer says this in plain words.
@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  async getPricing(): Promise<Pricing> {
    const row = await this.prisma.appConfig.findUnique({ where: { id: 1 } });
    return {
      markupPercent: row?.markupPercent ?? config.markupPercent,
      fxUsdMyrE4: row?.fxUsdMyrE4 ?? config.fxUsdMyrE4,
    };
  }

  async updatePricing(input: Partial<Pricing>): Promise<Pricing> {
    const current = await this.getPricing();
    const next: Pricing = {
      markupPercent: input.markupPercent ?? current.markupPercent,
      fxUsdMyrE4: input.fxUsdMyrE4 ?? current.fxUsdMyrE4,
    };

    const row = await this.prisma.appConfig.upsert({
      where: { id: 1 },
      create: { id: 1, ...next },
      update: next,
    });

    return { markupPercent: row.markupPercent, fxUsdMyrE4: row.fxUsdMyrE4 };
  }
}
