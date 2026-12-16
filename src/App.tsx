import { useMemo, useState } from 'react';
import {
  DEFAULT_INPUTS,
  EXCEL_INPUTS,
  calculateAll,
  validateInputs,
  type CalculationBundle,
  type ScenarioResult,
  type TowerInputs,
} from './thermo/incremental';
import { fmt, fmtInt, fmtPct } from './lib/format';
import { downloadCsv, intervalsToRows, statesToRows } from './lib/csv';
import { BarChart, LineChart } from './components/charts';
import {
  FieldGroup,
  Metric,
  NumberField,
  Pill,
  Tabs,
} from './components/ui';
import {
  AlertIcon,
  CheckIcon,
  DownloadIcon,
  InfoIcon,
  ResetIcon,
  TowerIcon,
} from './components/icons';

type ScenarioTab = 'literal' | 'corrected';
type DetailTab = 'estados' | 'intervalos' | 'graficas';

const COLORS = {
  literal: '#b45309',
  corrected: '#0b7a75',
  water: '#0b7a75',
  waterHot: '#b42318',
  air: '#2563eb',
  sat: '#7c3aed',
};

export default function App() {
  const [inputs, setInputs] = useState<TowerInputs>(DEFAULT_INPUTS);
  const [scenarioTab, setScenarioTab] = useState<ScenarioTab>('corrected');
  const [detailTab, setDetailTab] = useState<DetailTab>('estados');

  const errors = useMemo(() => validateInputs(inputs), [inputs]);

  const calculation = useMemo(() => {
    if (errors.length > 0) {
      return { bundle: null as CalculationBundle | null, error: null as string | null };
    }
    try {
      return { bundle: calculateAll(inputs), error: null as string | null };
    } catch (cause) {
      return {
        bundle: null,
        error: cause instanceof Error ? cause.message : 'No fue posible calcular la torre.',
      };
    }
  }, [inputs, errors]);

  const bundle = calculation.bundle;
  const fatalError = calculation.error;
  const selected: ScenarioResult | null = bundle
    ? bundle[scenarioTab]
    : null;

  const update = <K extends keyof TowerInputs>(key: K, value: TowerInputs[K]) => {
    setInputs((current) => ({ ...current, [key]: value }));
  };

  const reset = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setInputs(DEFAULT_INPUTS);
    setScenarioTab('corrected');
    setDetailTab('estados');
  };

  const loadExcelExample = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setInputs(EXCEL_INPUTS);
    setScenarioTab('corrected');
    setDetailTab('estados');
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand__mark">
            <TowerIcon className="brand__icon" />
          </span>
          <div>
            <strong>Torre de refrigeración</strong>
            <span>Calculadora térmica · MEC 3338</span>
          </div>
        </div>
        <div className="topbar__actions">
          <span className="topbar__badge">
            <CheckIcon className="badge-icon" />
            Método incremental
          </span>
          <button type="button" className="button button--ghost" onClick={loadExcelExample}>
            Ejemplo Excel
          </button>
          <button type="button" className="button button--ghost" onClick={reset}>
            <ResetIcon className="button__icon" />
            Restablecer
          </button>
        </div>
      </header>

      <section className="hero">
        <div>
          <p className="eyebrow">Psicrometría · NTU · Carga característica</p>
          <h1>Calcula tu torre de refrigeración paso a paso</h1>
          <p className="hero__text">
            Resuelve el enfriamiento del agua con el método incremental del curso y
            compara, columna a columna, el resultado literal del Excel con la versión
            corregida de 14 intervalos. Todo ocurre en tu navegador.
          </p>
        </div>
        <div className="hero__stats">
          <div>
            <span>Caso actual · agua</span>
            <strong>
              {fmt(inputs.waterFlow, 2)} kg/s · {fmt(inputs.waterHot, 1)} →{' '}
              {fmt(inputs.waterCold, 1)} °C
            </strong>
          </div>
          <div>
            <span>Caso actual · aire</span>
            <strong>
              {fmt(inputs.airDryBulb, 1)} °C · {fmt(inputs.airRelHumidity, 1)} % ·{' '}
              {fmt(inputs.pressure / 1000, 1)} kPa
            </strong>
          </div>
        </div>
      </section>

      {errors.length > 0 ? (
        <div className="alert alert--danger" role="alert">
          <AlertIcon className="alert__icon" />
          <div>
            <strong>Revisa los datos de entrada</strong>
            <ul>
              {errors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {fatalError ? (
        <div className="alert alert--danger" role="alert">
          <AlertIcon className="alert__icon" />
          <div>
            <strong>El cálculo no convergió</strong>
            <p>{fatalError}</p>
          </div>
        </div>
      ) : null}

      <div className="layout">
        <aside className="sidebar">
          <div className="panel">
            <div className="panel__head">
              <h2>Datos de entrada</h2>
              <span>Unidades del SI</span>
            </div>

            <FieldGroup title="Agua">
              <NumberField
                label="Caudal de agua"
                hint="L"
                value={inputs.waterFlow}
                onChange={(value) => update('waterFlow', value)}
                unit="kg/s"
                min={0}
              />
              <div className="field-row">
                <NumberField
                  label="Entrada"
                  hint="Ti"
                  value={inputs.waterHot}
                  onChange={(value) => update('waterHot', value)}
                  unit="°C"
                />
                <NumberField
                  label="Salida"
                  hint="Ts"
                  value={inputs.waterCold}
                  onChange={(value) => update('waterCold', value)}
                  unit="°C"
                />
              </div>
            </FieldGroup>

            <FieldGroup title="Aire">
              <NumberField
                label="Caudal volumétrico"
                hint="V̇"
                value={inputs.airFlow}
                onChange={(value) => update('airFlow', value)}
                unit="m³/s"
                min={0}
              />
              <div className="field-row">
                <NumberField
                  label="Bulbo seco"
                  hint="Tbs"
                  value={inputs.airDryBulb}
                  onChange={(value) => update('airDryBulb', value)}
                  unit="°C"
                />
                <NumberField
                  label="Humedad relativa"
                  hint="HR"
                  value={inputs.airRelHumidity}
                  onChange={(value) => update('airRelHumidity', value)}
                  unit="%"
                  min={0}
                  max={100}
                />
              </div>
              <NumberField
                label="Presión total"
                hint="P"
                value={inputs.pressure}
                onChange={(value) => update('pressure', value)}
                unit="Pa"
                min={0}
              />
            </FieldGroup>

            <FieldGroup title="Modelo">
              <NumberField
                label="Incrementos"
                hint="N"
                value={inputs.steps}
                onChange={(value) => update('steps', Math.round(value))}
                step={1}
                min={2}
                max={60}
              />

              <div className="field-row">
                <NumberField
                  label="W₂ supuesta"
                  hint="inicial"
                  value={inputs.w2}
                  onChange={(value) => update('w2', value)}
                  step={0.0001}
                />
                <NumberField
                  label="Δh supuesto"
                  hint="inicial"
                  value={inputs.dh}
                  onChange={(value) => update('dh', value)}
                  step={0.01}
                  unit="kJ/kg"
                />
              </div>
              <p className="field-note">
                <InfoIcon className="note-icon" />
                W₂ y Δh solo son el punto de partida del solver; la columna
                corregida los ajusta automáticamente.
              </p>
            </FieldGroup>
          </div>
        </aside>

        <main className="content">
          {bundle ? (
            <>
              <section className="results">
                <ScenarioCard
                  result={bundle.literal}
                  tone="literal"
                  caption="13 de 14 intervalos, igual que la hoja"
                  onExport={() => exportScenario(bundle.literal)}
                />
                <ScenarioCard
                  result={bundle.corrected}
                  tone="corrected"
                  caption={`Solver 2×2 · ${fmtInt(bundle.corrected.iterations)} iteraciones`}
                  onExport={() => exportScenario(bundle.corrected)}
                />
              </section>

              <section className="panel">
                <div className="panel__head">
                  <h2>Comparación lado a lado</h2>
                  <span>Mismas entradas, distinto tratamiento de los intervalos</span>
                </div>
                <ComparisonTable bundle={bundle} />
                <div className="callout">
                  <InfoIcon className="callout__icon" />
                  <p>
                    <strong>¿Por qué cambia el resultado?</strong> La hoja etiqueta 14
                    intervalos pero suma solo 13 (filas 32–44) y calcula el calor con
                    la entalpía del estado 2 en adelante. La columna corregida usa los
                    14 intervalos y resuelve <em>W₂</em> y <em>Δh</em> para cerrar el
                    balance. Con los 14 intervalos y las suposiciones originales se
                    obtiene NTU = {fmt(bundle.intermediate.ntu, 4)} y Q ={' '}
                    {fmt(bundle.intermediate.qAir, 2)} kW.
                  </p>
                </div>
              </section>

              <section className="panel">
                <div className="panel__head panel__head--wrap">
                  <div>
                    <h2>Detalle del cálculo</h2>
                    <span>
                      {selected?.label} · {selected?.description}
                    </span>
                  </div>
                  <Tabs
                    value={scenarioTab}
                    onChange={setScenarioTab}
                    options={[
                      { value: 'literal', label: 'Excel' },
                      { value: 'corrected', label: 'Corregido' },
                    ]}
                  />
                </div>

                <Tabs
                  size="sm"
                  value={detailTab}
                  onChange={setDetailTab}
                  options={[
                    { value: 'estados', label: 'Estados' },
                    { value: 'intervalos', label: 'Intervalos' },
                    { value: 'graficas', label: 'Gráficas' },
                  ]}
                />

                {selected ? (
                  detailTab === 'estados' ? (
                    <StatesTable result={selected} />
                  ) : detailTab === 'intervalos' ? (
                    <IntervalsTable result={selected} />
                  ) : (
                    <Charts result={selected} />
                  )
                ) : null}
              </section>

              <section className="panel">
                <div className="panel__head">
                  <h2>Datos derivados</h2>
                  <span>Calculados con el aire de entrada</span>
                </div>
                <div className="metrics">
                  <Metric
                    label="Volumen específico"
                    value={fmt(bundle.corrected.specificVolume, 4)}
                    unit="m³/kg"
                  />
                  <Metric
                    label="Caudal másico de aire"
                    value={fmt(bundle.corrected.airMassFlow, 4)}
                    unit="kg/s"
                  />
                  <Metric
                    label="Humedad del aire"
                    value={fmt(bundle.corrected.states[0].wAir, 5)}
                    unit="kg/kg"
                  />
                  <Metric
                    label="Entalpía del aire"
                    value={fmt(bundle.corrected.states[0].hAir, 3)}
                    unit="kJ/kg"
                  />
                  <Metric
                    label="Caudal agua / aire"
                    value={fmt(
                      inputs.waterFlow / bundle.corrected.airMassFlow,
                      4,
                    )}
                  />
                </div>
              </section>
            </>
          ) : null}
        </main>
      </div>

      <footer className="footer">
        <span>
          Modelo incremental con la presión de saturación de Antoine del Excel del
          curso (no ASHRAE).
        </span>
        <span>Resultados en el navegador · sin servidor</span>
      </footer>
    </div>
  );
}

function ScenarioCard({
  result,
  tone,
  caption,
  onExport,
}: {
  result: ScenarioResult;
  tone: 'literal' | 'corrected';
  caption: string;
  onExport: () => void;
}) {
  return (
    <article className={`scenario scenario--${tone}`}>
      <header className="scenario__head">
        <div>
          <Pill tone={tone}>{result.label}</Pill>
          <p>{caption}</p>
        </div>
        <button
          type="button"
          className="button button--small"
          onClick={onExport}
          title="Descargar estados e intervalos en CSV"
        >
          <DownloadIcon className="button__icon" />
          CSV
        </button>
      </header>

      <div className="scenario__hero">
        <div>
          <span>NTU</span>
          <strong>{fmt(result.ntu, 4)}</strong>
        </div>
        <div>
          <span>Carga característica</span>
          <strong>{fmt(result.ct, 4)}</strong>
        </div>
      </div>

      <dl className="scenario__list">
        <div>
          <dt>Calor al aire</dt>
          <dd>{fmt(result.qAir, 2)} kW</dd>
        </div>
        <div>
          <dt>Calor del agua</dt>
          <dd>{fmt(result.qWater, 2)} kW</dd>
        </div>
        <div>
          <dt>Evaporación</dt>
          <dd>{fmt(result.evaporation, 4)} kg/s</dd>
        </div>
        <div>
          <dt>Aire a la salida</dt>
          <dd>
            {fmt(result.finalState.airDryBulb, 2)} °C ·{' '}
            {fmtPct(result.finalState.airRelHumidity, 1)}
          </dd>
        </div>
        <div>
          <dt>Agua a la salida</dt>
          <dd>{fmt(result.finalState.waterTemp, 3)} °C</dd>
        </div>
        <div>
          <dt>W₂ · Δh usados</dt>
          <dd>
            {fmt(result.w2, 5)} · {fmt(result.dh, 4)} kJ/kg
          </dd>
        </div>
        <div>
          <dt>Intervalos sumados</dt>
          <dd>{result.intervalsUsed.length} de {result.intervals.length}</dd>
        </div>
      </dl>

      <div
        className={`scenario__status${
          result.converged ? ' scenario__status--ok' : ''
        }`}
      >
        {result.converged ? (
          <>
            <CheckIcon className="status-icon" />
            Balance cerrado
          </>
        ) : (
          <>
            <AlertIcon className="status-icon" />
            Tw final {fmt(result.residuals.waterTemp, 3)} K respecto a Ti
          </>
        )}
      </div>
    </article>
  );
}

function ComparisonTable({ bundle }: { bundle: CalculationBundle }) {
  const rows: Array<{
    label: string;
    literal: string;
    corrected: string;
    delta?: string;
  }> = [
    {
      label: 'Intervalos usados',
      literal: `${bundle.literal.intervalsUsed.length} de ${bundle.literal.intervals.length}`,
      corrected: `${bundle.corrected.intervalsUsed.length} de ${bundle.corrected.intervals.length}`,
    },
    {
      label: 'W₂ (kg/kg)',
      literal: fmt(bundle.literal.w2, 6),
      corrected: fmt(bundle.corrected.w2, 6),
    },
    {
      label: 'Δh (kJ/kg)',
      literal: fmt(bundle.literal.dh, 5),
      corrected: fmt(bundle.corrected.dh, 5),
    },
    {
      label: 'NTU',
      literal: fmt(bundle.literal.ntu, 5),
      corrected: fmt(bundle.corrected.ntu, 5),
      delta: fmt(bundle.corrected.ntu - bundle.literal.ntu, 5),
    },
    {
      label: 'Carga característica CT',
      literal: fmt(bundle.literal.ct, 5),
      corrected: fmt(bundle.corrected.ct, 5),
      delta: fmt(bundle.corrected.ct - bundle.literal.ct, 5),
    },
    {
      label: 'Q aire = G·Δh (kW)',
      literal: fmt(bundle.literal.qAir, 2),
      corrected: fmt(bundle.corrected.qAir, 2),
      delta: fmt(bundle.corrected.qAir - bundle.literal.qAir, 2),
    },
    {
      label: 'Q agua = L·cpw·ΔT (kW)',
      literal: fmt(bundle.literal.qWater, 2),
      corrected: fmt(bundle.corrected.qWater, 2),
      delta: fmt(bundle.corrected.qWater - bundle.literal.qWater, 2),
    },
    {
      label: 'Evaporación (kg/s)',
      literal: fmt(bundle.literal.evaporation, 5),
      corrected: fmt(bundle.corrected.evaporation, 5),
    },
    {
      label: 'Tbs aire salida (°C)',
      literal: fmt(bundle.literal.finalState.airDryBulb, 3),
      corrected: fmt(bundle.corrected.finalState.airDryBulb, 3),
    },
    {
      label: 'HR aire salida (%)',
      literal: fmt(bundle.literal.finalState.airRelHumidity, 2),
      corrected: fmt(bundle.corrected.finalState.airRelHumidity, 2),
    },
    {
      label: 'Tw final (°C)',
      literal: fmt(bundle.literal.finalState.waterTemp, 3),
      corrected: fmt(bundle.corrected.finalState.waterTemp, 3),
    },
    {
      label: 'Residuo Tw (K)',
      literal: fmt(bundle.literal.residuals.waterTemp, 4),
      corrected: fmt(bundle.corrected.residuals.waterTemp, 4),
    },
    {
      label: 'Residuo W₂ (kg/kg)',
      literal: fmt(bundle.literal.residuals.w2, 6),
      corrected: fmt(bundle.corrected.residuals.w2, 6),
    },
  ];

  return (
    <div className="table-wrap">
      <table className="table table--compare">
        <thead>
          <tr>
            <th scope="col">Métrica</th>
            <th scope="col" className="th-literal">Excel</th>
            <th scope="col" className="th-corrected">Corregido</th>
            <th scope="col">Diferencia</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td className="td-literal">{row.literal}</td>
              <td className="td-corrected">{row.corrected}</td>
              <td className="td-delta">{row.delta ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatesTable({ result }: { result: ScenarioResult }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>#</th>
            <th>Tbs aire</th>
            <th>HR</th>
            <th>Pvs aire</th>
            <th>Pv aire</th>
            <th>Wa</th>
            <th>ha</th>
            <th>Tw</th>
            <th>Pvs agua</th>
            <th>Ww</th>
            <th>hw</th>
            <th>Δw</th>
            <th>ΔT</th>
          </tr>
        </thead>
        <tbody>
          {result.states.map((state) => (
            <tr key={state.index}>
              <th scope="row">{state.index}</th>
              <td>{fmt(state.airDryBulb, 3)}</td>
              <td>{fmt(state.airRelHumidity, 2)}</td>
              <td>{fmt(state.pvsAir, 2)}</td>
              <td>{fmt(state.pvAir, 2)}</td>
              <td>{fmt(state.wAir, 6)}</td>
              <td>{fmt(state.hAir, 3)}</td>
              <td>{fmt(state.waterTemp, 3)}</td>
              <td>{fmt(state.pvsWater, 2)}</td>
              <td>{fmt(state.wSatWater, 6)}</td>
              <td>{fmt(state.hSatWater, 3)}</td>
              <td>{fmt(state.dw, 6)}</td>
              <td>{fmt(state.dT, 4)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="table-note">
        Temperaturas en °C, presiones en Pa, humedades en kg/kg de aire seco y
        entalpías en kJ/kg de aire seco. ΔT es el descenso del agua en el intervalo
        que empieza en ese estado.
      </p>
    </div>
  );
}

function IntervalsTable({ result }: { result: ScenarioResult }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Intervalo</th>
            <th>Prom Ww</th>
            <th>Prom Wa</th>
            <th>Prom Δw</th>
            <th>Ww − Wa</th>
            <th>J = Δw / (Ww − Wa)</th>
          </tr>
        </thead>
        <tbody>
          {result.intervalsUsed.map((interval) => (
            <tr key={`${interval.from}-${interval.to}`}>
              <th scope="row">
                {interval.from} → {interval.to}
              </th>
              <td>{fmt(interval.wSatMean, 6)}</td>
              <td>{fmt(interval.wAirMean, 6)}</td>
              <td>{fmt(interval.dwMean, 6)}</td>
              <td>{fmt(interval.driving, 6)}</td>
              <td className="td-strong">{fmt(interval.j, 6)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">NTU</th>
            <td colSpan={4} />
            <td className="td-strong">{fmt(result.ntu, 6)}</td>
          </tr>
          <tr>
            <th scope="row">CT = NTU · G/L</th>
            <td colSpan={4} />
            <td className="td-strong">{fmt(result.ct, 6)}</td>
          </tr>
        </tfoot>
      </table>
      {result.intervalsUsed.length < result.intervals.length ? (
        <p className="table-note table-note--warn">
          La hoja suma 13 intervalos: el intervalo 14 → 15 queda fuera de la suma de
          NTU, aunque sus estados sí se calculan.
        </p>
      ) : null}
    </div>
  );
}

function Charts({ result }: { result: ScenarioResult }) {
  const statePoints = result.states.map((state) => ({
    x: state.index,
    y: state.waterTemp,
  }));
  const airPoints = result.states.map((state) => ({
    x: state.index,
    y: state.airDryBulb,
  }));
  const enthalpyAir = result.states.map((state) => ({
    x: state.index,
    y: state.hAir,
  }));
  const enthalpySat = result.states.map((state) => ({
    x: state.index,
    y: state.hSatWater,
  }));
  const bars = result.intervalsUsed.map((interval) => ({
    x: interval.from,
    y: interval.j,
  }));

  return (
    <div className="charts">
      <LineChart
        title="Perfil de temperaturas"
        yUnit="°C"
        yDigits={1}
        series={[
          { name: 'Agua (Tw)', color: COLORS.water, points: statePoints },
          { name: 'Aire (Tbs)', color: COLORS.air, points: airPoints },
        ]}
        refLines={[
          { y: 35, label: 'Ti = 35 °C', color: COLORS.waterHot },
          { y: 25, label: 'Ts = 25 °C', color: COLORS.sat },
        ]}
      />
      <LineChart
        title="Entalpía del aire"
        yUnit="kJ/kg aire seco"
        yDigits={1}
        series={[
          { name: 'Aire h(T, W)', color: COLORS.air, points: enthalpyAir },
          {
            name: 'Aire saturado h(Tw)',
            color: COLORS.sat,
            points: enthalpySat,
            dashed: true,
          },
        ]}
      />
      <BarChart
        title="Aporte de cada intervalo a NTU"
        yUnit="J = Δw / (Ww − Wa)"
        bars={bars}
        color={result.kind === 'corrected' ? COLORS.corrected : COLORS.literal}
        summary={`NTU = ${fmt(result.ntu, 5)} · CT = ${fmt(result.ct, 5)}`}
      />
    </div>
  );
}

function exportScenario(result: ScenarioResult): void {
  const slug = result.kind === 'literal' ? 'excel' : 'corregido';
  downloadCsv(`torre-${slug}.csv`, [
    ['Escenario', result.label],
    ['Descripción', result.description],
    ['W2 (kg/kg)', result.w2],
    ['Δh (kJ/kg)', result.dh],
    ['NTU', result.ntu],
    ['CT', result.ct],
    ['Q aire (kW)', result.qAir],
    ['Evaporación (kg/s)', result.evaporation],
    [],
    ...statesToRows(result),
    [],
    ...intervalsToRows(result),
  ]);
}
