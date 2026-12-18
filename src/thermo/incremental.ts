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
  wetBulbC,
} from './psychrometrics';

/** How the inlet air flow is entered: volumetric (m³/s) or mass (kg/s). */
export type AirFlowMode = 'volumetric' | 'mass';

export interface TowerInputs {
  /** Water mass flow at the hot inlet (kg/s). */
  waterFlow: number;
  /** Hot water inlet temperature (°C). */
  waterHot: number;
  /** Cold water outlet temperature (°C). */
  waterCold: number;
  /** Air volumetric flow at the inlet (m³/s), used when airFlowMode = volumetric. */
  airFlow: number;
  /** Dry-air mass flow at the inlet (kg/s), used when airFlowMode = mass. */
  airMassFlow: number;
  /** Active air flow input. */
  airFlowMode: AirFlowMode;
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

/**
 * Case of the course workbook (P = 65 000 Pa).
 *
 * The sheet gives 8.7 m³/s of air at 18 °C, 45 % and 65 000 Pa; `airMassFlow`
 * is that same flow in kg/s of dry air, computed with the inlet specific
 * volume so both input modes give the same result.
 */
const EXCEL_AIR_MASS_FLOW =
  8.7 / specificVolume(18, 0.45 * saturationPressurePa(18), 65000);

export const EXCEL_INPUTS: TowerInputs = {
  waterFlow: 6.7,
  waterHot: 35,
  waterCold: 25,
  airFlow: 8.7,
  airMassFlow: EXCEL_AIR_MASS_FLOW,
  airFlowMode: 'volumetric',
  airDryBulb: 18,
  airRelHumidity: 45,
  pressure: 65000,
  lewis: 0.8989,
  steps: 14,
  w2: 0.024,
  dh: 3.1,
};

/** Initial state of the app: the course workbook case. */
export const DEFAULT_INPUTS: TowerInputs = { ...EXCEL_INPUTS };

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
  /** Workbook column (13 intervals, fixed assumptions), or null if not physical. */
  literal: ScenarioResult | null;
  /** Diagnostic 14-interval column with the same assumptions, or null. */
  intermediate: ScenarioResult | null;
  /** Solved column; always present when the inputs are valid and solvable. */
  corrected: ScenarioResult;
  literalError: string | null;
  intermediateError: string | null;
}

/** Specific volume of the inlet air (m³/kg dry air). */
export function inletSpecificVolume(inputs: TowerInputs): number {
  const pv =
    (inputs.airRelHumidity / 100) * saturationPressurePa(inputs.airDryBulb);
  return specificVolume(inputs.airDryBulb, pv, inputs.pressure);
}

/** Dry-air mass flow at the inlet (kg/s) according to the active input mode. */
export function inletAirMassFlow(inputs: TowerInputs): number {
  return inputs.airFlowMode === 'mass'
    ? inputs.airMassFlow
    : inputs.airFlow / inletSpecificVolume(inputs);
}

