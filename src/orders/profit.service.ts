import { Injectable, NotFoundException } from '@nestjs/common';
import { BILLABLE_UNIT_STATUSES } from '../domain/constants';
import { usdCentsToMyrCents } from '../domain/money';
import { PrismaService } from '../prisma/prisma.service';

export interface ProfitLine {
  amountMyrCents: number;
  source: string;
  detail: string;
}

export interface OrderProfit {
  orderId: number;
  channel: string;
  channelOrderNo: string;
  currency: string;
  fxUsdMyrE4: number;
  revenue: ProfitLine;
  providerCost: ProfitLine;
  buyerRefunds: ProfitLine;
  providerCredits: ProfitLine;
  profitMyrCents: number;
  formula: string;
}

export interface ProfitReportRow {
  day: string;
  channel: string;
  countryCode: string;
  orders: number;
  revenueMyrCents: number;
  costMyrCents: number;
  buyerRefundMyrCents: number;
  providerCreditMyrCents: number;
  profitMyrCents: number;
}

// Profit for one order:
//
//   profit = revenue - provider cost - buyer refunds + provider credits
//
// Revenue comes from the channel report:
//   - Shopee: the escrow amount.
//   - Lazada: the finance transaction total.
//   - Website: the checkout total that we charged.
// Provider cost uses our netPrice in USD at the exchange rate stored on the
// order. Refunds keep two amounts: what the buyer got and what the provider
// credited back.
@Injectable()
export class ProfitService {
  constructor(private readonly prisma: PrismaService) {}

  async computeOrderProfit(orderId: number): Promise<OrderProfit> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: { include: { units: true } },
        refunds: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    const useEscrow = order.escrowMyrCents !== null;
    const revenueCents = useEscrow ? order.escrowMyrCents! : order.itemsTotalMyrCents;
    const revenueSource = useEscrow
      ? (order.escrowSource ?? 'channel.escrow')
      : 'website.checkout (itemsTotalMyrCents)';

    let costUsdCents = 0;
    for (const item of order.items) {
      const bought = item.units.filter((unit) => BILLABLE_UNIT_STATUSES.includes(unit.status)).length;
      costUsdCents += bought * item.unitCostUsdCents;
    }
    const costMyrCents = usdCentsToMyrCents(costUsdCents, order.fxUsdMyrE4);

    const buyerRefundCents = order.refunds
      .filter((refund) => refund.status !== 'CANCELLED')
      .reduce((sum, refund) => sum + refund.buyerAmountMyrCents, 0);

    const creditUsdCents = order.refunds.reduce(
      (sum, refund) => sum + (refund.providerCreditUsdCents ?? 0),
      0,
    );
    const creditMyrCents = usdCentsToMyrCents(creditUsdCents, order.fxUsdMyrE4);

    return {
      orderId: order.id,
      channel: order.channel,
      channelOrderNo: order.channelOrderNo,
      currency: order.currency,
      fxUsdMyrE4: order.fxUsdMyrE4,
      revenue: {
        amountMyrCents: revenueCents,
        source: revenueSource,
        detail: `MYR ${(revenueCents / 100).toFixed(2)}`,
      },
      providerCost: {
        amountMyrCents: costMyrCents,
        source: `provider netPrice USD ${(costUsdCents / 100).toFixed(2)} x fx ${(
          order.fxUsdMyrE4 / 10000
        ).toFixed(4)}`,
        detail: `USD ${(costUsdCents / 100).toFixed(2)} -> MYR ${(costMyrCents / 100).toFixed(2)}`,
      },
      buyerRefunds: {
        amountMyrCents: buyerRefundCents,
        source: 'refund.buyerAmountMyrCents',
        detail: `MYR ${(buyerRefundCents / 100).toFixed(2)}`,
      },
      providerCredits: {
        amountMyrCents: creditMyrCents,
        source: 'refund.providerCreditUsdCents x order fx',
        detail: `USD ${(creditUsdCents / 100).toFixed(2)} -> MYR ${(creditMyrCents / 100).toFixed(2)}`,
      },
      profitMyrCents: revenueCents - costMyrCents - buyerRefundCents + creditMyrCents,
      formula: 'revenue - provider cost - buyer refunds + provider credits',
    };
  }

  // The report I chose: profit by day, channel and country.
  // It answers two weekly questions: which channel earns money, and which
  // destination earns money.
  async profitReport(from: Date, to: Date): Promise<ProfitReportRow[]> {
    const orders = await this.prisma.order.findMany({
      where: { placedAt: { gte: from, lte: to } },
      include: {
        items: { include: { units: true, variation: { include: { listing: true } } } },
        refunds: {
          include: {
            units: {
              include: { orderItem: { include: { variation: { include: { listing: true } } } } },
            },
          },
        },
      },
      orderBy: { placedAt: 'asc' },
    });

    const rows = new Map<string, ProfitReportRow>();

    const getRow = (day: string, channel: string, countryCode: string): ProfitReportRow => {
      const key = `${day}|${channel}|${countryCode}`;
      let row = rows.get(key);
      if (!row) {
        row = {
          day,
          channel,
          countryCode,
          orders: 0,
          revenueMyrCents: 0,
          costMyrCents: 0,
          buyerRefundMyrCents: 0,
          providerCreditMyrCents: 0,
          profitMyrCents: 0,
        };
        rows.set(key, row);
      }
      return row;
    };

    for (const order of orders) {
      const day = order.placedAt.toISOString().slice(0, 10);
      const revenue = order.escrowMyrCents ?? order.itemsTotalMyrCents;
      const totalItems = order.items.reduce((sum, item) => sum + item.subtotalMyrCents, 0);

      for (const item of order.items) {
        const row = getRow(day, order.channel, item.variation.listing.countryCode);
        row.orders += 1;

        const share = totalItems > 0 ? item.subtotalMyrCents / totalItems : 1 / order.items.length;
        row.revenueMyrCents += Math.round(revenue * share);

        const bought = item.units.filter((unit) =>
          BILLABLE_UNIT_STATUSES.includes(unit.status),
        ).length;
        row.costMyrCents += usdCentsToMyrCents(bought * item.unitCostUsdCents, order.fxUsdMyrE4);
      }

      for (const refund of order.refunds) {
        if (refund.status === 'CANCELLED') continue;
        const countryCode =
          refund.units[0]?.orderItem.variation.listing.countryCode ?? 'UNKNOWN';
        const row = getRow(day, order.channel, countryCode);
        row.buyerRefundMyrCents += refund.buyerAmountMyrCents;
        if (refund.providerCreditUsdCents !== null) {
          row.providerCreditMyrCents += usdCentsToMyrCents(
            refund.providerCreditUsdCents,
            order.fxUsdMyrE4,
          );
        }
      }
    }

    for (const row of rows.values()) {
      row.profitMyrCents =
        row.revenueMyrCents - row.costMyrCents - row.buyerRefundMyrCents + row.providerCreditMyrCents;
    }

    return [...rows.values()].sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        a.channel.localeCompare(b.channel) ||
        a.countryCode.localeCompare(b.countryCode),
    );
  }
}
