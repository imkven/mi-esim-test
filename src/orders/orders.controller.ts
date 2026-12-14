import { Body, Controller, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { OrdersService } from './orders.service';
import { ProfitService } from './profit.service';

export class PlaceOrderItemDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  variationId!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  quantity!: number;
}

export class PlaceOrderDto {
  // Retry guard for the website. The same value returns the same order.
  @IsOptional()
  @IsString()
  @Length(1, 100)
  clientOrderId?: string;

  @IsOptional()
  @IsEmail()
  buyerEmail?: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  buyerName?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PlaceOrderItemDto)
  items!: PlaceOrderItemDto[];
}

@Controller('api/orders')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly profit: ProfitService,
  ) {}

  // The website calls this endpoint to place an order.
  @Post()
  async place(@Body() body: PlaceOrderDto) {
    const result = await this.orders.placeOrder({
      channel: 'WEBSITE',
      channelOrderNo: body.clientOrderId,
      buyerEmail: body.buyerEmail,
      buyerName: body.buyerName,
      items: body.items,
    });

    return this.orders.getOrderView(result.orderId, result.created);
  }

  @Get(':id')
  async detail(@Param('id', ParseIntPipe) id: number) {
    return this.orders.getOrderView(id, false);
  }

  @Get(':id/profit')
  async profitOfOrder(@Param('id', ParseIntPipe) id: number) {
    return this.profit.computeOrderProfit(id);
  }
}