function simulateCore(inputs: TowerInputs, w2: number, dh: number): SimulationCore {
  const steps = Math.round(inputs.steps);
  const pressure = inputs.pressure;
  const pv1 = (inputs.airRelHumidity / 100) * saturationPressurePa(inputs.airDryBulb);
  const w1 = humidityRatio(pv1, pressure);
  const h1 = moistAirEnthalpy(inputs.airDryBulb, w1);
  const v1 = specificVolume(inputs.airDryBulb, pv1, pressure);
  const airMassFlow = inletAirMassFlow(inputs);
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
    includeLast ? `Excel · ${steps} intervalos` : 'Excel',
    includeLast
      ? `Mismas suposiciones, incluyendo el intervalo ${steps} (diagnóstico)`
      : `${used.length} de ${core.intervals.length} intervalos, tal como la hoja`,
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

const DH_MIN = 1e-6;
const DH_MAX = 1e4;

interface SolveContext {
  w1: number;
  wSatHot: number;
  /** Upper bound for W₂: saturation at the hot water or L/G (water balance). */
  wMax: number;
  rangeW: number;
  scaleT: number;
  scaleW: number;
  tolT: number;
  tolW: number;
  ratio: number;
  steps: number;
}

interface SolveState {
  w2: number;
  dh: number;
  f: [number, number];
  iterations: number;
}

/** Evaluates the residual, returning null when the march leaves the physical domain. */
function safeResidual(
  inputs: TowerInputs,
  w2: number,
  dh: number,
): [number, number] | null {
  try {
    const f = residual(inputs, w2, dh);
    return Number.isFinite(f[0]) && Number.isFinite(f[1]) ? f : null;
  } catch {
    return null;
  }
}

/**
 * Damped Newton / Levenberg–Marquardt on scaled variables
 *   x = (W₂ − W₁) / (W_max − W₁) ∈ (0, 1),   y = ln(Δh).
 * Working with x and ln(Δh) keeps the two unknowns well conditioned across
 * very different tower sizes. Returns null if this starting point fails.
 */
function optimizeFrom(
  inputs: TowerInputs,
  ctx: SolveContext,
  w2Start: number,
  dhStart: number,
  maxIterations: number,
): SolveState | null {
  const { w1, rangeW, scaleT, scaleW, tolT, tolW } = ctx;
  const xMin = 1e-9;
  const xMax = 1 - 1e-9;
  const yMin = Math.log(DH_MIN);
  const yMax = Math.log(DH_MAX);
  const h = 1e-6;

  const toW = (x: number) => w1 + x * rangeW;
  const clampX = (x: number) => Math.min(xMax, Math.max(xMin, x));
  const clampY = (y: number) => Math.min(yMax, Math.max(yMin, y));

  let x = clampX((w2Start - w1) / rangeW);
  let y = clampY(Math.log(Math.min(DH_MAX, Math.max(DH_MIN, dhStart))));

  const evalAt = (xx: number, yy: number) =>
    safeResidual(inputs, toW(xx), Math.exp(yy));
  const scaled = (f: [number, number]): [number, number] => [
    f[0] / scaleT,
    f[1] / scaleW,
  ];
  const meritFrom = (f: [number, number]) => {
    const s = scaled(f);
    return s[0] * s[0] + s[1] * s[1];
  };
  const isConverged = (f: [number, number]) =>
    Math.abs(f[0]) <= tolT && Math.abs(f[1]) <= tolW;

  let f = evalAt(x, y);
  if (!f) return null;

  // Keep the best point seen in case the iteration stalls near the solution.
  let best: { x: number; y: number; f: [number, number] } = { x, y, f };
  let bestMerit = meritFrom(f);
  let lambda = 1e-9;
  let iterations = 0;

  for (let iter = 0; iter < maxIterations; iter += 1) {
    if (isConverged(f)) {
      return { w2: toW(x), dh: Math.exp(y), f, iterations };
    }
    iterations += 1;

    const sF = scaled(f);
    const xp = Math.min(xMax, x + h);
    const xm = Math.max(xMin, x - h);
    const yp = Math.min(yMax, y + h);
    const ym = Math.max(yMin, y - h);
    const fxp = evalAt(xp, y);
    const fxm = evalAt(xm, y);
    const fyp = evalAt(x, yp);
    const fym = evalAt(x, ym);

    const column = (
      plus: [number, number] | null,
      minus: [number, number] | null,
      upper: number,
      lower: number,
      coord: number,
    ): [number, number] | null => {
      if (plus && minus) {
        const sp = scaled(plus);
        const sm = scaled(minus);
        const step = upper - lower;
        return [(sp[0] - sm[0]) / step, (sp[1] - sm[1]) / step];
      }
      if (plus && upper > coord) {
        const sp = scaled(plus);
        const step = upper - coord;
        return [(sp[0] - sF[0]) / step, (sp[1] - sF[1]) / step];
      }
      if (minus && lower < coord) {
        const sm = scaled(minus);
        const step = coord - lower;
        return [(sF[0] - sm[0]) / step, (sF[1] - sm[1]) / step];
      }
      return null;
    };

    const colX = column(fxp, fxm, xp, xm, x);
    const colY = column(fyp, fym, yp, ym, y);
    if (!colX || !colY) break;

    const [j00, j10] = colX;
    const [j01, j11] = colY;
    const currentMerit = meritFrom(f);
    let moved = false;

    // Try a Newton step first (small λ); if it fails, add damping (LM).
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const a = j00 * j00 + j10 * j10 + lambda;
      const b = j00 * j01 + j10 * j11;
      const d = j01 * j01 + j11 * j11 + lambda;
      const g0 = j00 * sF[0] + j10 * sF[1];
      const g1 = j01 * sF[0] + j11 * sF[1];
      const det = a * d - b * b;
      if (!(det > 0) || !Number.isFinite(det)) {
        lambda = Math.max(lambda * 10, 1e-9);
        continue;
      }

      let dx = -(d * g0 - b * g1) / det;
      let dy = -(-b * g0 + a * g1) / det;
      const maxDx = 0.35;
      const maxDy = 2;
      const limit = Math.max(Math.abs(dx) / maxDx, Math.abs(dy) / maxDy, 1);
      dx /= limit;
      dy /= limit;

      const nx = clampX(x + dx);
      const ny = clampY(y + dy);
      if (nx === x && ny === y) {
        lambda = Math.max(lambda * 10, 1e-9);
        continue;
      }

      const nf = evalAt(nx, ny);
      if (nf) {
        const nextMerit = meritFrom(nf);
        if (nextMerit < currentMerit) {
          x = nx;
          y = ny;
          f = nf;
          lambda = Math.max(lambda * 0.25, 1e-12);
          moved = true;
          if (nextMerit < bestMerit) {
            bestMerit = nextMerit;
            best = { x, y, f };
          }
          break;
        }
      }
      lambda = Math.max(lambda * 10, 1e-9);
      if (lambda > 1e12) break;
    }

    if (!moved) break;
  }

  if (isConverged(best.f)) {
    return { w2: toW(best.x), dh: Math.exp(best.y), f: best.f, iterations };
  }
  return null;
}

