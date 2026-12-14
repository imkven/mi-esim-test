import { Body, Controller, Logger, Post, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { config } from '../config';
import { OrdersService } from '../orders/orders.service';
import { verifySignature } from '../common/webhook-signature';

type ProviderBody = Record<string, any>;

@Controller('webhooks')
export class ProviderWebhookController {
  private readonly logger = new Logger(ProviderWebhookController.name);

  constructor(private readonly orders: OrdersService) {}

  // The provider posts every eSIM event here (eventType 1, 4 and 5).
  //
  // Duplicate safety comes from the eSIM unit, not from an event table:
  //   - a unit in a final state ignores a new event,
  //   - the delivery row is unique for each unit,
  //   - events 4 and 5 write the same value again.
  //
  // The provider retry is the queue. If our handler fails, the answer is 503
  // and the provider sends the event again. If we cannot find the order, the
  // answer is still 0000, because no retry can help.
  @Post('provider')
  async handle(@Body() body: ProviderBody) {
    const sign = typeof body.sign === 'string' ? body.sign : undefined;
    if (!verifySignature(body, config.providerWebhookSecret, sign)) {
      throw new UnauthorizedException({ code: '1004', msg: 'invalid signature' });
    }

    const type = Number(body?.data?.eventType ?? 0);

    try {
      if (type === 1) {
        await this.orders.handleProviderOrderCreated(body as never);
      } else if (type === 4) {
        await this.orders.handleProfileStatusEvent(body?.data?.data ?? []);
      } else if (type === 5) {
        await this.orders.handleOrderStatusEvent(body?.data?.data ?? []);
      }
    } catch (error) {
      this.logger.error(
        `Provider event ${type} failed: ${(error as Error).message}`,
        (error as Error).stack,
      );
      // A non-zero answer makes the provider retry the same event.
      throw new ServiceUnavailableException({ code: '2000', msg: 'retry later' });
    }

    return { code: '0000', msg: 'success' };
  }
}
