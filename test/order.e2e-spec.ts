import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { ProviderService } from '../src/provider/provider.service';
import type { Fixture } from './helpers';
import { createTestApp, getUnits, orderCreatedBody, resetDb, seedFixture, signBody } from './helpers';

describe('order handling', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let provider: ProviderService;
  let fixture: Fixture;

  beforeEach(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    provider = app.get(ProviderService);
    await resetDb(prisma);
    fixture = await seedFixture(prisma);
  });

  afterEach(async () => {
    await app.close();
  });

  async function placeWebsiteOrder(clientOrderId: string, quantity: number) {
    return request(app.getHttpServer())
      .post('/api/orders')
      .send({
        clientOrderId,
        buyerEmail: 'buyer@example.com',
        items: [{ variationId: fixture.variation1Id, quantity }],
      });
  }

  it('buys one eSIM for each unit and returns the same order for a retry', async () => {
    const first = await placeWebsiteOrder('WEB-TEST-1', 2);
    expect(first.status).toBe(201);
    expect(first.body.created).toBe(true);
    expect(first.body.items[0].units).toHaveLength(2);
    for (const unit of first.body.items[0].units) {
      expect(unit.status).toBe('REQUESTED');
    }

    // One create call for each unit.
    expect(provider.callCount).toBe(2);

    // The website sends the same clientOrderId again. This is a retry.
    const second = await placeWebsiteOrder('WEB-TEST-1', 2);
    expect(second.status).toBe(201);
    expect(second.body.created).toBe(false);
    expect(second.body.orderId).toBe(first.body.orderId);

    // No second eSIM and no second provider call.
    expect(provider.callCount).toBe(2);
    expect(await prisma.esimUnit.count()).toBe(2);
    expect(await prisma.order.count()).toBe(1);
  });

  it('issues the eSIM and delivers it when the provider webhook arrives', async () => {
    const response = await placeWebsiteOrder('WEB-TEST-2', 1);
    const orderId = response.body.orderId as number;
    const [unit] = await getUnits(prisma, orderId);

    const body = orderCreatedBody({
      idempotencyKey: unit.idempotencyKey,
      iccid: '8997250230000111194',
      qrCode: 'LPA:1$rsp.provider.example$7ADBC7BBD32B47438D0BB3F411111DB6',
      providerOrderNo: 'PV20251110111104020001',
    });

    const webhook = await request(app.getHttpServer()).post('/webhooks/provider').send(body);
    expect(webhook.status).toBe(201);
    expect(webhook.body).toEqual({ code: '0000', msg: 'success' });

    const stored = await prisma.esimUnit.findUniqueOrThrow({ where: { id: unit.id } });
    expect(stored.status).toBe('ISSUED');
    expect(stored.iccid).toBe('8997250230000111194');
    expect(stored.qrCodeLpa).toContain('LPA:1$');

    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe('COMPLETED');

    const delivery = await prisma.delivery.findUniqueOrThrow({ where: { unitId: unit.id } });
    expect(delivery.body).toContain('LPA:1$');
  });

  it('does no work when the same provider webhook arrives twice', async () => {
    const response = await placeWebsiteOrder('WEB-TEST-3', 1);
    const orderId = response.body.orderId as number;
    const [unit] = await getUnits(prisma, orderId);

    const body = orderCreatedBody({
      idempotencyKey: unit.idempotencyKey,
      iccid: '8997250230000111195',
      qrCode: 'LPA:1$rsp.provider.example$AAAABBBBCCCCDDDD',
      providerOrderNo: 'PV20251110111104020002',
    });

    await request(app.getHttpServer()).post('/webhooks/provider').send(body);
    const issued = await prisma.esimUnit.findUniqueOrThrow({ where: { id: unit.id } });

    // The provider retries the same event.
    const duplicate = await request(app.getHttpServer()).post('/webhooks/provider').send(body);
    expect(duplicate.status).toBe(201);
    expect(duplicate.body).toEqual({ code: '0000', msg: 'success' });

    const stored = await prisma.esimUnit.findUniqueOrThrow({ where: { id: unit.id } });
    expect(stored.issuedAt?.toISOString()).toBe(issued.issuedAt?.toISOString());
    expect(await prisma.delivery.count()).toBe(1);
    expect(await prisma.esimUnit.count()).toBe(1);
  });

  it('marks the unit FAILED when the provider reports a failed issue', async () => {
    const response = await placeWebsiteOrder('WEB-TEST-4', 1);
    const orderId = response.body.orderId as number;
    const [unit] = await getUnits(prisma, orderId);

    const body = orderCreatedBody({
      idempotencyKey: unit.idempotencyKey,
      iccid: '',
      qrCode: '',
      providerOrderNo: '',
      code: '5044',
      msg: 'no card available',
    });

    const webhook = await request(app.getHttpServer()).post('/webhooks/provider').send(body);
    expect(webhook.status).toBe(201);

    const stored = await prisma.esimUnit.findUniqueOrThrow({ where: { id: unit.id } });
    expect(stored.status).toBe('FAILED');
    expect(stored.failureCode).toBe('5044');

    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe('FAILED');
    expect(await prisma.delivery.count()).toBe(0);
  });

  it('rejects a provider webhook with a wrong signature', async () => {
    const response = await placeWebsiteOrder('WEB-TEST-5', 1);
    const orderId = response.body.orderId as number;
    const [unit] = await getUnits(prisma, orderId);

    const body = signBody({
      code: '0000',
      msg: 'success',
      timestamp: '2025-11-10T14:26:05Z',
      data: {
        eventType: 1,
        businessType: 'ESIM',
        idempotencyKey: unit.idempotencyKey,
        orderInfo: {
          orderNo: 'PV20251110111104020003',
          iccid: '8997250230000111196',
          qrCode: 'LPA:1$rsp.provider.example$FFFF',
        },
      },
    });
    body.sign = '00000000000000000000000000000000';

    const webhook = await request(app.getHttpServer()).post('/webhooks/provider').send(body);
    expect(webhook.status).toBe(401);

    const stored = await prisma.esimUnit.findUniqueOrThrow({ where: { id: unit.id } });
    expect(stored.status).toBe('REQUESTED');
    expect(stored.iccid).toBeNull();
  });
});
