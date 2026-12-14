import { Module } from '@nestjs/common';
import { AdminModule } from './admin/admin.module';
import { CatalogModule } from './catalog/catalog.module';
import { HealthController } from './health.controller';
import { ListingsModule } from './listings/listings.module';
import { OrdersModule } from './orders/orders.module';
import { PricingModule } from './pricing/pricing.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProviderModule } from './provider/provider.module';
import { RefundsModule } from './refunds/refunds.module';
import { WebhooksModule } from './webhooks/webhooks.module';

@Module({
  imports: [
    PrismaModule,
    PricingModule,
    ProviderModule,
    CatalogModule,
    ListingsModule,
    OrdersModule,
    RefundsModule,
    WebhooksModule,
    AdminModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
