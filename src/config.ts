import 'dotenv/config';

function int(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : fallback;
}

export const config = {
  port: int(process.env.PORT, 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'file:./dev.db',

  // Pricing defaults. The seed copies them into AppConfig, and AppConfig wins.
  markupPercent: int(process.env.MARKUP_PERCENT, 150),
  fxUsdMyrE4: int(process.env.FX_USD_MYR_E4, 40000),

  // fake | http
  providerMode: (process.env.PROVIDER_MODE ?? 'fake') as 'fake' | 'http',
  providerBaseUrl: process.env.PROVIDER_BASE_URL ?? 'https://provider.example.com/openapi',
  providerAccountId: process.env.PROVIDER_ACCOUNT_ID ?? 'CHANNEL_001',
  providerSecret: process.env.PROVIDER_SECRET ?? 'change-me',

  providerWebhookSecret: process.env.PROVIDER_WEBHOOK_SECRET ?? 'test-secret',

  shopeePartnerId: process.env.SHOPEE_PARTNER_ID ?? '',
  shopeePartnerKey: process.env.SHOPEE_PARTNER_KEY ?? '',
  lazadaAppKey: process.env.LAZADA_APP_KEY ?? '',
  lazadaAppSecret: process.env.LAZADA_APP_SECRET ?? '',
};
