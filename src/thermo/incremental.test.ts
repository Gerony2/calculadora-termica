import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INPUTS,
  EXCEL_INPUTS,
  buildLiteral,
  calculateAll,
  solveDesign,
  validateInputs,
} from './incremental';
import {
  dewPointC,
  humidityRatio,
  moistAirDensity,
  moistAirEnthalpy,
  saturationPressurePa,
  specificVolume,
  wetBulbC,
} from './psychrometrics';

function close(actual: number, expected: number, rel = 1e-9): void {
  expect(
    Math.abs(actual - expected),
    `esperado ${expected}, obtenido ${actual}`,
  ).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(expected)));
}

describe('psicrometría del Excel', () => {
  it('reproduce la presión de saturación de Antoine', () => {
    close(saturationPressurePa(18), 2101.5534214978406);
    close(saturationPressurePa(25), 3223.8536322548166);
    close(saturationPressurePa(35), 5718.459514242995);
  });

  it('calcula humedad, entalpía, volumen y densidad del aire de entrada', () => {
    const pv = 945.6990396740289;
    const w = humidityRatio(pv, 65000);
    close(w, 0.00918304384670591);
    close(moistAirEnthalpy(18, w), 41.38224096859919);
    close(specificVolume(18, pv, 65000), 1.304518958871404);
    close(moistAirDensity(18, w, 65000), 0.7736043379124307);
    close(dewPointC(pv), 5.889034979349674);
    close(wetBulbC(18, w, 65000), 10.224240074879532);
  });
});

describe('método incremental · ejemplo MEC 3338', () => {
  it('reproduce la columna "Excel" (13 de 14 intervalos)', () => {
    const result = buildLiteral(EXCEL_INPUTS, false);

    close(result.airMassFlow, 6.669124998786333);
    close(result.specificVolume, 1.304518958871404);
    expect(result.states).toHaveLength(15);
    expect(result.intervals).toHaveLength(14);
    expect(result.intervalsUsed).toHaveLength(13);

    const first = result.states[0];
    close(first.pvsAir, 2101.5534214978406);
    close(first.pvAir, 945.6990396740289);
    close(first.wAir, 0.00918304384670591);
    close(first.hAir, 41.38224096859919);
    close(first.waterTemp, 25);
    close(first.pvsWater, 3223.8536322548166);
    close(first.wSatWater, 0.03245910259733965);
    close(first.hSatWater, 107.83956386672276);
    close(first.dw, 0.0010977053390041638);
    close(first.dT, -0.7204607821878095);

    const last = result.states[14];
    close(last.airDryBulb, 22.987045497398377);
    close(last.airRelHumidity, 85.51002671923808);
    close(last.wAir, 0.02429289514722786);
    close(last.hAir, 84.78224096859917);
    close(last.waterTemp, 34.951900533608026);

    close(result.intervals[0].j, 0.04665226965046644);
    close(result.intervals[12].j, 0.03206110877376054);
    close(result.ntu, 0.5144471683879484);
    close(result.ct, 0.5120764882464042);
    close(result.qAir, 268.765737451089);
    close(result.evaporation, 0.10076948703625511);
    close(result.residuals.waterTemp, -0.048099466391974);
    close(result.residuals.w2, 0.00029289514722786);
  });

  it('calcula el escenario intermedio con los 14 intervalos', () => {
    const result = buildLiteral(EXCEL_INPUTS, true);

    expect(result.intervalsUsed).toHaveLength(14);
    close(result.intervals[13].j, 0.030817659262565376);
    close(result.ntu, 0.5452648276505142);
    close(result.ct, 0.5427521332899948);
    close(result.qAir, 289.44002494732666);
  });

  it('resuelve W₂ y Δh y cierra el balance', () => {
    const result = solveDesign(EXCEL_INPUTS);

    close(result.w2, 0.024361055209);
    close(result.dh, 3.114056192506);
    close(result.ntu, 0.547084924287);
    close(result.ct, 0.54456384254);
    close(result.qAir, 290.752420015);
    close(result.evaporation, 0.101224055009);
    close(result.qWater, 291.055097357);
    close(result.intervals[13].j, 0.030870583292);

    const last = result.finalState;
    close(last.airDryBulb, 23.009435124);
    close(last.airRelHumidity, 85.625002215);
    close(last.wAir, 0.024361055209);
    close(last.waterTemp, 35);
    expect(Math.abs(result.residuals.waterTemp)).toBeLessThan(1e-9);
    expect(Math.abs(result.residuals.w2)).toBeLessThan(1e-9);
    expect(result.converged).toBe(true);
    expect(result.iterations).toBeLessThan(10);
  });

  it('entrega los tres escenarios de la interfaz', () => {
    const bundle = calculateAll(EXCEL_INPUTS);
    expect(bundle.literal.kind).toBe('literal');
    expect(bundle.literal.label).toBe('Excel');
    expect(bundle.intermediate.intervalsUsed).toHaveLength(14);
    expect(bundle.corrected.kind).toBe('corrected');
  });

  it('converge con otro número de intervalos', () => {
    const result = solveDesign({ ...EXCEL_INPUTS, steps: 10 });

    expect(result.converged).toBe(true);
    expect(result.intervalsUsed).toHaveLength(10);
    close(result.finalState.waterTemp, 35);
    expect(Math.abs(result.residuals.w2)).toBeLessThan(1e-9);
    expect(result.ntu).toBeGreaterThan(0.5);
    expect(result.ntu).toBeLessThan(0.57);
  });

  it('llega al mismo resultado desde otra suposición inicial', () => {
    const result = solveDesign({ ...EXCEL_INPUTS, w2: 0.02, dh: 2.5 });

    close(result.w2, 0.024361055209, 1e-7);
    close(result.dh, 3.114056192506, 1e-7);
    close(result.ntu, 0.547084924287, 1e-7);
  });
});

