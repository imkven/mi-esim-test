# Listing grouping

This file is generated. Run `npm run grouping:write` to write it again.

## Summary

| Channel | Listings | Variations | Check |
|---|---|---|---|
| Our website | 10 | 570 | PASS |
| Shopee MY | 40 | 570 | PASS |
| Lazada MY | 11 | 570 | PASS |

## Method

1. Group the 570 products by country and plan type.
2. Put the data values on tier 1 and the day values on tier 2.
3. Start with the full grid for one country and one plan type.
4. Split the grid on the longer side while it breaks a limit.
5. Merge neighbours again while the limits stay true.

The price rule is cost x 1.5 at 1 USD = 4.00 MYR.
The ratio column is highest price / lowest price.

## Our website

Limits: no SKU limit, no price ratio limit, 2 tiers.

Result: 10 listings, 570 variations.
Check: PASS

Every provider product appears in exactly one variation of this channel.
Nothing is dropped.

### China

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| China Daily 1GB-Unlimited/Day / 1-30 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30 | 60 | 6.60 - 526.56 | 79.78x |
| China Data Plan 1GB-50GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB, 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 42 | 7.32 - 230.40 | 31.48x |

### Hong Kong & Macau

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Hong Kong & Macau Daily 1GB-100GB/Day / 1-30 Days | 1GB, 2GB, 3GB, 100GB | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30 | 120 | 6.72 - 372.36 | 55.41x |
| Hong Kong & Macau Data Plan 1GB-50GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB, 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 42 | 5.16 - 165.48 | 32.07x |

### Singapore

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Singapore Daily 1GB-Unlimited/Day / 1-30 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30 | 60 | 4.68 - 368.52 | 78.74x |
| Singapore Data Plan 1GB-50GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB, 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 42 | 8.88 - 176.88 | 19.92x |

### Thailand

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Thailand Daily 1GB-Unlimited/Day / 1-30 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30 | 60 | 4.68 - 368.52 | 78.74x |
| Thailand Data Plan 1GB-50GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB, 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 42 | 8.88 - 176.88 | 19.92x |

### Vietnam

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Vietnam Daily 1GB-Unlimited/Day / 1-30 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30 | 60 | 7.20 - 482.04 | 66.95x |
| Vietnam Data Plan 1GB-50GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB, 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 42 | 7.56 - 246.36 | 32.59x |

## Shopee MY

Limits: 50 SKUs per listing, 7x price ratio, 2 tiers.

Result: 40 listings, 570 variations.
Check: PASS

Every provider product appears in exactly one variation of this channel.
Nothing is dropped.

### China

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| China Daily 1GB-Unlimited/Day / 1-2 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2 | 8 | 6.60 - 38.04 | 5.76x |
| China Daily 1GB-Unlimited/Day / 3-4 Days | 1GB, 2GB, 3GB, Unlimited | 3, 4 | 8 | 14.88 - 73.08 | 4.91x |
| China Daily 1GB-Unlimited/Day / 5-8 Days | 1GB, 2GB, 3GB, Unlimited | 5, 6, 7, 8 | 16 | 21.12 - 140.40 | 6.65x |
| China Daily 1GB-Unlimited/Day / 9-10 Days | 1GB, 2GB, 3GB, Unlimited | 9, 10 | 8 | 34.56 - 175.56 | 5.08x |
| China Daily 1GB-Unlimited/Day / 12-15 Days | 1GB, 2GB, 3GB, Unlimited | 12, 15 | 8 | 47.04 - 263.28 | 5.6x |
| China Daily 1GB-Unlimited/Day / 20-30 Days | 1GB, 2GB, 3GB, Unlimited | 20, 25, 30 | 12 | 76.80 - 526.56 | 6.86x |
| China Data Plan 1GB-10GB / 3-10 Days | 1GB, 3GB, 5GB, 10GB | 3, 5, 7, 10 | 16 | 7.32 - 50.40 | 6.89x |
| China Data Plan 1GB-10GB / 15-30 Days | 1GB, 3GB, 5GB, 10GB | 15, 30 | 8 | 13.20 - 56.28 | 4.26x |
| China Data Plan 20GB-50GB / 3-30 Days | 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 18 | 80.40 - 230.40 | 2.87x |

