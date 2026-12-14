import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { config } from '../config';

export interface CreateOrderInput {
  productCode: string;
  channelOrderNo: string;
  idempotencyKey: string;
  email?: string;
}

export interface CreateOrderResult {
  providerOrderNo: string;
}

// The provider answered and refused the order. A retry will not help.
export class ProviderBusinessError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ProviderBusinessError';
  }
}

// Timeout or "retry later" code. The order may exist. Keep the same
// idempotency key and try again.
export class ProviderUnknownError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderUnknownError';
  }
}

interface ProviderEnvelope {
  code: string;
  msg: string;
  subCode?: string;
  subMsg?: string;
  data?: Record<string, unknown>;
}

export interface ProviderClient {
  createOrder(input: CreateOrderInput): Promise<CreateOrderResult>;
}

// The in-process stub. It copies the provider rules that matter:
// one call buys one eSIM, and the same idempotency key returns the same
// provider order number.
//
// The ledger stays in memory. The real provider owns this state, so the
// database has no table for it. The call log lets a test or a demo prove that
// one unit makes one call.
export class FakeProviderClient implements ProviderClient {
  private readonly orderNoByKey = new Map<string, string>();
  private readonly calls: CreateOrderInput[] = [];

  async createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    const existing = this.orderNoByKey.get(input.idempotencyKey);
    if (existing) return { providerOrderNo: existing };

    const providerOrderNo = `PV${Date.now()}${Math.floor(Math.random() * 10000)
      .toString()
      .padStart(4, '0')}`;

    this.orderNoByKey.set(input.idempotencyKey, providerOrderNo);
    this.calls.push(input);

    return { providerOrderNo };
  }

  get callCount(): number {
    return this.calls.length;
  }

  get callLog(): readonly CreateOrderInput[] {
    return this.calls;
  }
}

// The real client. The provider is asynchronous: createOrder returns only the
// provider order number. The eSIM arrives on the webhook.
export class HttpProviderClient implements ProviderClient {
  private token: string | null = null;
  private tokenExpiresAt = 0;

  private async getToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiresAt) return this.token;

    const response = await this.post('/oauth/token', {
      accountId: config.providerAccountId,
      secret: config.providerSecret,
    });
    if (response.code !== '0000') throw new ProviderUnknownError(response.msg);

    const data = response.data as { accessToken: string; expires: number };
    this.token = data.accessToken;
    this.tokenExpiresAt = Date.now() + data.expires * 1000 - 60_000;
    return this.token;
  }

  private async post(path: string, body: Record<string, unknown>): Promise<ProviderEnvelope> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(`${config.providerBaseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json;charset=UTF-8',
          Authorization: `Bearer ${this.token ?? ''}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      return (await response.json()) as ProviderEnvelope;
    } finally {
      clearTimeout(timer);
    }
  }

  async createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    await this.getToken();

    let response: ProviderEnvelope;
    try {
      response = await this.post('/eSIMApi/v2/order/create', {
        productCode: input.productCode,
        channelOrderNo: input.channelOrderNo,
        idempotencyKey: input.idempotencyKey,
        email: input.email,
      });
    } catch (error) {
      throw new ProviderUnknownError(`network failure: ${(error as Error).message}`);
    }

    if (response.code === '2003' || response.code === '2004') {
      this.token = null;
      throw new ProviderUnknownError('token expired, retry with a new token');
    }
    if (response.code === '0000') {
      const data = response.data as { orderNo: string };
      return { providerOrderNo: data.orderNo };
    }
    if (['5000', '2000', '0429'].includes(response.code)) {
      throw new ProviderUnknownError(`code ${response.code}: ${response.msg}`);
    }
    throw new ProviderBusinessError(
      response.subCode ?? response.code,
      response.subMsg ?? response.msg,
    );
  }
}

@Injectable()
export class ProviderService {
  private readonly client: ProviderClient;

  constructor() {
    this.client = config.providerMode === 'http' ? new HttpProviderClient() : new FakeProviderClient();
  }

  createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    return this.client.createOrder(input);
  }

  // Number of provider calls in this process. The HTTP client keeps its log at
  // the provider, so it always answers 0 here.
  get callCount(): number {
    return this.client instanceof FakeProviderClient ? this.client.callCount : 0;
  }

  newIdempotencyKey(): string {
    return randomUUID();
  }
}
