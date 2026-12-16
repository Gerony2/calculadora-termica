/**
 * Incremental (step-by-step) cooling-tower model from the MEC 3338 workbook.
 *
 * The tower is marched from the cold-water end (air inlet) to the hot-water
 * end (air outlet). For every step the air enthalpy rises by a constant Δh,
 * the humidity ratio rises according to the Lewis relation and the water
 * temperature drops from the incremental energy balance.
 *
 *   Δw = Δh / [ Le·(hw − ha)/(Ww − Wa) + (1 − Le)·(2501 + 1.86·Tw) ]
 *   ΔT = −(Δh − cpw·Tw·Δw) / [ ((L/G) − (W2 − Wa))·cpw ]
 *
 * NTU is the sum of ΔW/(Ww − Wa) over the intervals and the characteristic
 * load is CT = NTU·(G/L).
 */

import {
  CP_WATER,
  dryBulbFromEnthalpy,
  humidityRatio,
  moistAirEnthalpy,
  relativeHumidity,
  saturationPressurePa,
  specificVolume,
} from './psychrometrics';

export interface TowerInputs {
  /** Water mass flow at the hot inlet (kg/s). */
  waterFlow: number;
  /** Hot water inlet temperature (°C). */
  waterHot: number;
  /** Cold water outlet temperature (°C). */
  waterCold: number;
  /** Air volumetric flow at the inlet (m³/s). */
  airFlow: number;
  /** Air inlet dry-bulb temperature (°C). */
  airDryBulb: number;
  /** Air inlet relative humidity (%). */
  airRelHumidity: number;
  /** Total atmospheric pressure (Pa). */
  pressure: number;
  /** Constant Lewis number (dimensionless). */
  lewis: number;
  /** Number of increments. */
  steps: number;
  /** Assumed air humidity ratio at the outlet (kg/kg). */
  w2: number;
  /** Assumed air enthalpy rise per increment (kJ/kg dry air). */
  dh: number;
}

/** Case of the course workbook (P = 65 000 Pa). */
export const EXCEL_INPUTS: TowerInputs = {
  waterFlow: 6.7,
  waterHot: 35,
  waterCold: 25,
  airFlow: 8.7,
  airDryBulb: 18,
  airRelHumidity: 45,
  pressure: 65000,
  lewis: 0.8989,
  steps: 14,
  w2: 0.024,
  dh: 3.1,
};

/**
 * Initial state of the app: the same tower at sea level.
 *
 * W₂ and Δh are only starting guesses for the solver; at 101 325 Pa the
 * workbook guesses (0.024 kg/kg and 3.1 kJ/kg) are far from the balance and
 * would make the literal column meaningless, so sea-level guesses are used.
 */
export const DEFAULT_INPUTS: TowerInputs = {
  ...EXCEL_INPUTS,
  pressure: 101325,
  w2: 0.015,
  dh: 1.98,
};

export interface StateRow {
  index: number;
  airDryBulb: number;
  airRelHumidity: number;
  pvsAir: number;
  pvAir: number;
  wAir: number;
  hAir: number;
  waterTemp: number;
  pvsWater: number;
  wSatWater: number;
  hSatWater: number;
  dw: number;
  dT: number;
}

export interface IntervalRow {
  from: number;
  to: number;
  wSatMean: number;
  wAirMean: number;
  dwMean: number;
  driving: number;
  j: number;
}

export interface SimulationCore {
  states: StateRow[];
  intervals: IntervalRow[];
  airMassFlow: number;
  specificVolume: number;
}

export type ScenarioKind = 'literal' | 'corrected';

export interface ScenarioResult {
  kind: ScenarioKind;
  label: string;
  description: string;
  w2: number;
  dh: number;
  states: StateRow[];
  intervals: IntervalRow[];
  intervalsUsed: IntervalRow[];
  ntu: number;
  ct: number;
  qAir: number;
  qWater: number;
  evaporation: number;
  waterOutletFlow: number;
  airMassFlow: number;
  specificVolume: number;
  finalState: StateRow;
  residuals: { waterTemp: number; w2: number };
  converged: boolean;
  iterations: number;
}

export interface CalculationBundle {
  literal: ScenarioResult;
  intermediate: ScenarioResult;
  corrected: ScenarioResult;
}

