import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Min,
} from 'class-validator';
import { REFUND_SOURCE, type Channel } from '../domain/constants';
import { RefundsService } from './refunds.service';

export class RequestRefundDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  orderId?: number;

  @IsOptional()
  @IsEnum(['WEBSITE', 'SHOPEE', 'LAZADA'])
  channel?: Channel;

  @IsOptional()
  @IsString()
  channelOrderNo?: string;

  @IsArray()
  @ArrayMinSize(1)
  @Type(() => Number)
  @IsInt({ each: true })
  unitIds!: number[];

  @IsEnum(REFUND_SOURCE)
  source!: (typeof REFUND_SOURCE)[number];

  @IsOptional()
  @IsString()
  @Length(1, 500)
  reason?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  buyerAmountMyrCents!: number;

  @IsOptional()
  @IsString()
  @Length(1, 1000)
  note?: string;
}

export class ProviderCreditDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  providerCreditUsdCents!: number;

  @IsOptional()
  @IsString()
  @Length(1, 1000)
  note?: string;
}

class ListRefundsQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  orderId?: number;

  @IsOptional()
  @IsEnum(['WEBSITE', 'SHOPEE', 'LAZADA'])
  channel?: Channel;
}

@Controller('api/refunds')
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  // A buyer, Shopee, Lazada or an admin starts a refund.
  @Post()
  async create(@Body() body: RequestRefundDto) {
    return this.refunds.requestRefund(body);
  }

  // The admin records what the provider credited back. The value can be 0.
  @Patch(':id/provider-credit')
  async credit(@Param('id', ParseIntPipe) id: number, @Body() body: ProviderCreditDto) {
    return this.refunds.recordProviderCredit(id, body.providerCreditUsdCents, body.note);
  }

  @Get()
  async list(@Query() query: ListRefundsQuery) {
    return this.refunds.list(query);
  }
}
