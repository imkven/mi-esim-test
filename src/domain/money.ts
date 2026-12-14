// Money helpers. Every value is an integer in cents or sen.
//
// Price rule from the assignment:
//   sell MYR = provider netPrice USD x markup x fx
//   default markup = 1.5, default fx = 4.00 MYR for 1 USD.
//
// fxUsdMyrE4 stores the rate with 4 decimal places. 40000 = 4.0000.

export function sellPriceMyrCents(
  costUsdCents: number,
  markupPercent: number,
  fxUsdMyrE4: number,
): number {
  return Math.round((costUsdCents * markupPercent * fxUsdMyrE4) / (100 * 10000));
}

export function usdCentsToMyrCents(usdCents: number, fxUsdMyrE4: number): number {
  return Math.round((usdCents * fxUsdMyrE4) / 10000);
}

export function formatMyr(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function formatUsd(cents: number): string {
  return (cents / 100).toFixed(2);
}

// 7x price limit check, done with integers to prevent float drift.
export function withinRatio(highCents: number, lowCents: number, maxRatioX100: number | null): boolean {
  if (maxRatioX100 === null) return true;
  if (lowCents <= 0) return false;
  return highCents * 100 <= lowCents * maxRatioX100;
}