function simulateCore(inputs: TowerInputs, w2: number, dh: number): SimulationCore {
  const steps = Math.round(inputs.steps);
  const pressure = inputs.pressure;
  const pv1 = (inputs.airRelHumidity / 100) * saturationPressurePa(inputs.airDryBulb);
  const w1 = humidityRatio(pv1, pressure);
  const h1 = moistAirEnthalpy(inputs.airDryBulb, w1);
  const v1 = specificVolume(inputs.airDryBulb, pv1, pressure);
  const airMassFlow = inputs.airFlow / v1;
  const ratio = inputs.waterFlow / airMassFlow;
  const lewis = inputs.lewis;

  const states: StateRow[] = [];
  let tsa = inputs.airDryBulb;
  let rh = inputs.airRelHumidity;
  let w = w1;
  let h = h1;
  let tw = inputs.waterCold;

  for (let i = 0; i <= steps; i += 1) {
    const pvsAir = saturationPressurePa(tsa);
    const pvAir = (rh / 100) * pvsAir;
    const pvsWater = saturationPressurePa(tw);
    const wSatWater = humidityRatio(pvsWater, pressure);
    const hSatWater = moistAirEnthalpy(tw, wSatWater);
    const driving = wSatWater - w;

    if (!(driving > 1e-12)) {
      throw new Error(
        `Sin fuerza impulsora en el estado ${i + 1}: Ww (${wSatWater.toFixed(
          5,
        )}) ≤ Wa (${w.toFixed(5)}). Revisa la temperatura del agua fría y la humedad del aire.`,
      );
    }

    const waterFlowLocal = ratio - (w2 - w);
    if (!(waterFlowLocal > 0)) {
      throw new Error(
        `El caudal local de agua no es positivo en el estado ${i + 1}. Ajusta W₂ o los caudales.`,
      );
    }

    const dw =
      dh /
      (lewis * ((hSatWater - h) / driving) + (1 - lewis) * (2501 + 1.86 * tw));
    const dT = -(dh - CP_WATER * tw * dw) / (waterFlowLocal * CP_WATER);

    states.push({
      index: i + 1,
      airDryBulb: tsa,
      airRelHumidity: rh,
      pvsAir,
      pvAir,
      wAir: w,
      hAir: h,
      waterTemp: tw,
      pvsWater,
      wSatWater,
      hSatWater,
      dw,
      dT,
    });

    const nextW = w + dw;
    const nextH = h + dh;
    const nextTw = tw - dT;
    const nextTsa = dryBulbFromEnthalpy(nextH, nextW);
    const nextRh = relativeHumidity(nextTsa, nextW, pressure);

    tsa = nextTsa;
    rh = nextRh;
    w = nextW;
    h = nextH;
    tw = nextTw;
  }

  const intervals: IntervalRow[] = [];
  for (let k = 0; k < steps; k += 1) {
    const a = states[k];
    const b = states[k + 1];
    const wSatMean = (a.wSatWater + b.wSatWater) / 2;
    const wAirMean = (a.wAir + b.wAir) / 2;
    const dwMean = (a.dw + b.dw) / 2;
    const driving = wSatMean - wAirMean;
    intervals.push({
      from: k + 1,
      to: k + 2,
      wSatMean,
      wAirMean,
      dwMean,
      driving,
      j: dwMean / driving,
    });
  }

  return {
    states,
    intervals,
    airMassFlow,
    specificVolume: v1,
  };
}

function summarize(
  kind: ScenarioKind,
  label: string,
  description: string,
  inputs: TowerInputs,
  w2: number,
  dh: number,
  core: SimulationCore,
  intervalsUsed: IntervalRow[],
  qStartIndex: number,
  converged: boolean,
  iterations: number,
): ScenarioResult {
  const first = core.states[0];
  const last = core.states[core.states.length - 1];
  const ntu = intervalsUsed.reduce((sum, interval) => sum + interval.j, 0);
  const qAir = core.airMassFlow * (last.hAir - core.states[qStartIndex].hAir);
  const evaporation = core.airMassFlow * (last.wAir - first.wAir);
  const waterOutletFlow = inputs.waterFlow - evaporation;
  const qWater =
    CP_WATER * (inputs.waterFlow * last.waterTemp - waterOutletFlow * first.waterTemp);

  return {
    kind,
    label,
    description,
    w2,
    dh,
    states: core.states,
    intervals: core.intervals,
    intervalsUsed,
    ntu,
    ct: ntu * (core.airMassFlow / inputs.waterFlow),
    qAir,
    qWater,
    evaporation,
    waterOutletFlow,
    airMassFlow: core.airMassFlow,
    specificVolume: core.specificVolume,
    finalState: last,
    residuals: {
      waterTemp: last.waterTemp - inputs.waterHot,
      w2: last.wAir - w2,
    },
    converged,
    iterations,
  };
}

