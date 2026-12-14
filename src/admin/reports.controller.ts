import { Controller, Get, Query } from '@nestjs/common';
import { IsOptional, IsString } from 'class-validator';
import { ProfitService } from '../orders/profit.service';

class ProfitQuery {
  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;
}

@Controller('api/reports')
export class ReportsController {
  constructor(private readonly profit: ProfitService) {}

  // Report I chose: profit by day, channel and country.
  @Get('profit')
  async profitReport(@Query() query: ProfitQuery) {
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from
      ? new Date(query.from)
      : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);

    const rows = await this.profit.profitReport(from, to);

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      totals: rows.reduce(
        (sum, row) => ({
          revenueMyrCents: sum.revenueMyrCents + row.revenueMyrCents,
          costMyrCents: sum.costMyrCents + row.costMyrCents,
          buyerRefundMyrCents: sum.buyerRefundMyrCents + row.buyerRefundMyrCents,
          providerCreditMyrCents: sum.providerCreditMyrCents + row.providerCreditMyrCents,
          profitMyrCents: sum.profitMyrCents + row.profitMyrCents,
        }),
        {
          revenueMyrCents: 0,
          costMyrCents: 0,
          buyerRefundMyrCents: 0,
          providerCreditMyrCents: 0,
          profitMyrCents: 0,
        },
      ),
      rows,
    };
  }
}
