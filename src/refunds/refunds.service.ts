import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { REFUND_STATUS, UNIT_STATUS, type Channel, type RefundSource } from '../domain/constants';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';

export interface RequestRefundInput {
  orderId?: number;
  channel?: Channel;
  channelOrderNo?: string;
  unitIds: number[];
  source: RefundSource;
  reason?: string;
  buyerAmountMyrCents: number;
  note?: string;
}

// Record a refund request.
//
// The provider has no refund API. An admin sends the request to provider
// support by hand and records the credit later with recordProviderCredit().
// This service does three things:
//   1. It stores what the buyer gets back (buyerAmountMyrCents).
//   2. It blocks the eSIM: status REFUND_PENDING, delivery revoked.
//   3. It stops a second refund for the same eSIM.
@Injectable()
export class RefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
  ) {}

  async requestRefund(input: RequestRefundInput) {
    if (input.unitIds.length === 0) {
      throw new BadRequestException('A refund needs at least one eSIM unit');
    }
    if (!Number.isInteger(input.buyerAmountMyrCents) || input.buyerAmountMyrCents < 0) {
      throw new BadRequestException('The buyer amount must be a positive integer in sen');
    }

    const order = input.orderId
      ? await this.prisma.order.findUnique({ where: { id: input.orderId } })
      : await this.prisma.order.findFirst({
          where: { channel: input.channel, channelOrderNo: input.channelOrderNo },
        });
    if (!order) throw new NotFoundException('Order not found');

    const units = await this.prisma.esimUnit.findMany({
      where: { id: { in: input.unitIds } },
      include: { orderItem: true },
    });
    if (units.length !== input.unitIds.length) {
      throw new NotFoundException('Some eSIM units do not exist');
    }

    for (const unit of units) {
      if (unit.orderItem.orderId !== order.id) {
        throw new BadRequestException(`eSIM unit ${unit.id} does not belong to order ${order.id}`);
      }
      if (unit.refundId !== null) {
        throw new ConflictException(`eSIM unit ${unit.id} already has a refund`);
      }
    }

    const refund = await this.prisma.$transaction(async (tx) => {
      const created = await tx.refund.create({
        data: {
          orderId: order.id,
          channel: order.channel,
          source: input.source,
          reason: input.reason,
          buyerAmountMyrCents: input.buyerAmountMyrCents,
          note: input.note,
          status: REFUND_STATUS.REQUESTED,
        },
      });

      for (const unit of units) {
        await tx.esimUnit.update({
          where: { id: unit.id },
          data: { status: UNIT_STATUS.REFUND_PENDING, refundId: created.id },
        });
        await tx.delivery.updateMany({
          where: { unitId: unit.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      return created;
    });

    await this.orders.recomputeOrderStatus(order.id);
    return this.getRefund(refund.id);
  }

  // The admin records what the provider credited back to our balance.
  // The value can be 0. It stays separate from the buyer amount.
  async recordProviderCredit(refundId: number, providerCreditUsdCents: number, note?: string) {
    if (!Number.isInteger(providerCreditUsdCents) || providerCreditUsdCents < 0) {
      throw new BadRequestException('The provider credit must be a positive integer in cents');
    }

    const refund = await this.prisma.refund.findUnique({
      where: { id: refundId },
      include: { units: true },
    });
    if (!refund) throw new NotFoundException('Refund not found');
    if (refund.status === REFUND_STATUS.CANCELLED) {
      throw new ConflictException('This refund is cancelled');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.refund.update({
        where: { id: refundId },
        data: {
          providerCreditUsdCents,
          providerCreditRecordedAt: new Date(),
          status: REFUND_STATUS.PROVIDER_CREDITED,
          note: note ?? refund.note,
        },
      });

      for (const unit of refund.units) {
        await tx.esimUnit.update({
          where: { id: unit.id },
          data: { status: UNIT_STATUS.REFUNDED },
        });
      }
    });

    await this.orders.recomputeOrderStatus(refund.orderId);
    return this.getRefund(refundId);
  }

  async getRefund(refundId: number) {
    const refund = await this.prisma.refund.findUnique({
      where: { id: refundId },
      include: { units: true },
    });
    if (!refund) throw new NotFoundException('Refund not found');
    return refund;
  }

  async list(filter: { orderId?: number; channel?: string }) {
    return this.prisma.refund.findMany({
      where: { orderId: filter.orderId, channel: filter.channel },
      include: { units: true },
      orderBy: { createdAt: 'desc' },
    });
  }
}
