import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { ListingsService } from '../listings/listings.service';

// Build the listings for every channel from the synced catalogue.
// Run catalogue:sync first.
async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const results = await app.get(ListingsService).rebuildAll();
    for (const result of results) {
      console.log(`${result.channel}: ${result.listings} listings, ${result.variations} variations`);
    }
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  Logger.error(error, 'listings:build');
  process.exit(1);
});
