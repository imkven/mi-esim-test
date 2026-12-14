import { Body, Controller, Post, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { config } from '../config';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { verifySignature } from '../common/webhook-signature';

type ProviderBody = Record<string, any>;

// Dedupe key. The provider retries the same event, so the key describes the
// event and not the delivery attempt.
function eventKey(body: ProviderBody): string {
  const type = Number(body?.data?.eventType ?? 0);
  const data = body?.data ?? {};

  if (type === 1) return `1:${data.idempotencyKey ?? 'unknown'}`;
  if (type === 4) {
    const entries: ProviderBody[] = data.data ?? [];
    return `4:${entries.map((entry) => `${entry.iccid}:${entry.state}:${entry.updateTime ?? ''}`).join('|')}`;
  }
  if (type === 5) {
    const entries: ProviderBody[] = data.data ?? [];
    return `5:${entries
      .map((entry) => `${entry.orderNo ?? entry.iccid}:${entry.orderStatus}:${entry.statusChangeTime ?? ''}`)
      .join('|')}`;
  }

  return `x:${createHash('sha1').update(JSON.stringify(body)).digest('hex')}`;
}

@Controller('webhooks')
export class ProviderWebhookController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
  ) {}

  // The provider posts every eSIM event here (eventType 1, 4 and 5).
  // The reply must be exactly {"code":"0000","msg":"success"} and must arrive
  // in less than 10 seconds, also for an event that we do not know.
  @Post('provider')
  async handle(@Body() body: ProviderBody) {
    const sign = typeof body.sign === 'string' ? body.sign : undefined;
    const valid = verifySignature(body, config.providerWebhookSecret, sign);
    const key = eventKey(body);

    // Store the event first. The unique key is the idempotency lock.
    try {
      await this.prisma.providerWebhookEvent.create({
        data: {
          eventKey: key,
          eventType: Number(body?.data?.eventType ?? 0),
          signature: sign,
          signatureValid: valid,
          payload: JSON.stringify(body),
        },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        return { code: '0000', msg: 'success' };
      }
      throw error;
    }

    if (!valid) {
      await this.prisma.providerWebhookEvent.update({
        where: { eventKey: key },
        data: { error: 'invalid signature' },
      });
      throw new UnauthorizedException({ code: '1004', msg: 'invalid signature' });
    }

    try {
      const type = Number(body?.data?.eventType ?? 0);
      if (type === 1) {
        await this.orders.handleProviderOrderCreated(body as never);
      } else if (type === 4) {
        await this.orders.handleProfileStatusEvent(body?.data?.data ?? []);
      } else if (type === 5) {
        await this.orders.handleOrderStatusEvent(body?.data?.data ?? []);
      }

      await this.prisma.providerWebhookEvent.update({
        where: { eventKey: key },
        data: { processedAt: new Date() },
      });
    } catch (error) {
      await this.prisma.providerWebhookEvent.update({
        where: { eventKey: key },
        data: { error: (error as Error).message },
      });
      // Answer success anyway. The event is stored and can be replayed.
      // A provider retry must not fail because of our internal problem.
    }

    return { code: '0000', msg: 'success' };
  }
}
