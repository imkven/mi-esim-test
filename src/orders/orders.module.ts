import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module';
import { ProviderModule } from '../provider/provider.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { ProfitService } from './profit.service';

@Module({
  imports: [PricingModule, ProviderModule],
  controllers: [OrdersController],
  providers: [OrdersService, ProfitService],
  exports: [OrdersService, ProfitService],
})
export class OrdersModule {}
