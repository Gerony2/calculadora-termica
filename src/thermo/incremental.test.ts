import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INPUTS,
  EXCEL_INPUTS,
  buildLiteral,
  calculateAll,
  inletAirMassFlow,
  inletSpecificVolume,
  solveDesign,
  validateInputs,
  type TowerInputs,
} from './incremental';
import {
  CP_WATER,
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

function expectPhysical(result: ReturnType<typeof solveDesign>): void {
  expect(result.converged).toBe(true);
  expect(Math.abs(result.residuals.waterTemp)).toBeLessThan(1e-6);
  expect(Math.abs(result.residuals.w2)).toBeLessThan(1e-8);
  expect(Number.isFinite(result.ntu)).toBe(true);
  expect(result.ntu).toBeGreaterThan(0);
  for (const state of result.states) {
    expect(state.dw).toBeGreaterThan(0);
    expect(state.dT).toBeLessThan(0);
  }
  for (const interval of result.intervals) {
    expect(interval.driving).toBeGreaterThan(0);
    expect(interval.j).toBeGreaterThan(0);
  }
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
    expect(bundle.literal).not.toBeNull();
    expect(bundle.intermediate).not.toBeNull();
    expect(bundle.literal!.kind).toBe('literal');
    expect(bundle.literal!.label).toBe('Excel');
    expect(bundle.intermediate!.intervalsUsed).toHaveLength(14);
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

describe('caso de referencia del Excel', () => {
  it('define el ejemplo del curso a 65 000 Pa', () => {
    expect(DEFAULT_INPUTS).toEqual(EXCEL_INPUTS);
    expect(DEFAULT_INPUTS.pressure).toBe(65000);
    expect(validateInputs(DEFAULT_INPUTS)).toEqual([]);
  });

  it('reproduce el ejemplo del Excel sin errores', () => {
    const bundle = calculateAll(DEFAULT_INPUTS);

    expect(bundle.literal).not.toBeNull();
    expect(bundle.literal!.states).toHaveLength(15);
    expect(bundle.literal!.label).toBe('Excel');
    close(bundle.literal!.ntu, 0.5144471683879484);
    close(bundle.corrected.finalState.waterTemp, 35);
    close(bundle.corrected.ntu, 0.547084924287, 1e-8);
  });
});

describe('entrada de aire volumétrica o másica', () => {
  it('da el mismo resultado con el caudal másico equivalente', () => {
    const volumetric = calculateAll(EXCEL_INPUTS);
    const mass = calculateAll({ ...EXCEL_INPUTS, airFlowMode: 'mass' });
    const volLiteral = volumetric.literal!;
    const massLiteral = mass.literal!;

    close(volLiteral.airMassFlow, EXCEL_INPUTS.airMassFlow);
    close(massLiteral.airMassFlow, EXCEL_INPUTS.airMassFlow);
    expect(massLiteral.states).toEqual(volLiteral.states);
    expect(mass.corrected.states).toEqual(volumetric.corrected.states);
    close(massLiteral.ntu, volLiteral.ntu, 1e-12);
    close(massLiteral.ct, volLiteral.ct, 1e-12);
    close(massLiteral.qAir, volLiteral.qAir, 1e-12);
    close(mass.corrected.ntu, volumetric.corrected.ntu, 1e-12);
    close(mass.corrected.ct, volumetric.corrected.ct, 1e-12);
    close(mass.corrected.qAir, volumetric.corrected.qAir, 1e-12);
    close(mass.corrected.w2, volumetric.corrected.w2, 1e-12);
    close(mass.corrected.dh, volumetric.corrected.dh, 1e-12);
  });

  it('relaciona ambos caudales con el volumen específico de entrada', () => {
    const v = inletSpecificVolume(EXCEL_INPUTS);
    close(v, 1.304518958871404);
    close(inletAirMassFlow(EXCEL_INPUTS), 8.7 / v);
    close(
      inletAirMassFlow({ ...EXCEL_INPUTS, airFlowMode: 'mass' }),
      EXCEL_INPUTS.airMassFlow,
    );
  });

  it('rechaza un caudal másico no positivo', () => {
    const errors = validateInputs({
      ...EXCEL_INPUTS,
      airFlowMode: 'mass',
      airMassFlow: 0,
    });
    expect(errors.join(' ')).toContain('caudal másico');
  });
});

describe('robustez del solver para otros ejercicios', () => {
  it('resuelve casos típicos con distintas presiones y condiciones', () => {
    const cases: TowerInputs[] = [
      {
        ...EXCEL_INPUTS,
        pressure: 101325,
        airDryBulb: 30,
        airRelHumidity: 60,
        waterHot: 37,
        waterCold: 29,
        waterFlow: 12,
        airFlowMode: 'mass',
        airMassFlow: 10,
      },
      {
        ...EXCEL_INPUTS,
        pressure: 60000,
        airDryBulb: 20,
        airRelHumidity: 20,
        waterHot: 55,
        waterCold: 35,
        waterFlow: 20,
        airFlowMode: 'mass',
        airMassFlow: 15,
        steps: 20,
      },
      {
        ...EXCEL_INPUTS,
        airDryBulb: 0,
        airRelHumidity: 80,
        waterHot: 20,
        waterCold: 10,
        waterFlow: 8,
        airFlowMode: 'mass',
        airMassFlow: 7,
        steps: 12,
      },
      {
        ...EXCEL_INPUTS,
        airDryBulb: 28,
        airRelHumidity: 95,
        waterHot: 40,
        waterCold: 30,
        waterFlow: 10,
        airFlowMode: 'mass',
        airMassFlow: 9,
        steps: 18,
      },
      {
        ...EXCEL_INPUTS,
        airDryBulb: 15,
        airRelHumidity: 40,
        waterHot: 30,
        waterCold: 20,
        waterFlow: 10,
        airFlowMode: 'mass',
        airMassFlow: 8,
        steps: 16,
      },
      {
        ...EXCEL_INPUTS,
        airDryBulb: 15,
        airRelHumidity: 40,
        waterHot: 30,
        waterCold: 20,
        waterFlow: 10,
        airFlowMode: 'mass',
        airMassFlow: 25,
        steps: 16,
      },
    ];

    for (const inputs of cases) {
      expect(validateInputs(inputs), JSON.stringify(inputs)).toEqual([]);
      expectPhysical(solveDesign(inputs));
    }
  });

  it('resuelve una muestra amplia de ejercicios físicamente posibles', () => {
    let seed = 24680;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const pick = (lo: number, hi: number) => lo + (hi - lo) * random();
    const logPick = (lo: number, hi: number) =>
      Math.exp(pick(Math.log(lo), Math.log(hi)));

    let accepted = 0;
    let attempts = 0;
    while (accepted < 60 && attempts < 6000) {
      attempts += 1;
      const pressure = pick(60000, 103000);
      const airDryBulb = pick(-5, 45);
      const airRelHumidity = pick(0, 98);
      const pv =
        (airRelHumidity / 100) * saturationPressurePa(airDryBulb);
      if (pv >= pressure) continue;
      const w1 = humidityRatio(pv, pressure);
      const twb = wetBulbC(airDryBulb, w1, pressure);
      if (!Number.isFinite(twb)) continue;

      const waterCold = twb + pick(2, 15);
      const waterHot = waterCold + pick(2, 18);
      if (waterHot > 70) continue;
      const ratio = pick(0.3, 3);
      const qPerAir = ratio * CP_WATER * (waterHot - waterCold);
      const h1 = moistAirEnthalpy(airDryBulb, w1);
      const hSatHot = moistAirEnthalpy(
        waterHot,
        humidityRatio(saturationPressurePa(waterHot), pressure),
      );
      // Stay clearly inside the thermodynamic feasibility envelope.
      if (qPerAir > 0.75 * (hSatHot - h1)) continue;

      const waterFlow = logPick(0.2, 1000);
      const inputs: TowerInputs = {
        waterFlow,
        waterHot,
        waterCold,
        airFlow: 0,
        airMassFlow: waterFlow / ratio,
        airFlowMode: 'mass',
        airDryBulb,
        airRelHumidity,
        pressure,
        lewis: 0.8989,
        steps: Math.round(pick(2, 60)),
        w2: 0.024,
        dh: 3.1,
      };
      if (validateInputs(inputs).length > 0) continue;
      accepted += 1;
      expectPhysical(solveDesign(inputs));
    }

    expect(accepted).toBe(60);
  });

  it('refina la malla cuando N es demasiado pequeño para el salto térmico', () => {
    const coarse: TowerInputs = {
      ...EXCEL_INPUTS,
      waterFlow: 46.52556658140611,
      waterHot: 28.010106012926514,
      waterCold: 17.622097736693064,
      airFlow: 0,
      airMassFlow: 46.52556658140611 / 1.3119322230108084,
      airFlowMode: 'mass',
      airDryBulb: 26.316920154960826,
      airRelHumidity: 35.86199811426923,
      pressure: 75908.00306946039,
      steps: 10,
    };

    expect(validateInputs(coarse)).toEqual([]);
    const result = solveDesign(coarse);
    expect(result.intervals.length).toBeGreaterThan(10);
    expectPhysical(result);
  });

  it('mantiene la columna corregida aunque los supuestos del Excel no sean físicos', () => {
    const bundle = calculateAll({ ...EXCEL_INPUTS, w2: 0.2, dh: 100 });

    expect(bundle.literal).toBeNull();
    expect(bundle.literalError).toBeTruthy();
    expect(bundle.corrected.converged).toBe(true);
    expectPhysical(bundle.corrected);
  });

  it('da el mismo resultado en modo másico con un caudal distinto', () => {
    const massInputs: TowerInputs = {
      ...EXCEL_INPUTS,
      airFlowMode: 'mass',
      airMassFlow: 6,
    };
    const volumetricInputs: TowerInputs = {
      ...massInputs,
      airFlowMode: 'volumetric',
      airFlow: 6 * inletSpecificVolume(massInputs),
    };

    const mass = calculateAll(massInputs);
    const volumetric = calculateAll(volumetricInputs);
    expect(mass.literal).not.toBeNull();
    expect(volumetric.literal).not.toBeNull();
    close(mass.corrected.ntu, volumetric.corrected.ntu, 1e-12);
    close(mass.corrected.ct, volumetric.corrected.ct, 1e-12);
    close(mass.corrected.qAir, volumetric.corrected.qAir, 1e-12);
    close(mass.literal!.ntu, volumetric.literal!.ntu, 1e-12);
  });

  it('acepta aire completamente seco', () => {
    const dry: TowerInputs = { ...EXCEL_INPUTS, airRelHumidity: 0 };
    expect(validateInputs(dry)).toEqual([]);
    expectPhysical(solveDesign(dry));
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

  it('acepta una W₂ inicial distinta porque el solver la corrige', () => {
    const errors = validateInputs({ ...EXCEL_INPUTS, w2: 0.005 });
    expect(errors).toEqual([]);
    const result = solveDesign({ ...EXCEL_INPUTS, w2: 0.005 });
    close(result.w2, 0.024361055209, 1e-7);
    close(result.ntu, 0.547084924287, 1e-7);
  });

  it('rechaza una presión menor que la presión de vapor', () => {
    const errors = validateInputs({ ...EXCEL_INPUTS, pressure: 500 });
    expect(errors.join(' ')).toContain('presión');
  });

  it('rechaza un caudal de aire insuficiente para el salto térmico', () => {
    const errors = validateInputs({
      ...EXCEL_INPUTS,
      airFlowMode: 'mass',
      airMassFlow: 0.2,
    });
    expect(errors.join(' ')).toContain('caudal de aire');
  });

  it('rechaza una salida de agua por debajo del bulbo húmedo', () => {
    const errors = validateInputs({ ...EXCEL_INPUTS, waterCold: 5 });
    expect(errors.join(' ')).toContain('bulbo húmedo');
  });

  it('rechaza un número de Lewis inválido', () => {
    const errors = validateInputs({ ...EXCEL_INPUTS, lewis: 0 });
    expect(errors.join(' ')).toContain('Lewis');
  });
});
