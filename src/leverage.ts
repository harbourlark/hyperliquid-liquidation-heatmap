export interface LeverageTier {
  leverage: number;
  /** Relative weight of this tier within the modelled leverage distribution. */
  weight: number;
  /** True when the trader supplied an explicit weight for this tier. */
  customWeight: boolean;
}

export const DEFAULT_LEVERAGES = [5, 10, 20, 25, 40, 50];

/**
 * Default leverage tier weights used when no custom weights are supplied
 * (mid-high leverage tiers carry dense retail/perp clustering).
 */
export function defaultLeverageWeight(leverage: number): number {
  if (leverage <= 5) return 0.12;
  if (leverage <= 10) return 0.24;
  if (leverage <= 20) return 0.26;
  if (leverage <= 25) return 0.18;
  return 0.12;
}

/**
 * Parses a leverage distribution such as "5,10,20,50" or "5:1,10:3,25:2,50:1".
 * Each entry is "<leverage>" or "<leverage>:<weight>" (a trailing "x" is allowed).
 * Weights must be positive numbers. Duplicate tiers are rejected.
 */
export function parseLeverageTiers(raw: string): LeverageTier[] {
  const entries = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (entries.length === 0) {
    throw new Error('Invalid --leverages value: provide at least one leverage, e.g. "5,10,20,50".');
  }

  const tiers: LeverageTier[] = [];
  const seen = new Set<number>();
  for (const entry of entries) {
    const parts = entry.split(':');
    if (parts.length > 2) {
      throw new Error(`Invalid leverage entry "${entry}" in --leverages. Use <leverage> or <leverage>:<weight>.`);
    }
    const levText = (parts[0] ?? '').trim().replace(/x$/i, '');
    const leverage = Number(levText);
    if (levText.length === 0 || !Number.isFinite(leverage)) {
      throw new Error(`Invalid leverage "${entry}" in --leverages. Leverage must be a number.`);
    }
    if (leverage < 2) {
      throw new Error(`Invalid leverage "${entry}" in --leverages. Leverage must be 2x or higher.`);
    }
    if (leverage > 100) {
      throw new Error(`Invalid leverage "${entry}" in --leverages. Leverage must be 100x or lower.`);
    }
    if (seen.has(leverage)) {
      throw new Error(`Duplicate leverage ${leverage}x in --leverages. List each tier once.`);
    }
    seen.add(leverage);

    let customWeight = false;
    let weight = defaultLeverageWeight(leverage);
    if (parts.length === 2) {
      const weightText = (parts[1] ?? '').trim();
      const parsedWeight = Number(weightText);
      if (weightText.length === 0 || !Number.isFinite(parsedWeight)) {
        throw new Error(`Invalid weight in "${entry}" for --leverages. Weight must be a number.`);
      }
      if (parsedWeight <= 0) {
        throw new Error(`Invalid weight in "${entry}" for --leverages. Weight must be greater than 0.`);
      }
      weight = parsedWeight;
      customWeight = true;
    }
    tiers.push({ leverage, weight, customWeight });
  }

  const anyCustom = tiers.some((t) => t.customWeight);
  const allCustom = tiers.every((t) => t.customWeight);
  if (anyCustom && !allCustom) {
    throw new Error(
      'Mixed --leverages weights: give every tier a weight (e.g. "5:1,10:3,20:2") or none (e.g. "5,10,20").',
    );
  }
  return tiers;
}

export interface ResolvedLeverageTiers {
  tiers: LeverageTier[];
  /** Tier weights normalised to sum to 1, aligned with tiers. */
  normalisedWeights: number[];
}

/**
 * Filters tiers above the market max leverage and normalises weights.
 * When no tiers are supplied, the default tiers and default weights apply.
 */
export function resolveLeverageTiers(
  tiers: LeverageTier[] | undefined,
  maxLeverage: number,
): ResolvedLeverageTiers {
  const source: LeverageTier[] =
    tiers && tiers.length > 0
      ? tiers
      : DEFAULT_LEVERAGES.map((leverage) => ({
          leverage,
          weight: defaultLeverageWeight(leverage),
          customWeight: false,
        }));

  let active = source
    .filter((t) => Number.isFinite(t.leverage) && t.leverage >= 2 && t.leverage <= maxLeverage)
    .sort((a, b) => a.leverage - b.leverage);

  if (active.length === 0) {
    if (tiers && tiers.length > 0) {
      throw new Error(
        `None of the requested leverage tiers are available for this market (max leverage ${maxLeverage}x).`,
      );
    }
    active = [Math.min(5, maxLeverage), maxLeverage].map((leverage) => ({
      leverage,
      weight: defaultLeverageWeight(leverage),
      customWeight: false,
    }));
  }

  const total = active.reduce((sum, t) => sum + t.weight, 0);
  const normalisedWeights = active.map((t) => (total > 0 ? t.weight / total : 1 / active.length));
  return { tiers: active, normalisedWeights };
}

/**
 * Builds tiers from a plain leverage list (programmatic API), using default weights.
 */
export function tiersFromLeverages(leverages: number[]): LeverageTier[] {
  return leverages.map((leverage) => ({
    leverage,
    weight: defaultLeverageWeight(leverage),
    customWeight: false,
  }));
}
