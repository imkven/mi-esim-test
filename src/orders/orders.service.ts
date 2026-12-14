import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ORDER_STATUS, UNIT_STATUS, type Channel } from '../domain/constants';
import { sellPriceMyrCents } from '../domain/money';
import { PrismaService } from '../prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import {
  ProviderBusinessError,
  ProviderService,
  ProviderUnknownError,
} from '../provider/provider.service';

export interface PlaceOrderItemInput {
  variationId: number;
  quantity: number;
}

export interface PlaceOrderInput {
  channel: Channel;
  channelOrderNo?: string;
  externalOrderNo?: string;
  buyerEmail?: string;
  buyerName?: string;
  escrowMyrCents?: number;
  escrowSource?: string;
  items: PlaceOrderItemInput[];
}

const CHANNEL_PREFIX: Record<Channel, string> = {
  WEBSITE: 'WEB',
  SHOPEE: 'SHP',
  LAZADA: 'LZD',
};

const FINAL_UNIT_STATES: string[] = [
  UNIT_STATUS.ISSUED,
  UNIT_STATUS.FAILED,
  UNIT_STATUS.REFUND_PENDING,
  UNIT_STATUS.REFUNDED,
];

function makeChannelOrderNo(channel: Channel): string {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const tail = Math.floor(Math.random() * 1000)
    .toString()
    .padStart(3, '0');
  return `${CHANNEL_PREFIX[channel]}-${stamp}-${tail}`;
}