/** Returns true when a solved march is physically meaningful. */
function isPhysicalSolution(
  w2: number,
  dh: number,
  core: SimulationCore,
): boolean {
  const first = core.states[0];
  const last = core.states[core.states.length - 1];
  if (!(w2 > first.wAir)) return false;
  if (!(last.waterTemp > first.waterTemp)) return false;
  if (!(dh > 0)) return false;
  for (const state of core.states) {
    // Air always picks up moisture and the water always warms as the air
    // moves from the cold end to the hot end.
    if (!(state.dw > 0) || !(state.dT < 0)) return false;
  }
  for (const interval of core.intervals) {
    if (!(interval.driving > 0) || !(interval.j > 0)) return false;
  }
  return true;
}

/**
 * Solves the 2×2 system for the air outlet humidity ratio W₂ and the enthalpy
 * increment Δh such that the march finishes at the hot water temperature and
 * the outlet humidity ratio matches the value used in the water-flow balance.
 *
 * Tries the user's guesses first, then an energy-balance estimate and finally
 * a grid of starting points, so the result does not depend on how good the
 * initial guesses are. Only physically meaningful roots are accepted: roots
 * with condensation (Δw < 0) or with the water heating up along the tower are
 * algebraic artifacts of the coarse marching scheme.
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
  const airMassFlow = inletAirMassFlow(inputs);
  const ratio = inputs.waterFlow / airMassFlow;
  const steps = Math.round(inputs.steps);
  // W₂ cannot exceed saturation at the hot water nor the water-flow balance.
  const wMax = Math.min(wSatHot, w1 + ratio);
  const rangeW = wMax - w1;
  const scaleT = Math.max(1, Math.abs(inputs.waterHot - inputs.waterCold));
  const scaleW = Math.max(rangeW, 1e-3);

  const ctx: SolveContext = {
    w1,
    wSatHot,
    wMax,
    rangeW,
    scaleT,
    scaleW,
    tolT: 1e-10 * Math.max(1, scaleT / 10),
    tolW: 1e-12,
    ratio,
    steps,
  };

  const clampW = (w: number) =>
    Math.min(
      w1 + rangeW * (1 - 1e-7),
      Math.max(w1 + rangeW * 1e-7, w),
    );
  const clampDh = (dh: number) => Math.min(DH_MAX, Math.max(DH_MIN, dh));

  const deltaT = inputs.waterHot - inputs.waterCold;
  const qPerAir = CP_WATER * ratio * deltaT;
  const dhEst = qPerAir / Math.max(1, steps);
  const w2Est = w1 + Math.min(rangeW * 0.9, Math.max(rangeW * 0.05, qPerAir / 2600));

  const seeds: Array<[number, number]> = [
    [clampW(inputs.w2), clampDh(inputs.dh)],
    [clampW(w2Est), clampDh(dhEst)],
  ];

  // Deterministic grid of extra starts, only used if the first two fail.
  const wFractions = [0.05, 0.2, 0.4, 0.65, 0.9];
  const dhFactors = [0.15, 0.5, 1, 2.5, 8];
  for (const wf of wFractions) {
    for (const df of dhFactors) {
      seeds.push([clampW(w1 + wf * rangeW), clampDh(dhEst * df)]);
    }
  }
  // Very small Δh can be needed for towers with a huge air flow.
  seeds.push([clampW(w1 + 0.001 * rangeW), clampDh(1e-3)]);
  seeds.push([clampW(w1 + 0.3 * rangeW), clampDh(dhEst / 50)]);

  let iterations = 0;
  for (const [w2, dh] of seeds) {
    const solved = optimizeFrom(inputs, ctx, w2, dh, 90);
    iterations += solved?.iterations ?? 0;
    if (solved) {
      try {
        const core = simulateCore(inputs, solved.w2, solved.dh);
        if (isPhysicalSolution(solved.w2, solved.dh, core)) {
          return { w2: solved.w2, dh: solved.dh, iterations };
        }
      } catch {
        // Not physical: try the next starting point.
      }
    }
  }

  throw new Error(
    'No se encontró una solución física para este ejercicio con los datos indicados. ' +
      'Comprueba que el caudal de aire sea suficiente para enfriar el agua hasta Ts ' +
      '(por encima del bulbo húmedo del aire de entrada), que L/G no sea demasiado grande ' +
      'ni demasiado pequeño y que Ts supere el punto de rocío del aire.',
  );
}

/** Solves the design case and returns the corrected scenario. */
export function solveDesign(inputs: TowerInputs): ScenarioResult {
  // A very coarse user grid can make the explicit march overshoot the
  // saturation curve even when the tower itself is solvable. In that case the
  // corrected column refines the grid internally; the workbook case (N = 14)
  // is solved directly and keeps its exact reference values.
  const maxSteps = 240;
  let effective = inputs;
  let lastError: unknown = null;
  for (;;) {
    try {
      const solved = solveSystem(effective);
      const core = simulateCore(effective, solved.w2, solved.dh);
      const refined = effective.steps !== inputs.steps;
      return summarize(
        'corrected',
        'Corregido',
        refined
          ? `Solver 2×2 · ${Math.round(effective.steps)} intervalos (malla refinada)`
          : `Solver 2×2 · ${Math.round(effective.steps)} intervalos`,
        inputs,
        solved.w2,
        solved.dh,
        core,
        core.intervals,
        0,
        true,
        solved.iterations,
      );
    } catch (cause) {
      lastError = cause;
      const nextSteps = Math.min(maxSteps, Math.round(effective.steps) * 2);
      if (nextSteps <= effective.steps || effective.steps >= maxSteps) {
        throw lastError;
      }
      effective = { ...inputs, steps: nextSteps };
    }
  }
}

