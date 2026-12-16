import { describe, expect, it } from 'vitest';
import {
  LEWIS_TABLE,
  LEWIS_TABLE_RANGE,
  interpolateLewis,
  saturationDegree,
} from './lewis';
import { humidityRatio, saturationPressurePa } from './psychrometrics';

describe('tabla de Lewis', () => {
  it('reproduce los nodos de la tabla', () => {
    expect(interpolateLewis(10, 0, 10).le).toBeCloseTo(0.90055, 5);
    expect(interpolateLewis(10, 1, 10).le).toBeCloseTo(0.89978, 5);
    expect(interpolateLewis(10, 0, 0.5).le).toBeCloseTo(0.92736, 5);
    expect(interpolateLewis(10, 1, 0.5).le).toBeCloseTo(0.92678, 5);

    expect(interpolateLewis(25, 0, 10).le).toBeCloseTo(0.89889, 5);
    expect(interpolateLewis(25, 1, 10).le).toBeCloseTo(0.89649, 5);
    expect(interpolateLewis(25, 0, 0.5).le).toBeCloseTo(0.92612, 5);
    expect(interpolateLewis(25, 1, 0.5).le).toBeCloseTo(0.92434, 5);

    expect(interpolateLewis(60, 0, 10).le).toBeCloseTo(0.89404, 5);
    expect(interpolateLewis(60, 1, 10).le).toBeCloseTo(0.87048, 5);
    expect(interpolateLewis(60, 0, 0.5).le).toBeCloseTo(0.92252, 5);
    expect(interpolateLewis(60, 1, 0.5).le).toBeCloseTo(0.90496, 5);
  });

  it('interpola linealmente en temperatura', () => {
    const result = interpolateLewis(12.5, 0, 10);
    expect(result.le).toBeCloseTo((0.90055 + 0.89993) / 2, 10);
    expect(result.temperatureUsed).toBe(12.5);
    expect(result.clampedTemperature).toBe(false);
  });

  it('interpola linealmente en grado de saturación', () => {
    const result = interpolateLewis(25, 0.5, 10);
    expect(result.le).toBeCloseTo((0.89889 + 0.89649) / 2, 10);
    expect(result.saturationUsed).toBe(0.5);
  });

  it('interpola bilinealmente en temperatura y saturación', () => {
    const result = interpolateLewis(22.5, 0.5, 10);
    expect(result.le).toBeCloseTo(0.89816, 5);
    expect(result.forced).toBeCloseTo(0.89816, 5);
    expect(result.natural).toBeCloseTo(0.92558, 5);
  });

  it('elige forzada o natural con el caudal másico de aire', () => {
    expect(interpolateLewis(25, 0, 1).regime).toBe('natural');
    expect(interpolateLewis(25, 0, 0.5).le).toBeCloseTo(0.92612, 5);
    expect(interpolateLewis(25, 0, 1.0001).regime).toBe('forced');
    expect(interpolateLewis(25, 0, 1.0001).le).toBeCloseTo(0.89889, 5);
  });

  it('recorta la temperatura al rango de la tabla', () => {
    const low = interpolateLewis(5, 0, 10);
    expect(low.temperatureUsed).toBe(LEWIS_TABLE_RANGE.min);
    expect(low.le).toBeCloseTo(0.90055, 5);
    expect(low.clampedTemperature).toBe(true);

    const high = interpolateLewis(70, 0, 10);
    expect(high.temperatureUsed).toBe(LEWIS_TABLE_RANGE.max);
    expect(high.le).toBeCloseTo(0.89404, 5);
    expect(high.clampedTemperature).toBe(true);
  });

  it('recorta el grado de saturación entre 0 y 1', () => {
    expect(interpolateLewis(25, -0.5, 10).saturationUsed).toBe(0);
    expect(interpolateLewis(25, 1.5, 10).saturationUsed).toBe(1);
  });

  it('deriva el grado de saturación del aire húmedo', () => {
    const pv = 0.45 * saturationPressurePa(18);
    const w = humidityRatio(pv, 65000);
    const mu = saturationDegree(18, w, 65000);
    expect(mu).toBeGreaterThan(0.44);
    expect(mu).toBeLessThan(0.45);
  });

  it('tiene temperaturas estrictamente crecientes', () => {
    for (let i = 1; i < LEWIS_TABLE.length; i += 1) {
      expect(LEWIS_TABLE[i].temperatureC).toBeGreaterThan(
        LEWIS_TABLE[i - 1].temperatureC,
      );
    }
  });
});