interface ProviderOrderCreatedBody {
  code: string;
  msg?: string;
  data?: {
    idempotencyKey?: string;
    orderInfo?: {
      orderNo: string;
      channelOrderNo?: string;
      iccid: string;
      qrCode: string;
      imsi?: string;
      msisdn?: string;
      latestActivationTime?: string;
      createdTime?: string;
      orderType?: string;
    };
  };
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly provider: ProviderService,
  ) {}

  // Place one order and buy one eSIM for each unit.
  //
  // Safety rule: the order, the items and the units go to the database in one
  // transaction before any provider call. A provider webhook can arrive at any
  // moment, so the row that it must find already exists.
  async placeOrder(input: PlaceOrderInput): Promise<{ orderId: number; created: boolean }> {
    if (input.items.length === 0) throw new BadRequestException('An order needs at least one item');

    const channelOrderNo = input.channelOrderNo ?? makeChannelOrderNo(input.channel);

    const existing = await this.prisma.order.findUnique({
      where: { channel_channelOrderNo: { channel: input.channel, channelOrderNo } },
    });
    if (existing) return { orderId: existing.id, created: false };

    const pricing = await this.pricing.getPricing();
    const variations = await this.prisma.variation.findMany({
      where: { id: { in: input.items.map((item) => item.variationId) } },
      include: { providerProduct: true },
    });

    const priceByVariation = new Map<number, { price: number; cost: number }>();
    for (const variation of variations) {
      const price = variation.priceOverridden
        ? variation.priceMyrCents
        : sellPriceMyrCents(
            variation.providerProduct.netPriceUsdCents,
            pricing.markupPercent,
            pricing.fxUsdMyrE4,
          );
      priceByVariation.set(variation.id, {
        price,
        cost: variation.providerProduct.netPriceUsdCents,
      });
    }

    for (const item of input.items) {
      if (!priceByVariation.has(item.variationId)) {
        throw new BadRequestException(`Variation ${item.variationId} does not exist`);
      }
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        throw new BadRequestException(`Quantity for variation ${item.variationId} must be positive`);
      }
    }

    let itemsTotal = 0;
    const itemRows = input.items.map((item) => {
      const priced = priceByVariation.get(item.variationId)!;
      const subtotal = priced.price * item.quantity;
      itemsTotal += subtotal;
      return {
        variationId: item.variationId,
        quantity: item.quantity,
        unitPriceMyrCents: priced.price,
        unitCostUsdCents: priced.cost,
        subtotalMyrCents: subtotal,
      };
    });

    const order = await this.prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          channel: input.channel,
          channelOrderNo,
          externalOrderNo: input.externalOrderNo,
          buyerEmail: input.buyerEmail,
          buyerName: input.buyerName,
          status: ORDER_STATUS.NEW,
          fxUsdMyrE4: pricing.fxUsdMyrE4,
          itemsTotalMyrCents: itemsTotal,
          escrowMyrCents: input.escrowMyrCents,
          escrowSource: input.escrowSource,
          items: { create: itemRows },
        },
        include: { items: true },
      });

      for (const item of created.items) {
        for (let index = 0; index < item.quantity; index += 1) {
          await tx.esimUnit.create({
            data: {
              orderItemId: item.id,
              unitIndex: index,
              idempotencyKey: this.provider.newIdempotencyKey(),
              status: UNIT_STATUS.PENDING,
            },
          });
        }
      }

      return created;
    });

    await this.requestProviderOrders(order.id);
    return { orderId: order.id, created: true };
  }

  // Buy the eSIM for every unit that is still PENDING. A retry uses the stored
  // idempotency key, so the provider never sells a second eSIM for the unit.
  async requestProviderOrders(orderId: number): Promise<void> {
    const units = await this.prisma.esimUnit.findMany({
      where: { orderItem: { orderId }, status: UNIT_STATUS.PENDING },
      include: {
        orderItem: { include: { variation: { include: { providerProduct: true } }, order: true } },
      },
    });

    for (const unit of units) {
      const order = unit.orderItem.order;
      try {
        const result = await this.provider.createOrder({
          productCode: unit.orderItem.variation.providerProduct.productCode,
          channelOrderNo: `${order.channelOrderNo}-${unit.unitIndex + 1}`.slice(0, 100),
          idempotencyKey: unit.idempotencyKey,
          email: order.buyerEmail ?? undefined,
        });

        await this.prisma.esimUnit.update({
          where: { id: unit.id },
          data: {
            status: UNIT_STATUS.REQUESTED,
            providerOrderNo: result.providerOrderNo,
            requestedAt: new Date(),
            failureMessage: null,
          },
        });
      } catch (error) {
        if (error instanceof ProviderUnknownError) {
          // Keep the unit PENDING. The retry uses the same key.
          await this.prisma.esimUnit.update({
            where: { id: unit.id },
            data: { failureMessage: `retry later: ${error.message}` },
          });
          continue;
        }

        const code = error instanceof ProviderBusinessError ? error.code : 'UNKNOWN';
        await this.prisma.esimUnit.update({
          where: { id: unit.id },
          data: {
            status: UNIT_STATUS.FAILED,
            failureCode: code,
            failureMessage: error instanceof Error ? error.message : 'unknown error',
          },
        });
      }
    }

    await this.recomputeOrderStatus(orderId);
  }

  // Stub delivery. The real system sends email or a chat message here.
  async deliverUnit(unitId: number): Promise<void> {
    const unit = await this.prisma.esimUnit.findUnique({
      where: { id: unitId },
      include: { orderItem: { include: { order: true } }, delivery: true },
    });
    if (!unit) return;
    // A refunded or refunding eSIM must never be delivered.
    if (unit.refundId !== null) return;
    if (unit.status !== UNIT_STATUS.ISSUED) return;
    if (unit.delivery && !unit.delivery.revokedAt) return;

    const recipient = unit.orderItem.order.buyerEmail ?? 'buyer@example.com';
    const body = [
      'Your eSIM is ready.',
      `ICCID: ${unit.iccid ?? '-'}`,
      `Install string: ${unit.qrCodeLpa ?? '-'}`,
    ].join('\n');

    await this.prisma.delivery.upsert({
      where: { unitId: unit.id },
      create: {
        unitId: unit.id,
        channel: 'EMAIL',
        recipient,
        subject: 'Your eSIM is ready',
        body,
      },
      update: { recipient, body, revokedAt: null, sentAt: new Date() },
    });

    await this.prisma.esimUnit.update({
      where: { id: unit.id },
      data: { deliveredAt: new Date() },
    });
  }

  async recomputeOrderStatus(orderId: number): Promise<void> {
    const units = await this.prisma.esimUnit.findMany({
      where: { orderItem: { orderId } },
    });
    if (units.length === 0) return;

    const count = (status: string) => units.filter((unit) => unit.status === status).length;
    const issued = count(UNIT_STATUS.ISSUED);
    const failed = count(UNIT_STATUS.FAILED);
    const refunded = count(UNIT_STATUS.REFUNDED);
    const refundPending = count(UNIT_STATUS.REFUND_PENDING);
    const pending = count(UNIT_STATUS.PENDING) + count(UNIT_STATUS.REQUESTED);

    let status: string = ORDER_STATUS.PROCESSING;

    if (refundPending > 0) status = ORDER_STATUS.PARTIAL_REFUND;
    else if (refunded === units.length) status = ORDER_STATUS.REFUNDED;
    else if (pending === 0 && failed === units.length) status = ORDER_STATUS.FAILED;
    else if (pending === 0 && issued + refunded === units.length) {
      status = refunded > 0 ? ORDER_STATUS.PARTIAL_REFUND : ORDER_STATUS.COMPLETED;
    }

    await this.prisma.order.update({ where: { id: orderId }, data: { status } });
  }

  // eventType = 1. The eSIM is issued, or the issue failed.
  // Idempotent: a second event for a unit in a final state does nothing.
  async handleProviderOrderCreated(body: ProviderOrderCreatedBody): Promise<void> {
    const key = body.data?.idempotencyKey;
    if (!key) return;

    const unit = await this.prisma.esimUnit.findUnique({
      where: { idempotencyKey: key },
      include: { orderItem: true },
    });
    if (!unit) return;
    if (FINAL_UNIT_STATES.includes(unit.status)) {
      // A previous attempt can set ISSUED and then fail to deliver. The
      // provider retry must repair this, so try the delivery again.
      if (unit.status === UNIT_STATUS.ISSUED) await this.deliverUnit(unit.id);
      return;
    }

    const info = body.data?.orderInfo;
    if (body.code === '0000' && info) {
      await this.prisma.esimUnit.update({
        where: { id: unit.id },
        data: {
          status: UNIT_STATUS.ISSUED,
          providerOrderNo: info.orderNo,
          iccid: info.iccid,
          qrCodeLpa: info.qrCode,
          imsi: info.imsi,
          msisdn: info.msisdn,
          latestActivationTime: info.latestActivationTime ? new Date(info.latestActivationTime) : null,
          providerStatus: 'NOTACTIVE',
          issuedAt: new Date(),
          failureCode: null,
          failureMessage: null,
        },
      });
      await this.deliverUnit(unit.id);
    } else {
      await this.prisma.esimUnit.update({
        where: { id: unit.id },
        data: {
          status: UNIT_STATUS.FAILED,
          failureCode: body.code,
          failureMessage: body.msg ?? 'issue failed',
        },
      });
    }

    await this.recomputeOrderStatus(unit.orderItem.orderId);
  }

  // eventType = 4. Install and profile state change.
  async handleProfileStatusEvent(
    entries: Array<{ iccid: string; state: string; installTime?: string }>,
  ): Promise<void> {
    for (const entry of entries) {
      await this.prisma.esimUnit.updateMany({
        where: { iccid: entry.iccid },
        data: { profileStatus: entry.state },
      });
    }
  }

  // eventType = 5. Provider order status change.
  async handleOrderStatusEvent(
    entries: Array<{ orderNo?: string; iccid?: string; orderStatus: string }>,
  ): Promise<void> {
    for (const entry of entries) {
      await this.prisma.esimUnit.updateMany({
        where: entry.orderNo ? { providerOrderNo: entry.orderNo } : { iccid: entry.iccid },
        data: { providerStatus: entry.orderStatus },
      });
    }
  }

  // The API view. A refunded eSIM hides its install string.
  async getOrderView(orderId: number, created: boolean) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            units: { include: { delivery: true } },
            variation: { include: { listing: true } },
          },
        },
        refunds: { include: { units: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    const serializeUnit = (unit: {
      id: number;
      status: string;
      iccid: string | null;
      qrCodeLpa: string | null;
      providerStatus: string | null;
      profileStatus: string | null;
      deliveredAt: Date | null;
      failureCode: string | null;
      delivery?: { revokedAt: Date | null } | null;
    }) => {
      const blocked =
        unit.status === UNIT_STATUS.REFUND_PENDING || unit.status === UNIT_STATUS.REFUNDED;
      return {
        id: unit.id,
        status: unit.status,
        iccid: blocked ? null : unit.iccid,
        installString: blocked ? null : unit.qrCodeLpa,
        providerStatus: unit.providerStatus,
        profileStatus: unit.profileStatus,
        deliveredAt: unit.deliveredAt,
        deliveryRevoked: Boolean(unit.delivery?.revokedAt),
        failureCode: unit.failureCode,
      };
    };

    return {
      created,
      orderId: order.id,
      channel: order.channel,
      channelOrderNo: order.channelOrderNo,
      status: order.status,
      buyerEmail: order.buyerEmail,
      itemsTotalMyrCents: order.itemsTotalMyrCents,
      escrowMyrCents: order.escrowMyrCents,
      escrowSource: order.escrowSource,
      items: order.items.map((item) => ({
        orderItemId: item.id,
        variationId: item.variationId,
        listingTitle: item.variation.listing.title,
        variation: `${item.variation.tier1Value} / ${item.variation.tier2Value}`,
        quantity: item.quantity,
        unitPriceMyrCents: item.unitPriceMyrCents,
        units: item.units.map(serializeUnit),
      })),
      refunds: order.refunds,
    };
  }
}