function messageOf(cause: unknown): string {
  return cause instanceof Error
    ? cause.message
    : 'No se pudo calcular este escenario con los datos indicados.';
}

/**
 * Runs the three scenarios shown in the interface.
 *
 * The corrected column is solved first. The literal and diagnostic columns
 * reproduce the workbook's fixed assumptions, which may lie outside the
 * physical domain for some inputs (bad guesses, huge steps); in that case they
 * are returned as null with an explanation instead of blocking the result.
 */
export function calculateAll(inputs: TowerInputs): CalculationBundle {
  const corrected = solveDesign(inputs);

  let literal: ScenarioResult | null = null;
  let literalError: string | null = null;
  try {
    literal = buildLiteral(inputs, false);
  } catch (cause) {
    literalError =
      `${messageOf(cause)} La columna Excel usa los N, W₂ y Δh escritos en el ` +
      'formulario; comprueba que coincidan con los de tu hoja.';
  }

  let intermediate: ScenarioResult | null = null;
  let intermediateError: string | null = null;
  try {
    intermediate = buildLiteral(inputs, true);
  } catch (cause) {
    intermediateError = messageOf(cause);
  }

  return {
    literal,
    intermediate,
    corrected,
    literalError,
    intermediateError,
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
  } else if (inputs.waterCold < 0 || inputs.waterHot > 100) {
    errors.push('Las temperaturas del agua deben estar entre 0 y 100 °C.');
  }
  if (inputs.airFlowMode === 'mass') {
    if (!finite(inputs.airMassFlow) || inputs.airMassFlow <= 0) {
      errors.push('El caudal másico de aire debe ser mayor que cero.');
    }
  } else if (!finite(inputs.airFlow) || inputs.airFlow <= 0) {
    errors.push('El caudal volumétrico de aire debe ser mayor que cero.');
  }
  if (!finite(inputs.airDryBulb)) {
    errors.push('La temperatura de bulbo seco del aire no es válida.');
  } else if (inputs.airDryBulb < -30 || inputs.airDryBulb > 100) {
    errors.push(
      'La temperatura de bulbo seco del aire debe estar entre −30 y 100 °C.',
    );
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
    }
    if (
      saturationPressurePa(inputs.waterCold) >= inputs.pressure ||
      saturationPressurePa(inputs.waterHot) >= inputs.pressure
    ) {
      errors.push(
        'La presión total es demasiado baja para la temperatura del agua: el agua herviría a esa presión.',
      );
    }

    if (errors.length === 0) {
      const w1 = humidityRatio(pv1, inputs.pressure);
      const twb = wetBulbC(inputs.airDryBulb, w1, inputs.pressure);
      if (!Number.isFinite(twb)) {
        errors.push(
          'No se pudo calcular el bulbo húmedo del aire de entrada. Revisa sus condiciones.',
        );
      } else if (inputs.waterCold <= twb) {
        errors.push(
          `La temperatura de salida del agua (Ts = ${inputs.waterCold.toFixed(
            1,
          )} °C) debe ser mayor que la temperatura de bulbo húmedo del aire de entrada (${twb.toFixed(
            1,
          )} °C): la torre no puede enfriar el agua por debajo de ese límite.`,
        );
      }

      if (errors.length === 0) {
        const airMassFlow = inletAirMassFlow(inputs);
        const ratio = inputs.waterFlow / airMassFlow;
        const h1 = moistAirEnthalpy(inputs.airDryBulb, w1);
        const wSatHot = humidityRatio(
          saturationPressurePa(inputs.waterHot),
          inputs.pressure,
        );
        const hSatHot = moistAirEnthalpy(inputs.waterHot, wSatHot);
        // Even without evaporation, the air cannot carry more enthalpy than
        // saturated air at the hot-water temperature.
        const qPerAir = ratio * CP_WATER * (inputs.waterHot - inputs.waterCold);
        if (qPerAir >= hSatHot - h1) {
          const minimumFlow =
            (inputs.waterFlow *
              CP_WATER *
              (inputs.waterHot - inputs.waterCold)) /
            Math.max(hSatHot - h1, 1e-9);
          errors.push(
            `Con el caudal de aire indicado no es posible enfriar el agua de ${inputs.waterHot.toFixed(
              1,
            )} a ${inputs.waterCold.toFixed(
              1,
            )} °C: el aire se saturaría antes de evacuar ese calor. Aumenta el caudal de aire (hacen falta al menos ~${minimumFlow.toFixed(
              2,
            )} kg/s de aire seco) o reduce el salto térmico del agua.`,
          );
        }
      }
    }
  }

  return errors;
}
