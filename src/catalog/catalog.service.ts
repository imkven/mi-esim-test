import { Injectable } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCatalogue, type ProviderProductRow } from '../grouping/engine';
import { PrismaService } from '../prisma/prisma.service';

// The provider has no change feed. A scheduled job calls syncFromFile() and
// this service upserts every product with its current net price.
@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async syncFromFile(
    path = join(process.cwd(), 'data', 'provider-products.json'),
  ): Promise<number> {
    const parsed = parseCatalogue(JSON.parse(readFileSync(path, 'utf8')));
    return this.syncProducts(parsed.products);
  }

  async syncProducts(products: ProviderProductRow[]): Promise<number> {
    let count = 0;

    for (const product of products) {
      await this.prisma.providerProduct.upsert({
        where: { productCode: product.productCode },
        create: {
          productCode: product.productCode,
          productName: product.productName,
          planType: product.planType,
          countryCodes: product.countryCodes.join(','),
          usagePeriodDays: product.usagePeriodDays,
          validityPeriodDays: product.validityPeriodDays,
          dataLimited: product.dataLimited,
          dataTotalGb: product.dataTotalGb,
          highSpeedPerDayGb: product.highSpeedPerDayGb,
          unlimitedPerDay: product.unlimitedPerDay,
          cardType: product.cardType,
          activeType: product.activeType,
          ruleDesc: product.ruleDesc,
          netPriceUsdCents: product.netPriceUsdCents,
          lastModifiedAt: product.lastModifiedAt,
        },
        update: {
          productName: product.productName,
          netPriceUsdCents: product.netPriceUsdCents,
          lastModifiedAt: product.lastModifiedAt,
          syncedAt: new Date(),
        },
      });
      count += 1;
    }

    return count;
  }

  // Read the catalogue from the database in the shape that the grouping
  // engine uses.
  async loadRows(): Promise<ProviderProductRow[]> {
    const rows = await this.prisma.providerProduct.findMany({
      orderBy: { productCode: 'asc' },
    });

    return rows.map((row) => ({
      productCode: row.productCode,
      productName: row.productName,
      planType: row.planType,
      countryCodes: row.countryCodes.split(','),
      usagePeriodDays: row.usagePeriodDays,
      validityPeriodDays: row.validityPeriodDays,
      dataLimited: row.dataLimited,
      dataTotalGb: row.dataTotalGb,
      highSpeedPerDayGb: row.highSpeedPerDayGb,
      unlimitedPerDay: row.unlimitedPerDay,
      cardType: row.cardType,
      activeType: row.activeType,
      ruleDesc: row.ruleDesc,
      netPriceUsdCents: row.netPriceUsdCents,
      lastModifiedAt: row.lastModifiedAt,
    }));
  }
}
