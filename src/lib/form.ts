import {
  DEFAULT_INPUTS,
  inletSpecificVolume,
  type AirFlowMode,
  type TowerInputs,
} from '../thermo/incremental';

/**
 * Form state used by the calculator. Every numeric input starts empty (`null`)
 * so the user enters their own exercise; fields left empty on optional inputs
 * fall back to the reference defaults when the draft is resolved.
 */
export interface InputDraft {
  waterFlow: number | null;
  waterHot: number | null;
  waterCold: number | null;
  airFlow: number | null;
  airMassFlow: number | null;
  airFlowMode: AirFlowMode;
  airDryBulb: number | null;
  airRelHumidity: number | null;
  pressure: number | null;
  steps: number | null;
  w2: number | null;
  dh: number | null;
}

export type NumericDraftKey = Exclude<keyof InputDraft, 'airFlowMode'>;

export const EMPTY_DRAFT: InputDraft = {
  waterFlow: null,
  waterHot: null,
  waterCold: null,
  airFlow: null,
  airMassFlow: null,
  airFlowMode: 'volumetric',
  airDryBulb: null,
  airRelHumidity: null,
  pressure: null,
  steps: null,
  w2: null,
  dh: null,
};

const REQUIRED_FIELDS: Array<[NumericDraftKey, string]> = [
  ['waterFlow', 'Caudal de agua'],
  ['waterHot', 'Entrada (Ti)'],
  ['waterCold', 'Salida (Ts)'],
  ['airDryBulb', 'Bulbo seco'],
  ['airRelHumidity', 'Humedad relativa'],
  ['pressure', 'Presión total'],
];

function isNumber(value: number | null): value is number {
  return value !== null && Number.isFinite(value);
}

/**
 * Parses a number written with a decimal comma or dot. Accepts intermediate
 * text while the user is typing (e.g. "6," is read as 6).
 */
export function parseDecimalInput(text: string): number | null {
  const normalized = text.trim().replace(/\s+/g, '').replace(',', '.');
  if (
    normalized === '' ||
    normalized === '+' ||
    normalized === '-' ||
    normalized === '.' ||
    normalized === '+.' ||
    normalized === '-.'
  ) {
    return null;
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export interface DraftResolution {
  inputs: TowerInputs | null;
  missing: string[];
}

/** Specific volume of the inlet air, when the air state is complete enough. */
export function draftSpecificVolume(draft: InputDraft): number | null {
  const { airDryBulb, airRelHumidity, pressure } = draft;
  if (
    !isNumber(airDryBulb) ||
    !isNumber(airRelHumidity) ||
    !isNumber(pressure) ||
    pressure <= 0
  ) {
    return null;
  }
  const value = inletSpecificVolume({
    ...DEFAULT_INPUTS,
    airDryBulb,
    airRelHumidity,
    pressure,
  });
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Switches the air flow mode while keeping the same dry-air mass flow when
 * enough data is present to compute the inlet specific volume.
 */
export function convertAirFlowDraft(
  draft: InputDraft,
  mode: AirFlowMode,
): InputDraft {
  if (mode === draft.airFlowMode) return draft;
  const v = draftSpecificVolume(draft);
  if (v === null) return { ...draft, airFlowMode: mode };

  if (mode === 'mass') {
    return {
      ...draft,
      airFlowMode: 'mass',
      airMassFlow: isNumber(draft.airFlow)
        ? draft.airFlow / v
        : draft.airMassFlow,
    };
  }
  return {
    ...draft,
    airFlowMode: 'volumetric',
    airFlow: isNumber(draft.airMassFlow)
      ? draft.airMassFlow * v
      : draft.airFlow,
  };
}

/**
 * Turns a form draft into engine inputs. Returns `inputs: null` and the list
 * of missing labels until every required field has a finite value.
 */
export function resolveDraft(draft: InputDraft): DraftResolution {
  const missing: string[] = [];
  for (const [key, label] of REQUIRED_FIELDS) {
    if (!isNumber(draft[key])) missing.push(label);
  }
  const activeFlow =
    draft.airFlowMode === 'mass' ? draft.airMassFlow : draft.airFlow;
  if (!isNumber(activeFlow)) missing.push('Caudal de aire');
  if (missing.length > 0) return { inputs: null, missing };

  const v = draftSpecificVolume(draft);
  const airMassFlow =
    draft.airFlowMode === 'mass'
      ? (activeFlow as number)
      : v !== null
        ? (activeFlow as number) / v
        : 0;
  const airFlow =
    draft.airFlowMode === 'volumetric'
      ? (activeFlow as number)
      : v !== null
        ? (activeFlow as number) * v
        : 0;

  return {
    inputs: {
      waterFlow: draft.waterFlow as number,
      waterHot: draft.waterHot as number,
      waterCold: draft.waterCold as number,
      airFlow,
      airMassFlow,
      airFlowMode: draft.airFlowMode,
      airDryBulb: draft.airDryBulb as number,
      airRelHumidity: draft.airRelHumidity as number,
      pressure: draft.pressure as number,
      lewis: DEFAULT_INPUTS.lewis,
      steps: isNumber(draft.steps)
        ? Math.round(draft.steps)
        : DEFAULT_INPUTS.steps,
      w2: isNumber(draft.w2) ? draft.w2 : DEFAULT_INPUTS.w2,
      dh: isNumber(draft.dh) ? draft.dh : DEFAULT_INPUTS.dh,
    },
    missing: [],
  };
}

/** Populates the form from a complete set of inputs, e.g. the workbook case. */
export function draftFromInputs(inputs: TowerInputs): InputDraft {
  return { ...inputs };
}
