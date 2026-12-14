import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { MarketplaceWebhookController } from './marketplace-webhook.controller';
import { ProviderWebhookController } from './provider-webhook.controller';

@Module({
  imports: [OrdersModule],
  controllers: [ProviderWebhookController, MarketplaceWebhookController],
})
export class WebhooksModule {}
