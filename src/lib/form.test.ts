import { describe, expect, it } from 'vitest';
import {
  EXCEL_INPUTS,
  calculateAll,
  validateInputs,
} from '../thermo/incremental';
import {
  EMPTY_DRAFT,
  convertAirFlowDraft,
  draftFromInputs,
  parseDecimalInput,
  resolveDraft,
  type InputDraft,
} from './form';

function close(actual: number, expected: number, rel = 1e-9): void {
  expect(
    Math.abs(actual - expected),
    `esperado ${expected}, obtenido ${actual}`,
  ).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(expected)));
}

function requiredDraft(overrides: Partial<InputDraft> = {}): InputDraft {
  return {
    ...EMPTY_DRAFT,
    waterFlow: 6.7,
    waterHot: 35,
    waterCold: 25,
    airFlow: 8.7,
    airDryBulb: 18,
    airRelHumidity: 45,
    pressure: 65000,
    ...overrides,
  };
}

describe('formulario vacío de la calculadora', () => {
  it('arranca sin ningún dato y sin intentar calcular', () => {
    const { inputs, missing } = resolveDraft(EMPTY_DRAFT);

    expect(inputs).toBeNull();
    expect(missing).toHaveLength(7);
    expect(missing).toContain('Caudal de agua');
    expect(missing).toContain('Caudal de aire');
    expect(missing).toContain('Presión total');
  });

  it('calcula el ejercicio al completar los datos obligatorios', () => {
    const { inputs, missing } = resolveDraft(requiredDraft());

    expect(missing).toEqual([]);
    expect(inputs).not.toBeNull();
    expect(inputs!.steps).toBe(14);
    expect(inputs!.w2).toBe(0.024);
    expect(inputs!.dh).toBe(3.1);
    expect(validateInputs(inputs!)).toEqual([]);

    const fromForm = calculateAll(inputs!);
    const reference = calculateAll(EXCEL_INPUTS);
    close(fromForm.corrected.ntu, reference.corrected.ntu, 1e-12);
    close(fromForm.corrected.ct, reference.corrected.ct, 1e-12);
    close(fromForm.corrected.qAir, reference.corrected.qAir, 1e-12);
    close(fromForm.corrected.w2, reference.corrected.w2, 1e-12);
    close(fromForm.literal!.ntu, reference.literal!.ntu, 1e-12);
  });

  it('acepta el caudal másico sin pedir el volumétrico', () => {
    const { inputs, missing } = resolveDraft(
      requiredDraft({
        airFlowMode: 'mass',
        airFlow: null,
        airMassFlow: EXCEL_INPUTS.airMassFlow,
      }),
    );

    expect(missing).toEqual([]);
    expect(inputs).not.toBeNull();
    expect(validateInputs(inputs!)).toEqual([]);
    const fromForm = calculateAll(inputs!);
    const reference = calculateAll(EXCEL_INPUTS);
    close(fromForm.corrected.ntu, reference.corrected.ntu, 1e-12);
    close(fromForm.corrected.qAir, reference.corrected.qAir, 1e-12);
  });

  it('respeta los valores opcionales escritos por el usuario', () => {
    const { inputs } = resolveDraft(
      requiredDraft({ steps: 10, w2: 0.02, dh: 2.5 }),
    );

    expect(inputs).not.toBeNull();
    expect(inputs!.steps).toBe(10);
    expect(inputs!.w2).toBe(0.02);
    expect(inputs!.dh).toBe(2.5);
    expect(validateInputs(inputs!)).toEqual([]);
  });

  it('convierte el caudal al cambiar de modo sin cambiar el resultado', () => {
    const volumetric = requiredDraft();
    const mass = convertAirFlowDraft(volumetric, 'mass');

    expect(mass.airFlowMode).toBe('mass');
    close(mass.airMassFlow ?? NaN, EXCEL_INPUTS.airMassFlow, 1e-12);
    const back = convertAirFlowDraft(mass, 'volumetric');
    close(back.airFlow ?? NaN, 8.7, 1e-12);

    const resolvedMass = resolveDraft(mass).inputs!;
    const resolvedVolumetric = resolveDraft(volumetric).inputs!;
    close(
      calculateAll(resolvedMass).corrected.ntu,
      calculateAll(resolvedVolumetric).corrected.ntu,
      1e-12,
    );
  });

  it('no inventa un caudal si faltan las condiciones del aire para convertir', () => {
    const started = convertAirFlowDraft(
      { ...EMPTY_DRAFT, airFlow: 8.7 },
      'mass',
    );

    expect(started.airFlowMode).toBe('mass');
    expect(started.airMassFlow).toBeNull();
    expect(resolveDraft(started).inputs).toBeNull();
  });

  it('acepta números con coma o punto decimal como los de Excel', () => {
    expect(parseDecimalInput('6,7')).toBe(6.7);
    expect(parseDecimalInput('6.7')).toBe(6.7);
    expect(parseDecimalInput('0,024')).toBe(0.024);
    expect(parseDecimalInput('3,1')).toBe(3.1);
    expect(parseDecimalInput(' 65000 ')).toBe(65000);
    expect(parseDecimalInput('6,')).toBe(6);
    expect(parseDecimalInput('-5,5')).toBe(-5.5);
    expect(parseDecimalInput('')).toBeNull();
    expect(parseDecimalInput('abc')).toBeNull();
  });

  it('carga el ejemplo del Excel en el formulario', () => {
    const draft = draftFromInputs(EXCEL_INPUTS);
    const { inputs, missing } = resolveDraft(draft);

    expect(missing).toEqual([]);
    expect(inputs).not.toBeNull();
    close(inputs!.airMassFlow, EXCEL_INPUTS.airMassFlow, 1e-12);
    expect(inputs!.steps).toBe(EXCEL_INPUTS.steps);
    expect(inputs!.w2).toBe(EXCEL_INPUTS.w2);
    expect(inputs!.dh).toBe(EXCEL_INPUTS.dh);
  });
});