describe('condiciones iniciales al nivel del mar', () => {
  it('arranca a 101 325 Pa', () => {
    expect(DEFAULT_INPUTS.pressure).toBe(101325);
    expect(EXCEL_INPUTS.pressure).toBe(65000);
    expect(validateInputs(DEFAULT_INPUTS)).toEqual([]);
  });

  it('calcula los dos escenarios sin errores', () => {
    const bundle = calculateAll(DEFAULT_INPUTS);

    expect(bundle.literal.states).toHaveLength(15);
    expect(Math.abs(bundle.literal.finalState.waterTemp - 35)).toBeLessThan(0.1);
    expect(bundle.corrected.converged).toBe(true);
    close(bundle.corrected.finalState.waterTemp, 35);
    expect(bundle.corrected.ntu).toBeGreaterThan(0.45);
    expect(bundle.corrected.ntu).toBeLessThan(0.6);
  });
});

describe('validación de entradas', () => {
  it('acepta el caso del Excel', () => {
    expect(validateInputs(EXCEL_INPUTS)).toEqual([]);
  });

  it('rechaza un rango de agua inválido', () => {
    const errors = validateInputs({
      ...EXCEL_INPUTS,
      waterHot: 20,
      waterCold: 25,
    });
    expect(errors.join(' ')).toContain('mayor que la de salida');
  });

  it('rechaza humedad relativa fuera de rango', () => {
    const errors = validateInputs({ ...EXCEL_INPUTS, airRelHumidity: 120 });
    expect(errors.join(' ')).toContain('humedad relativa');
  });

  it('rechaza un número de incrementos inválido', () => {
    const errors = validateInputs({ ...EXCEL_INPUTS, steps: 1 });
    expect(errors.join(' ')).toContain('incrementos');
  });

  it('rechaza W₂ menor que la humedad del aire', () => {
    const errors = validateInputs({ ...EXCEL_INPUTS, w2: 0.005 });
    expect(errors.join(' ')).toContain('W₂');
  });

  it('rechaza una presión menor que la presión de vapor', () => {
    const errors = validateInputs({ ...EXCEL_INPUTS, pressure: 500 });
    expect(errors.join(' ')).toContain('presión');
  });

  it('rechaza un número de Lewis inválido', () => {
    const errors = validateInputs({ ...EXCEL_INPUTS, lewis: 0 });
    expect(errors.join(' ')).toContain('Lewis');
  });
});
