/**
 * Psychrometric relations used by the course spreadsheet.
 *
 * All temperatures are in °C, pressures in Pa, humidity ratios in
 * kg of water vapour per kg of dry air and enthalpies in kJ/kg of dry air.
 *
 * The saturation pressure intentionally uses the Antoine-type expression
 * from the MEC 3338 workbook (not ASHRAE) so the app reproduces the example
 * exactly.
 */

export const CP_WATER = 4.186; // kJ/(kg·K)
export const R_DRY_AIR = 287; // J/(kg·K), as used in the workbook
export const R_VAPOUR = 461.5; // J/(kg·K)
export const MW_RATIO = 0.621988; // Mw/Ma

/** Antoine-type saturation pressure from the spreadsheet (Pa). */
export function saturationPressurePa(tC: number): number {
  const tK = tC + 273.15;
  return Math.pow(10, (2146.496 - 10.2858 * tK) / (35.859 - tK));
}

/** Humidity ratio W (kg/kg dry air) from the partial vapour pressure. */
export function humidityRatio(pvPa: number, totalPa: number): number {
  return MW_RATIO * (pvPa / (totalPa - pvPa));
}

/** Partial vapour pressure (Pa) from the humidity ratio. */
export function vaporPressureFromHumidity(w: number, totalPa: number): number {
  return (totalPa * w) / (MW_RATIO + w);
}

/** Moist-air enthalpy (kJ/kg dry air). */
export function moistAirEnthalpy(tC: number, w: number): number {
  return 1.006 * tC + w * (2501 + 1.86 * tC);
}

/** Dry-bulb temperature (°C) from the moist-air enthalpy and humidity ratio. */
export function dryBulbFromEnthalpy(enthalpy: number, w: number): number {
  return (enthalpy - 2501 * w) / (1 + 1.86 * w);
}

/**
 * Relative humidity (%) exactly as displayed in the workbook.
 *
 * The workbook uses 0.62198 in this expression (not 0.621988), so the value
 * is kept for a byte-for-byte match with the reference spreadsheet.
 */
export function relativeHumidity(tC: number, w: number, totalPa: number): number {
  return (totalPa * w) / (saturationPressurePa(tC) * (w + 0.62198)) * 100;
}

/** Specific volume of moist air per kg of dry air (m³/kg), as in the workbook. */
export function specificVolume(tC: number, pvPa: number, totalPa: number): number {
  return (R_DRY_AIR * (tC + 273.15)) / (totalPa - pvPa);
}

/** Dew-point temperature (°C) for a given vapour pressure. */
export function dewPointC(pvPa: number): number {
  const l = Math.log10(pvPa);
  return (2146.496 - 35.859 * l) / (10.2858 - l) - 273.15;
}

/** Density of the moist-air mixture (kg of moist air per m³). */
export function moistAirDensity(tC: number, w: number, totalPa: number): number {
  const pv = vaporPressureFromHumidity(w, totalPa);
  const tK = tC + 273.15;
  return (totalPa - pv) / (R_DRY_AIR * tK) + pv / (R_VAPOUR * tK);
}

/**
 * Thermodynamic wet-bulb temperature (°C).
 *
 * Solves the adiabatic-saturation relation
 *   h_sat(Twb) = h_air + (W_sat(Twb) - W_air) · cpw · Twb
 * by bisection between the dew point and the dry-bulb temperature.
 */
export function wetBulbC(tC: number, w: number, totalPa: number): number {
  const pv = vaporPressureFromHumidity(w, totalPa);
  // Dry air (W = 0) has no finite dew point; use a cold, finite bracket.
  let lo = pv > 0 ? dewPointC(pv) : tC - 100;
  if (!Number.isFinite(lo)) lo = tC - 100;
  let hi = tC;

  const residual = (tw: number): number => {
    const wSat = humidityRatio(saturationPressurePa(tw), totalPa);
    return (
      moistAirEnthalpy(tw, wSat) -
      moistAirEnthalpy(tC, w) -
      (wSat - w) * CP_WATER * tw
    );
  };

  if (residual(hi) < 0) hi = tC + 1;

  for (let i = 0; i < 120; i += 1) {
    const mid = (lo + hi) / 2;
    if (residual(mid) > 0) hi = mid;
    else lo = mid;
  }

  return (lo + hi) / 2;
}
