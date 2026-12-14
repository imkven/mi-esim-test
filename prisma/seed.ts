import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { ListingsService } from '../src/listings/listings.service';
import { OrdersService } from '../src/orders/orders.service';
import { CatalogService } from '../src/catalog/catalog.service';
import { PrismaService } from '../src/prisma/prisma.service';

// Seed steps:
//   1. Write the pricing defaults.
//   2. Sync the 570 provider products.
//   3. Build the listings for the website, Shopee and Lazada.
//   4. Add one demo order in the REQUESTED state.
async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const prisma = app.get(PrismaService);
    const catalog = app.get(CatalogService);
    const listings = app.get(ListingsService);
    const orders = app.get(OrdersService);

    await prisma.appConfig.upsert({
      where: { id: 1 },
      create: { id: 1, markupPercent: 150, fxUsdMyrE4: 40000 },
      update: {},
    });

    // Platform rules from the assignment. The grouping engine reads them.
    const rules = [
      { channel: 'WEBSITE', maxTiers: 2, maxSkus: 100_000, maxPriceRatioX100: null },
      { channel: 'SHOPEE', maxTiers: 2, maxSkus: 50, maxPriceRatioX100: 700 },
      { channel: 'LAZADA', maxTiers: 2, maxSkus: 60, maxPriceRatioX100: null },
    ];
    for (const rule of rules) {
      await prisma.channelRule.upsert({
        where: { channel: rule.channel },
        create: rule,
        update: rule,
      });
    }

    const count = await catalog.syncFromFile();
    console.log(`Synced ${count} provider products.`);

    const results = await listings.rebuildAll();
    for (const result of results) {
      console.log(`${result.channel}: ${result.listings} listings, ${result.variations} variations`);
    }

    const existing = await prisma.order.findFirst({ where: { channelOrderNo: 'WEB-DEMO-0001' } });
    if (!existing) {
      const variation = await prisma.variation.findFirstOrThrow({
        where: { listing: { channel: 'WEBSITE' } },
        orderBy: { priceMyrCents: 'asc' },
      });
      const result = await orders.placeOrder({
        channel: 'WEBSITE',
        channelOrderNo: 'WEB-DEMO-0001',
        buyerEmail: 'buyer@example.com',
        buyerName: 'Demo Buyer',
        items: [{ variationId: variation.id, quantity: 1 }],
      });
      console.log(`Created demo order ${result.orderId} (WEB-DEMO-0001).`);
    }

    console.log('Seed done.');
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  Logger.error(error, 'seed');
  process.exit(1);
});