/**
 * Reproduces the workbook exactly.
 *
 * With `includeLast = false` the NTU uses N−1 intervals (the workbook's
 * off-by-one) and Q uses the air enthalpy between states 2 and N+1.
 * With `includeLast = true` all N intervals are used, which gives the
 * "14 intervals, same W₂ and Δh" diagnostic scenario.
 */
export function buildLiteral(inputs: TowerInputs, includeLast = false): ScenarioResult {
  const core = simulateCore(inputs, inputs.w2, inputs.dh);
  const steps = core.states.length - 1;
  const count = includeLast ? steps : Math.max(0, steps - 1);
  const used = core.intervals.slice(0, count);
  return summarize(
    'literal',
    includeLast ? 'Excel · 14 intervalos' : 'Excel',
    includeLast
      ? 'Mismas suposiciones, incluyendo el intervalo 14 (diagnóstico)'
      : '13 de 14 intervalos, tal como la hoja',
    inputs,
    inputs.w2,
    inputs.dh,
    core,
    used,
    includeLast ? 0 : 1,
    false,
    0,
  );
}

function residual(
  inputs: TowerInputs,
  w2: number,
  dh: number,
): [number, number] {
  const core = simulateCore(inputs, w2, dh);
  const last = core.states[core.states.length - 1];
  return [last.waterTemp - inputs.waterHot, last.wAir - w2];
}

/**
 * Solves the 2×2 system for the air outlet humidity ratio W₂ and the enthalpy
 * increment Δh such that the march finishes at the hot water temperature and
 * the outlet humidity ratio matches the value used in the water-flow balance.
 */
function solveSystem(inputs: TowerInputs): {
  w2: number;
  dh: number;
  iterations: number;
} {
  const pressure = inputs.pressure;
  const pv1 = (inputs.airRelHumidity / 100) * saturationPressurePa(inputs.airDryBulb);
  const w1 = humidityRatio(pv1, pressure);
  const wSatHot = humidityRatio(saturationPressurePa(inputs.waterHot), pressure);

  let w2 = Math.min(Math.max(inputs.w2, w1 + 1e-6), wSatHot - 1e-6);
  let dh = Math.max(inputs.dh, 1e-3);
  let f = residual(inputs, w2, dh);
  let iterations = 0;

  for (; iterations < 80; iterations += 1) {
    const norm = Math.max(Math.abs(f[0]), Math.abs(f[1]));
    if (norm < 1e-10) return { w2, dh, iterations };

    const epsW = 1e-7 * Math.max(1, Math.abs(w2));
    const epsH = 1e-6 * Math.max(1, Math.abs(dh));
    const fw = residual(inputs, w2 + epsW, dh);
    const fh = residual(inputs, w2, dh + epsH);

    const a = (fw[0] - f[0]) / epsW;
    const b = (fh[0] - f[0]) / epsH;
    const c = (fw[1] - f[1]) / epsW;
    const d = (fh[1] - f[1]) / epsH;
    const det = a * d - b * c;

    if (!Number.isFinite(det) || Math.abs(det) < 1e-18) {
      throw new Error(
        'El solver no pudo resolver el sistema (Jacobiano singular). Ajusta los valores iniciales de W₂ y Δh.',
      );
    }

    const stepW = (f[0] * d - f[1] * b) / det;
    const stepH = (a * f[1] - c * f[0]) / det;

    let accepted: { w2: number; dh: number; f: [number, number] } | null = null;
    let best: { w2: number; dh: number; f: [number, number] } | null = null;
    let bestNorm = Number.POSITIVE_INFINITY;
    let lambda = 1;

    for (let k = 0; k < 18; k += 1) {
      const candidateW = w2 - lambda * stepW;
      const candidateH = dh - lambda * stepH;

      if (
        candidateW > w1 + 1e-9 &&
        candidateW < wSatHot - 1e-9 &&
        candidateH > 1e-6 &&
        candidateH < 100
      ) {
        try {
          const candidateF = residual(inputs, candidateW, candidateH);
          const candidateNorm = Math.max(
            Math.abs(candidateF[0]),
            Math.abs(candidateF[1]),
          );

          if (Number.isFinite(candidateNorm) && candidateNorm < bestNorm) {
            bestNorm = candidateNorm;
            best = { w2: candidateW, dh: candidateH, f: candidateF };
          }
          if (Number.isFinite(candidateNorm) && candidateNorm < norm) {
            accepted = { w2: candidateW, dh: candidateH, f: candidateF };
            break;
          }
        } catch {
          // The candidate left the physical domain; try a shorter step.
        }
      }

      lambda *= 0.5;
    }

    const next = accepted ?? best;
    if (!next) {
      throw new Error(
        'El solver no pudo avanzar. Revisa los datos de entrada y los valores iniciales.',
      );
    }

    w2 = next.w2;
    dh = next.dh;
    f = next.f;
  }

  const norm = Math.max(Math.abs(f[0]), Math.abs(f[1]));
  throw new Error(
    `El solver no convergió (residuo ${norm.toExponential(2)}). Ajusta W₂ y Δh iniciales o los datos del problema.`,
  );
}

