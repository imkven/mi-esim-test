// Allowed string values. SQLite does not support Prisma enums, so the schema
// uses strings and this file is the single source of truth.

export const CHANNELS = ['WEBSITE', 'SHOPEE', 'LAZADA'] as const;
export type Channel = (typeof CHANNELS)[number];

export const PLAN_TYPES = ['DAILY_PACK', 'DATA_PACK'] as const;
export type PlanType = (typeof PLAN_TYPES)[number];

export const UNIT_STATUS = {
  PENDING: 'PENDING',
  REQUESTED: 'REQUESTED',
  ISSUED: 'ISSUED',
  FAILED: 'FAILED',
  REFUND_PENDING: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
} as const;
export type UnitStatus = (typeof UNIT_STATUS)[keyof typeof UNIT_STATUS];

export const ORDER_STATUS = {
  NEW: 'NEW',
  PROCESSING: 'PROCESSING',
  COMPLETED: 'COMPLETED',
  PARTIAL_REFUND: 'PARTIAL_REFUND',
  REFUNDED: 'REFUNDED',
  FAILED: 'FAILED',
} as const;
export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];

export const REFUND_STATUS = {
  REQUESTED: 'REQUESTED',
  PROVIDER_CREDITED: 'PROVIDER_CREDITED',
  CANCELLED: 'CANCELLED',
} as const;

export const REFUND_SOURCE = ['BUYER', 'SHOPEE', 'LAZADA', 'ADMIN'] as const;
export type RefundSource = (typeof REFUND_SOURCE)[number];

// A unit in one of these states was bought from the provider. The company
// paid the provider cost for it.
export const BILLABLE_UNIT_STATUSES: string[] = [
  UNIT_STATUS.REQUESTED,
  UNIT_STATUS.ISSUED,
  UNIT_STATUS.REFUND_PENDING,
  UNIT_STATUS.REFUNDED,
];

export const COUNTRY_NAMES: Record<string, string> = {
  CN: 'China',
  TH: 'Thailand',
  SG: 'Singapore',
  VN: 'Vietnam',
  HKMO: 'Hong Kong & Macau',
};

// The provider sends countryCodeList as an array. The grouping key joins it.
export function countryKey(countryCodes: string[]): string {
  const codes = countryCodes.join(',');
  return codes === 'HK,MO' ? 'HKMO' : codes;
}
