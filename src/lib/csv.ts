import type { ScenarioResult } from '../thermo/incremental';

function escapeText(text: string): string {
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Downloads a CSV file. Semicolons separate fields and decimals use a comma so
 * Excel in a Spanish locale opens the file directly, without an import wizard.
 */
export function downloadCsv(
  filename: string,
  rows: Array<Array<string | number>>,
): void {
  const content = rows
    .map((row) =>
      row
        .map((cell) =>
          typeof cell === 'number'
            ? cell.toFixed(8).replace('.', ',')
            : escapeText(cell),
        )
        .join(';'),
    )
    .join('\r\n');

  const blob = new Blob([`\uFEFF${content}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function statesToRows(
  scenario: ScenarioResult,
): Array<Array<string | number>> {
  return [
    [
      'Estado',
      'Tsa (°C)',
      'HR (%)',
      'Pvsa (Pa)',
      'Pva (Pa)',
      'Wa (kg/kg)',
      'ha (kJ/kg)',
      'Tw (°C)',
      'Pvsw (Pa)',
      'Ww (kg/kg)',
      'hw (kJ/kg)',
      'dw (kg/kg)',
      'dT (K)',
    ],
    ...scenario.states.map((state) => [
      state.index,
      state.airDryBulb,
      state.airRelHumidity,
      state.pvsAir,
      state.pvAir,
      state.wAir,
      state.hAir,
      state.waterTemp,
      state.pvsWater,
      state.wSatWater,
      state.hSatWater,
      state.dw,
      state.dT,
    ]),
  ];
}

export function intervalsToRows(
  scenario: ScenarioResult,
): Array<Array<string | number>> {
  const rows: Array<Array<string | number>> = [
    ['Intervalo', 'Prom Ww', 'Prom Wa', 'Prom dW', 'Ww - Wa', 'J = dW/(Ww-Wa)'],
    ...scenario.intervalsUsed.map((interval) => [
      `${interval.from} a ${interval.to}`,
      interval.wSatMean,
      interval.wAirMean,
      interval.dwMean,
      interval.driving,
      interval.j,
    ]),
  ];
  rows.push([
    'Total',
    '',
    '',
    '',
    '',
    scenario.ntu,
  ]);
  return rows;
}