### Hong Kong & Macau

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Hong Kong & Macau Daily 1GB-100GB/Day / 1-2 Days | 1GB, 2GB, 3GB, 100GB | 1, 2 | 8 | 6.72 - 28.92 | 4.3x |
| Hong Kong & Macau Daily 1GB-100GB/Day / 3-4 Days | 1GB, 2GB, 3GB, 100GB | 3, 4 | 8 | 12.36 - 55.92 | 4.52x |
| Hong Kong & Macau Daily 1GB-100GB/Day / 5-8 Days | 1GB, 2GB, 3GB, 100GB | 5, 6, 7, 8 | 16 | 17.64 - 102.60 | 5.82x |
| Hong Kong & Macau Daily 1GB-100GB/Day / 9-15 Days | 1GB, 2GB, 3GB, 100GB | 9, 10, 11, 12, 13, 14, 15 | 28 | 28.92 - 188.52 | 6.52x |
| Hong Kong & Macau Daily 1GB-100GB/Day / 16-23 Days | 1GB, 2GB, 3GB, 100GB | 16, 17, 18, 19, 20, 21, 22, 23 | 32 | 49.68 - 286.68 | 5.77x |
| Hong Kong & Macau Daily 1GB-100GB/Day / 24-30 Days | 1GB, 2GB, 3GB, 100GB | 24, 25, 26, 27, 28, 29, 30 | 28 | 74.52 - 372.36 | 5x |
| Hong Kong & Macau Data Plan 1GB-10GB / 3-10 Days | 1GB, 3GB, 5GB, 10GB | 3, 5, 7, 10 | 16 | 5.16 - 35.16 | 6.81x |
| Hong Kong & Macau Data Plan 1GB-10GB / 15-30 Days | 1GB, 3GB, 5GB, 10GB | 15, 30 | 8 | 7.20 - 41.40 | 5.75x |
| Hong Kong & Macau Data Plan 20GB-50GB / 3-30 Days | 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 18 | 59.52 - 165.48 | 2.78x |

### Singapore

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Singapore Daily 1GB-Unlimited/Day / 1-2 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2 | 8 | 4.68 - 27.48 | 5.87x |
| Singapore Daily 1GB-Unlimited/Day / 3-4 Days | 1GB, 2GB, 3GB, Unlimited | 3, 4 | 8 | 11.76 - 49.08 | 4.17x |
| Singapore Daily 1GB-Unlimited/Day / 5-8 Days | 1GB, 2GB, 3GB, Unlimited | 5, 6, 7, 8 | 16 | 17.64 - 98.28 | 5.57x |
| Singapore Daily 1GB-Unlimited/Day / 9-15 Days | 1GB, 2GB, 3GB, Unlimited | 9, 10, 12, 15 | 16 | 30.96 - 184.32 | 5.95x |
| Singapore Daily 1GB-Unlimited/Day / 20-30 Days | 1GB, 2GB, 3GB, Unlimited | 20, 25, 30 | 12 | 66.84 - 368.52 | 5.51x |
| Singapore Data Plan 1GB-10GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB | 3, 5, 7, 10, 15, 30 | 24 | 8.88 - 44.28 | 4.99x |
| Singapore Data Plan 20GB-50GB / 3-30 Days | 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 18 | 58.92 - 176.88 | 3x |

### Thailand

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Thailand Daily 1GB-Unlimited/Day / 1-2 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2 | 8 | 4.68 - 27.48 | 5.87x |
| Thailand Daily 1GB-Unlimited/Day / 3-4 Days | 1GB, 2GB, 3GB, Unlimited | 3, 4 | 8 | 11.76 - 49.08 | 4.17x |
| Thailand Daily 1GB-Unlimited/Day / 5-8 Days | 1GB, 2GB, 3GB, Unlimited | 5, 6, 7, 8 | 16 | 17.64 - 98.28 | 5.57x |
| Thailand Daily 1GB-Unlimited/Day / 9-15 Days | 1GB, 2GB, 3GB, Unlimited | 9, 10, 12, 15 | 16 | 30.96 - 184.32 | 5.95x |
| Thailand Daily 1GB-Unlimited/Day / 20-30 Days | 1GB, 2GB, 3GB, Unlimited | 20, 25, 30 | 12 | 66.84 - 368.52 | 5.51x |
| Thailand Data Plan 1GB-10GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB | 3, 5, 7, 10, 15, 30 | 24 | 8.88 - 44.28 | 4.99x |
| Thailand Data Plan 20GB-50GB / 3-30 Days | 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 18 | 58.92 - 176.88 | 3x |

