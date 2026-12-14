import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { CatalogService } from '../catalog/catalog.service';

// GET /eSIMApi/v2/products/list has no change feed, so a scheduled job runs
// this script. It upserts all products and their net prices.
async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const count = await app.get(CatalogService).syncFromFile();
    console.log(`Synced ${count} provider products.`);
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  Logger.error(error, 'catalogue:sync');
  process.exit(1);
});
