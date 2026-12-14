import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import type { Fixture } from './helpers';
import { createTestApp, getUnits, orderCreatedBody, resetDb, seedFixture, signBody } from './helpers';

describe('refunds', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let fixture: Fixture;

  beforeEach(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    fixture = await seedFixture(prisma);
  });

  afterEach(async () => {
    await app.close();
  });

  // Place an order and let the provider issue every eSIM.
  async function placeIssuedOrder(quantity: number) {
    const response = await request(app.getHttpServer())
      .post('/api/orders')
      .send({
        clientOrderId: `WEB-REFUND-${quantity}`,
        buyerEmail: 'buyer@example.com',
        items: [{ variationId: fixture.variation1Id, quantity }],
      });

    const orderId = response.body.orderId as number;
    const units = await getUnits(prisma, orderId);

    for (const [index, unit] of units.entries()) {
      const body = orderCreatedBody({
        idempotencyKey: unit.idempotencyKey,
        iccid: `89972502300001112${index + 10}`,
        qrCode: `LPA:1$rsp.provider.example$UNIT${index}`,
        providerOrderNo: `PV-REFUND-${index}`,
      });
      await request(app.getHttpServer()).post('/webhooks/provider').send(body);
    }

    return { orderId, units: await getUnits(prisma, orderId) };
  }

  it('refunds one eSIM before activation and keeps the other eSIMs active', async () => {
    const { orderId, units } = await placeIssuedOrder(3);
    const target = units[0];

    const refund = await request(app.getHttpServer())
      .post('/api/refunds')
      .send({
        orderId,
        unitIds: [target.id],
        source: 'BUYER',
        reason: 'buyer cancelled before install',
        buyerAmountMyrCents: 3000,
      });

    expect(refund.status).toBe(201);
    expect(refund.body.buyerAmountMyrCents).toBe(3000);
    expect(refund.body.providerCreditUsdCents).toBeNull();

    const afterRequest = await getUnits(prisma, orderId);
    const refunding = afterRequest.find((unit) => unit.id === target.id)!;
    expect(refunding.status).toBe('REFUND_PENDING');
    expect(refunding.delivery?.revokedAt).not.toBeNull();

    // The other eSIMs stay active.
    const active = afterRequest.filter((unit) => unit.id !== target.id);
    expect(active.every((unit) => unit.status === 'ISSUED')).toBe(true);

    // The refunded eSIM is not shown again.
    const orderResponse = await request(app.getHttpServer()).get(`/api/orders/${orderId}`);
    const shown = orderResponse.body.items[0].units.find(
      (unit: { id: number }) => unit.id === target.id,
    );
    expect(shown.installString).toBeNull();

    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe('PARTIAL_REFUND');

    // The admin records what the provider credited back.
    const credit = await request(app.getHttpServer())
      .patch(`/api/refunds/${refund.body.id}/provider-credit`)
      .send({ providerCreditUsdCents: 500 });
    expect(credit.status).toBe(200);
    expect(credit.body.status).toBe('PROVIDER_CREDITED');

    const finalUnits = await getUnits(prisma, orderId);
    expect(finalUnits.find((unit) => unit.id === target.id)!.status).toBe('REFUNDED');
  });

  it('records a refund after some days of use and accepts a provider credit of 0', async () => {
    const { orderId, units } = await placeIssuedOrder(1);
    const target = units[0];

    // The provider says the eSIM is in use.
    const statusBody = signBody({
      code: '0000',
      msg: 'success',
      timestamp: '2025-11-12T10:30:00Z',
      data: {
        eventType: 5,
        businessType: 'ESIM',
        data: [
          {
            orderNo: 'PV-REFUND-0',
            iccid: target.iccid,
            orderStatus: 'INUSE',
            statusChangeTime: '2025-11-12T10:30:00Z',
          },
        ],
      },
    });
    await request(app.getHttpServer()).post('/webhooks/provider').send(statusBody);

    const refund = await request(app.getHttpServer())
      .post('/api/refunds')
      .send({
        orderId,
        unitIds: [target.id],
        source: 'ADMIN',
        reason: 'buyer used the plan for 2 days',
        buyerAmountMyrCents: 3000,
      });
    expect(refund.status).toBe(201);

    const credit = await request(app.getHttpServer())
      .patch(`/api/refunds/${refund.body.id}/provider-credit`)
      .send({ providerCreditUsdCents: 0 });
    expect(credit.status).toBe(200);
    expect(credit.body.status).toBe('PROVIDER_CREDITED');
    expect(credit.body.providerCreditUsdCents).toBe(0);

    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe('REFUNDED');
  });

  it('shows buyer amount, provider credit and profit as separate numbers', async () => {
    const { orderId, units } = await placeIssuedOrder(3);

    const refund = await request(app.getHttpServer())
      .post('/api/refunds')
      .send({
        orderId,
        unitIds: [units[0].id],
        source: 'SHOPEE',
        reason: 'partial refund',
        buyerAmountMyrCents: 3000,
      });

    await request(app.getHttpServer())
      .patch(`/api/refunds/${refund.body.id}/provider-credit`)
      .send({ providerCreditUsdCents: 500 });

    const profit = await request(app.getHttpServer()).get(`/api/orders/${orderId}/profit`);
    const body = profit.body;

    // Revenue 3 x 60.00 MYR = 180.00 MYR
    expect(body.revenue.amountMyrCents).toBe(18000);
    // Cost 3 x USD 10.00 = USD 30.00 -> 120.00 MYR at fx 4.00
    expect(body.providerCost.amountMyrCents).toBe(12000);
    // Buyer got 30.00 MYR back.
    expect(body.buyerRefunds.amountMyrCents).toBe(3000);
    // Provider credited USD 5.00 -> 20.00 MYR.
    expect(body.providerCredits.amountMyrCents).toBe(2000);
    // 180.00 - 120.00 - 30.00 + 20.00 = 50.00 MYR
    expect(body.profitMyrCents).toBe(5000);
    expect(body.providerCost.source).toContain('netPrice');
    expect(body.buyerRefunds.source).toContain('buyerAmount');
  });

  it('refuses a second refund for the same eSIM', async () => {
    const { orderId, units } = await placeIssuedOrder(1);
    const payload = {
      orderId,
      unitIds: [units[0].id],
      source: 'BUYER',
      buyerAmountMyrCents: 1000,
    };

    const first = await request(app.getHttpServer()).post('/api/refunds').send(payload);
    expect(first.status).toBe(201);

    const second = await request(app.getHttpServer()).post('/api/refunds').send(payload);
    expect(second.status).toBe(409);
    expect(await prisma.refund.count()).toBe(1);
  });

  it('marks the whole order REFUNDED when every eSIM is refunded', async () => {
    const { orderId, units } = await placeIssuedOrder(2);

    const refund = await request(app.getHttpServer())
      .post('/api/refunds')
      .send({
        orderId,
        unitIds: units.map((unit) => unit.id),
        source: 'BUYER',
        reason: 'buyer cancelled',
        buyerAmountMyrCents: 12000,
      });
    expect(refund.status).toBe(201);

    await request(app.getHttpServer())
      .patch(`/api/refunds/${refund.body.id}/provider-credit`)
      .send({ providerCreditUsdCents: 2000 });

    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe('REFUNDED');
    expect(await prisma.delivery.count({ where: { revokedAt: null } })).toBe(0);
  });
});
