import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { PricingModule } from '../pricing/pricing.module';
import { PricingController } from './pricing.controller';
import { ReportsController } from './reports.controller';

@Module({
  imports: [OrdersModule, PricingModule],
  controllers: [ReportsController, PricingController],
})
export class AdminModule {}
