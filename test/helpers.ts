import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { computeSignature } from '../src/common/webhook-signature';
import { sellPriceMyrCents } from '../src/domain/money';
import { PrismaService } from '../src/prisma/prisma.service';

export const WEBHOOK_SECRET = 'test-secret';

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = configureApp(moduleRef.createNestApplication());
  await app.init();
  return app;
}

export async function resetDb(prisma: PrismaService): Promise<void> {
  await prisma.$transaction([
    prisma.channelSyncJob.deleteMany(),
    prisma.delivery.deleteMany(),
    prisma.esimUnit.deleteMany(),
    prisma.refund.deleteMany(),
    prisma.orderItem.deleteMany(),
    prisma.order.deleteMany(),
    prisma.platformVariationMap.deleteMany(),
    prisma.variation.deleteMany(),
    prisma.listing.deleteMany(),
    prisma.providerProduct.deleteMany(),
    prisma.providerCall.deleteMany(),
    prisma.providerWebhookEvent.deleteMany(),
    prisma.appConfig.deleteMany(),
  ]);
}

export interface Fixture {
  listingId: number;
  variation1Id: number;
  variation2Id: number;
  price1: number;
  price2: number;
}

// Two data plans in one website listing.
//   product 1: 1GB / 7 Days, cost USD 10.00 -> price MYR 60.00 (6000 sen)
//   product 2: 10GB / 7 Days, cost USD 20.00 -> price MYR 120.00 (12000 sen)
export async function seedFixture(prisma: PrismaService): Promise<Fixture> {
  await prisma.appConfig.create({ data: { id: 1, markupPercent: 150, fxUsdMyrE4: 40000 } });

  const base = {
    planType: 'DATA_PACK',
    countryCodes: 'CN',
    usagePeriodDays: 7,
    validityPeriodDays: 60,
    dataLimited: true,
    highSpeedPerDayGb: null,
    unlimitedPerDay: false,
    cardType: 'K7',
    activeType: 'AUTO_ACTIVATE',
    ruleDesc: 'test data plan',
  };

  const product1 = await prisma.providerProduct.create({
    data: {
      ...base,
      productCode: 'A-TEST-1GB-7D',
      productName: 'Test 1GB/7 Days',
      dataTotalGb: 1,
      netPriceUsdCents: 1000,
    },
  });
  const product2 = await prisma.providerProduct.create({
    data: {
      ...base,
      productCode: 'A-TEST-10GB-7D',
      productName: 'Test 10GB/7 Days',
      dataTotalGb: 10,
      netPriceUsdCents: 2000,
    },
  });

  const listing = await prisma.listing.create({
    data: {
      channel: 'WEBSITE',
      countryCode: 'CN',
      planType: 'DATA_PACK',
      title: 'China Data Plan 1GB-10GB / 7 Days',
    },
  });

  const price1 = sellPriceMyrCents(1000, 150, 40000);
  const price2 = sellPriceMyrCents(2000, 150, 40000);

  const variation1 = await prisma.variation.create({
    data: {
      listingId: listing.id,
      providerProductId: product1.id,
      tier1Name: 'Data',
      tier1Value: '1GB',
      tier1Order: 1,
      tier2Name: 'Days',
      tier2Value: '7 Days',
      tier2Order: 7,
      priceMyrCents: price1,
    },
  });
  const variation2 = await prisma.variation.create({
    data: {
      listingId: listing.id,
      providerProductId: product2.id,
      tier1Name: 'Data',
      tier1Value: '10GB',
      tier1Order: 10,
      tier2Name: 'Days',
      tier2Value: '7 Days',
      tier2Order: 7,
      priceMyrCents: price2,
    },
  });

  return {
    listingId: listing.id,
    variation1Id: variation1.id,
    variation2Id: variation2.id,
    price1,
    price2,
  };
}

export function signBody(body: Record<string, unknown>): Record<string, unknown> {
  return { ...body, sign: computeSignature(body, WEBHOOK_SECRET) };
}

export function orderCreatedBody(input: {
  idempotencyKey: string;
  iccid: string;
  qrCode: string;
  providerOrderNo: string;
  code?: string;
  msg?: string;
  timestamp?: string;
}): Record<string, unknown> {
  const body: Record<string, any> = {
    code: input.code ?? '0000',
    msg: input.msg ?? 'success',
    timestamp: input.timestamp ?? '2025-11-10T14:26:05Z',
    data: {
      eventType: 1,
      businessType: 'ESIM',
      idempotencyKey: input.idempotencyKey,
    },
  };

  if ((input.code ?? '0000') === '0000') {
    body.data.orderInfo = {
      orderNo: input.providerOrderNo,
      channelOrderNo: 'WEB-TEST-1-1',
      iccid: input.iccid,
      qrCode: input.qrCode,
      imsi: '260036615121111',
      msisdn: '837383282',
      latestActivationTime: '2026-01-09T14:26:03Z',
      createdTime: '2025-11-10T14:26:04Z',
      orderType: 'MULTIPLEMONTHS_AUTO',
    };
  }

  return signBody(body);
}

export async function getUnits(prisma: PrismaService, orderId: number) {
  return prisma.esimUnit.findMany({
    where: { orderItem: { orderId } },
    orderBy: { id: 'asc' },
    include: { orderItem: true, delivery: true },
  });
}
