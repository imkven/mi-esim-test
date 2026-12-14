import { Injectable } from '@nestjs/common';
import { config } from '../config';
import { PrismaService } from '../prisma/prisma.service';

export interface Pricing {
  markupPercent: number;
  fxUsdMyrE4: number;
}

// Pricing defaults live in AppConfig (one row). The environment variables are
// the fallback when the row is missing.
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
}