/** Solves the design case and returns the corrected scenario. */
export function solveDesign(inputs: TowerInputs): ScenarioResult {
  const solved = solveSystem(inputs);
  const core = simulateCore(inputs, solved.w2, solved.dh);
  return summarize(
    'corrected',
    'Corregido',
    'Solver 2×2 · 14 intervalos',
    inputs,
    solved.w2,
    solved.dh,
    core,
    core.intervals,
    0,
    true,
    solved.iterations,
  );
}

/** Runs the three scenarios shown in the interface. */
export function calculateAll(inputs: TowerInputs): CalculationBundle {
  return {
    literal: buildLiteral(inputs, false),
    intermediate: buildLiteral(inputs, true),
    corrected: solveDesign(inputs),
  };
}

/** Human-readable input validation. */
export function validateInputs(inputs: TowerInputs): string[] {
  const errors: string[] = [];

  const finite = (value: number): boolean => Number.isFinite(value);

  if (!finite(inputs.waterFlow) || inputs.waterFlow <= 0) {
    errors.push('El caudal de agua debe ser un número mayor que cero.');
  }
  if (!finite(inputs.waterHot) || !finite(inputs.waterCold)) {
    errors.push('Las temperaturas del agua deben ser números válidos.');
  } else if (inputs.waterHot <= inputs.waterCold) {
    errors.push(
      'La temperatura de entrada del agua (Ti) debe ser mayor que la de salida (Ts).',
    );
  }
  if (!finite(inputs.airFlow) || inputs.airFlow <= 0) {
    errors.push('El caudal volumétrico de aire debe ser mayor que cero.');
  }
  if (!finite(inputs.airDryBulb)) {
    errors.push('La temperatura de bulbo seco del aire no es válida.');
  }
  if (
    !finite(inputs.airRelHumidity) ||
    inputs.airRelHumidity < 0 ||
    inputs.airRelHumidity > 100
  ) {
    errors.push('La humedad relativa debe estar entre 0 y 100 %.');
  }
  if (!finite(inputs.pressure) || inputs.pressure <= 0) {
    errors.push('La presión total debe ser mayor que cero.');
  }
  if (!finite(inputs.lewis) || inputs.lewis <= 0 || inputs.lewis > 2) {
    errors.push('El número de Lewis debe estar entre 0 y 2.');
  }
  if (
    !Number.isInteger(inputs.steps) ||
    inputs.steps < 2 ||
    inputs.steps > 60
  ) {
    errors.push('El número de incrementos debe ser un entero entre 2 y 60.');
  }
  if (!finite(inputs.w2) || inputs.w2 <= 0) {
    errors.push('La humedad específica supuesta W₂ debe ser mayor que cero.');
  }
  if (!finite(inputs.dh) || inputs.dh <= 0) {
    errors.push('El incremento de entalpía Δh debe ser mayor que cero.');
  }

  if (errors.length === 0) {
    const pv1 =
      (inputs.airRelHumidity / 100) * saturationPressurePa(inputs.airDryBulb);
    if (pv1 >= inputs.pressure) {
      errors.push(
        'La presión de vapor del aire supera la presión total. Revisa la humedad o la presión.',
      );
    } else {
      const w1 = humidityRatio(pv1, inputs.pressure);
      const wSatCold = humidityRatio(
        saturationPressurePa(inputs.waterCold),
        inputs.pressure,
      );
      const wSatHot = humidityRatio(
        saturationPressurePa(inputs.waterHot),
        inputs.pressure,
      );

      if (wSatCold <= w1) {
        errors.push(
          'El agua fría está por debajo del punto de rocío del aire de entrada: no existe fuerza impulsora.',
        );
      }
      if (inputs.w2 <= w1) {
        errors.push(
          'La humedad específica de salida W₂ debe ser mayor que la del aire de entrada.',
        );
      }
      if (inputs.w2 >= wSatHot) {
        errors.push(
          'La humedad específica de salida W₂ debe ser menor que la de saturación a la temperatura del agua caliente.',
        );
      }
    }
  }

  return errors;
}