### Vietnam

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Vietnam Daily 1GB-Unlimited/Day / 1-2 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2 | 8 | 7.20 - 50.04 | 6.95x |
| Vietnam Daily 1GB-Unlimited/Day / 3-4 Days | 1GB, 2GB, 3GB, Unlimited | 3, 4 | 8 | 16.20 - 75.84 | 4.68x |
| Vietnam Daily 1GB-Unlimited/Day / 5-8 Days | 1GB, 2GB, 3GB, Unlimited | 5, 6, 7, 8 | 16 | 23.16 - 136.44 | 5.89x |
| Vietnam Daily 1GB-Unlimited/Day / 9-15 Days | 1GB, 2GB, 3GB, Unlimited | 9, 10, 12, 15 | 16 | 40.20 - 244.44 | 6.08x |
| Vietnam Daily 1GB-Unlimited/Day / 20-30 Days | 1GB, 2GB, 3GB, Unlimited | 20, 25, 30 | 12 | 83.40 - 482.04 | 5.78x |
| Vietnam Data Plan 1GB-10GB / 3-5 Days | 1GB, 3GB, 5GB, 10GB | 3, 5 | 8 | 7.56 - 47.76 | 6.32x |
| Vietnam Data Plan 1GB-10GB / 7-30 Days | 1GB, 3GB, 5GB, 10GB | 7, 10, 15, 30 | 16 | 9.12 - 62.88 | 6.89x |
| Vietnam Data Plan 20GB-50GB / 3-30 Days | 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 18 | 87.12 - 246.36 | 2.83x |

## Lazada MY

Limits: 60 SKUs per listing, no price ratio limit, 2 tiers.

Result: 11 listings, 570 variations.
Check: PASS

Every provider product appears in exactly one variation of this channel.
Nothing is dropped.

### China

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| China Daily 1GB-Unlimited/Day / 1-30 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30 | 60 | 6.60 - 526.56 | 79.78x |
| China Data Plan 1GB-50GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB, 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 42 | 7.32 - 230.40 | 31.48x |

### Hong Kong & Macau

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Hong Kong & Macau Daily 1GB-100GB/Day / 1-15 Days | 1GB, 2GB, 3GB, 100GB | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 | 60 | 6.72 - 188.52 | 28.05x |
| Hong Kong & Macau Daily 1GB-100GB/Day / 16-30 Days | 1GB, 2GB, 3GB, 100GB | 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30 | 60 | 49.68 - 372.36 | 7.5x |
| Hong Kong & Macau Data Plan 1GB-50GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB, 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 42 | 5.16 - 165.48 | 32.07x |

### Singapore

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Singapore Daily 1GB-Unlimited/Day / 1-30 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30 | 60 | 4.68 - 368.52 | 78.74x |
| Singapore Data Plan 1GB-50GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB, 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 42 | 8.88 - 176.88 | 19.92x |

### Thailand

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Thailand Daily 1GB-Unlimited/Day / 1-30 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30 | 60 | 4.68 - 368.52 | 78.74x |
| Thailand Data Plan 1GB-50GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB, 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 42 | 8.88 - 176.88 | 19.92x |

### Vietnam

| Listing | Data tier values | Days | SKUs | Price range (MYR) | Ratio |
|---|---|---|---|---|---|
| Vietnam Daily 1GB-Unlimited/Day / 1-30 Days | 1GB, 2GB, 3GB, Unlimited | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30 | 60 | 7.20 - 482.04 | 66.95x |
| Vietnam Data Plan 1GB-50GB / 3-30 Days | 1GB, 3GB, 5GB, 10GB, 20GB, 30GB, 50GB | 3, 5, 7, 10, 15, 30 | 42 | 7.56 - 246.36 | 32.59x |

