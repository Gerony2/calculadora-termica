/**
 * Lewis number table from the MEC 3338 course.
 *
 * The table is indexed by dry-bulb temperature (10–60 °C in 5 K steps) and by
 * the degree of saturation (0 = unsaturated air, 1 = saturated air). It gives a
 * value for forced convection and another for natural convection. Following the
 * course criterion, the regime is chosen with the dry-air mass flow:
 *
 *   G ≤ 1 kg/s  → natural
 *   G > 1 kg/s  → forced
 *
 * The tabulated Le columns are used directly (they are not recomputed as α/D),
 * and intermediate temperatures are obtained by bilinear interpolation.
 */

import { humidityRatio, saturationPressurePa } from './psychrometrics';

export type LewisRegime = 'forced' | 'natural';

export interface LewisTableRow {
  temperatureC: number;
  /** Le at saturation degree 0 and 1, forced convection. */
  forced: readonly [number, number];
  /** Le at saturation degree 0 and 1, natural convection. */
  natural: readonly [number, number];
}

export const LEWIS_TABLE: readonly LewisTableRow[] = [
  { temperatureC: 10, forced: [0.90055, 0.89978], natural: [0.92736, 0.92678] },
  { temperatureC: 15, forced: [0.89993, 0.8989], natural: [0.9269, 0.92584] },
  { temperatureC: 20, forced: [0.89936, 0.8979], natural: [0.92647, 0.92539] },
  { temperatureC: 25, forced: [0.89889, 0.89649], natural: [0.92612, 0.92434] },
  { temperatureC: 30, forced: [0.89812, 0.89498], natural: [0.92555, 0.92322] },
  { temperatureC: 35, forced: [0.89756, 0.89326], natural: [0.92514, 0.92194] },
  { temperatureC: 40, forced: [0.89682, 0.8909], natural: [0.92459, 0.92019] },
  { temperatureC: 45, forced: [0.89593, 0.88774], natural: [0.92392, 0.91784] },
  { temperatureC: 50, forced: [0.89231, 0.88356], natural: [0.92123, 0.91473] },
  { temperatureC: 55, forced: [0.89455, 0.87778], natural: [0.9229, 0.91041] },
  { temperatureC: 60, forced: [0.89404, 0.87048], natural: [0.92252, 0.90496] },
];

export const LEWIS_TABLE_RANGE = {
  min: LEWIS_TABLE[0].temperatureC,
  max: LEWIS_TABLE[LEWIS_TABLE.length - 1].temperatureC,
} as const;

export interface LewisLookup {
  /** Selected value according to the mass-flow regime. */
  le: number;
  /** Both regimes at the same temperature and saturation degree. */
  forced: number;
  natural: number;
  regime: LewisRegime;
  temperatureUsed: number;
  saturationUsed: number;
  /** True when the requested temperature fell outside 10–60 °C. */
  clampedTemperature: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Thermodynamic degree of saturation μ = W / Wsat(T), clamped to [0, 1].
 * It is not the relative humidity: at 18 °C and 45 % RH, μ ≈ 0.44.
 */
export function saturationDegree(
  tC: number,
  w: number,
  totalPa: number,
): number {
  const wSat = humidityRatio(saturationPressurePa(tC), totalPa);
  if (!Number.isFinite(wSat) || wSat <= 0) return 0;
  return clamp(w / wSat, 0, 1);
}

/**
 * Bilinear interpolation of the Lewis table and regime selection.
 *
 * `massFlow` is the dry-air mass flow G in kg/s. Temperatures outside 10–60 °C
 * are clamped to the nearest table boundary and reported through
 * `clampedTemperature`.
 */
export function interpolateLewis(
  temperatureC: number,
  saturation: number,
  massFlow: number,
): LewisLookup {
  const rawTemperature = Number.isFinite(temperatureC) ? temperatureC : 25;
  const temperatureUsed = clamp(
    rawTemperature,
    LEWIS_TABLE_RANGE.min,
    LEWIS_TABLE_RANGE.max,
  );
  const saturationUsed = clamp(
    Number.isFinite(saturation) ? saturation : 0,
    0,
    1,
  );

  let index = 0;
  while (
    index < LEWIS_TABLE.length - 2 &&
    temperatureUsed > LEWIS_TABLE[index + 1].temperatureC
  ) {
    index += 1;
  }

  const lower = LEWIS_TABLE[index];
  const upper = LEWIS_TABLE[index + 1];
  const t =
    upper.temperatureC === lower.temperatureC
      ? 0
      : (temperatureUsed - lower.temperatureC) /
        (upper.temperatureC - lower.temperatureC);

  const forced = lerp(
    lerp(lower.forced[0], lower.forced[1], saturationUsed),
    lerp(upper.forced[0], upper.forced[1], saturationUsed),
    t,
  );
  const natural = lerp(
    lerp(lower.natural[0], lower.natural[1], saturationUsed),
    lerp(upper.natural[0], upper.natural[1], saturationUsed),
    t,
  );

  const regime: LewisRegime =
    Number.isFinite(massFlow) && massFlow <= 1 ? 'natural' : 'forced';

  return {
    le: regime === 'natural' ? natural : forced,
    forced,
    natural,
    regime,
    temperatureUsed,
    saturationUsed,
    clampedTemperature:
      rawTemperature < LEWIS_TABLE_RANGE.min ||
      rawTemperature > LEWIS_TABLE_RANGE.max,
  };
}
