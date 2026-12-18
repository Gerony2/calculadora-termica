import { useMemo, useState } from 'react';
import {
  EXCEL_INPUTS,
  calculateAll,
  validateInputs,
  type AirFlowMode,
  type CalculationBundle,
  type ScenarioResult,
  type TowerInputs,
} from './thermo/incremental';
import {
  EMPTY_DRAFT,
  convertAirFlowDraft,
  draftFromInputs,
  resolveDraft,
  type InputDraft,
  type NumericDraftKey,
} from './lib/form';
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

function show(value: number | null, digits = 1): string {
  return value === null ? '—' : fmt(value, digits);
}

export default function App() {
  const [draft, setDraft] = useState<InputDraft>(EMPTY_DRAFT);
  const [scenarioTab, setScenarioTab] = useState<ScenarioTab>('corrected');
  const [detailTab, setDetailTab] = useState<DetailTab>('estados');

  const { inputs, missing } = useMemo(() => resolveDraft(draft), [draft]);
  const errors = useMemo(
    () => (inputs ? validateInputs(inputs) : []),
    [inputs],
  );

  const calculation = useMemo(() => {
    if (!inputs || errors.length > 0) {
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

  const update = (key: NumericDraftKey, value: number | null) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  /**
   * Switches the air flow input between volumetric and mass while converting
   * the current value with the inlet specific volume, so the dry-air mass flow
   * (and therefore the result) stays the same.
   */
  const changeAirFlowMode = (mode: AirFlowMode) => {
    setDraft((current) => convertAirFlowDraft(current, mode));
  };

  const clearForm = () => {
    setDraft({ ...EMPTY_DRAFT });
    setScenarioTab('corrected');
    setDetailTab('estados');
  };

  const reset = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    clearForm();
  };

  const loadExample = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setDraft(draftFromInputs(EXCEL_INPUTS));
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
              {show(draft.waterFlow, 2)} kg/s · {show(draft.waterHot)} →{' '}
              {show(draft.waterCold)} °C
            </strong>
          </div>
          <div>
            <span>Caso actual · aire</span>
            <strong>
              {show(draft.airDryBulb)} °C · {show(draft.airRelHumidity)} % ·{' '}
              {draft.pressure === null ? '—' : fmt(draft.pressure / 1000, 1)} kPa
            </strong>
          </div>
        </div>
      </section>

      {errors.length > 0 && inputs ? (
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
            <strong>No se pudo resolver el ejercicio con estos datos</strong>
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
                value={draft.waterFlow}
                onChange={(value) => update('waterFlow', value)}
                unit="kg/s"
                min={0}
              />
              <div className="field-row">
                <NumberField
                  label="Entrada"
                  hint="Ti"
                  value={draft.waterHot}
                  onChange={(value) => update('waterHot', value)}
                  unit="°C"
                />
                <NumberField
                  label="Salida"
                  hint="Ts"
                  value={draft.waterCold}
                  onChange={(value) => update('waterCold', value)}
                  unit="°C"
                />
              </div>
            </FieldGroup>

            <FieldGroup title="Aire">
              <div className="field">
                <span className="field__label">
                  Caudal de aire
                  <span className="field__hint">entrada</span>
                </span>
                <Tabs<AirFlowMode>
                  size="sm"
                  value={draft.airFlowMode}
                  options={[
                    { value: 'volumetric', label: 'Volumétrico' },
                    { value: 'mass', label: 'Másico' },
                  ]}
                  onChange={changeAirFlowMode}
                />
              </div>
              {draft.airFlowMode === 'mass' ? (
                <NumberField
                  key="mass"
                  label="Caudal másico"
                  hint="G"
                  value={draft.airMassFlow}
                  onChange={(value) => update('airMassFlow', value)}
                  unit="kg/s"
                  min={0}
                />
              ) : (
                <NumberField
                  key="volumetric"
                  label="Caudal volumétrico"
                  hint="V̇"
                  value={draft.airFlow}
                  onChange={(value) => update('airFlow', value)}
                  unit="m³/s"
                  min={0}
                />
              )}
              <div className="field-row">
                <NumberField
                  label="Bulbo seco"
                  hint="Tbs"
                  value={draft.airDryBulb}
                  onChange={(value) => update('airDryBulb', value)}
                  unit="°C"
                />
                <NumberField
                  label="Humedad relativa"
                  hint="HR"
                  value={draft.airRelHumidity}
                  onChange={(value) => update('airRelHumidity', value)}
                  unit="%"
                  min={0}
                  max={100}
                />
              </div>
              <NumberField
                label="Presión total"
                hint="P"
                value={draft.pressure}
                onChange={(value) => update('pressure', value)}
                unit="Pa"
                min={0}
              />
            </FieldGroup>

            <FieldGroup title="Modelo">
              <NumberField
                label="Incrementos"
                hint="N"
                value={draft.steps}
                onChange={(value) =>
                  update('steps', value === null ? null : Math.round(value))
                }
                placeholder="14"
                step={1}
                min={2}
                max={60}
              />

              <div className="field-row">
                <NumberField
                  label="W₂ de tu Excel"
                  hint="opcional"
                  value={draft.w2}
                  onChange={(value) => update('w2', value)}
                  placeholder="0.024"
                  step={0.0001}
                />
                <NumberField
                  label="Δh de tu Excel"
                  hint="opcional"
                  value={draft.dh}
                  onChange={(value) => update('dh', value)}
                  placeholder="3.1"
                  step={0.01}
                  unit="kJ/kg"
                />
              </div>
              <p className="field-note">
                <InfoIcon className="note-icon" />
                Para reproducir tu hoja, escribe los mismos N, W₂ y Δh que
                aparecen en tu Excel (en el curso: 14, 0.024 y 3.1). Si los dejas
                vacíos se usan esos valores de referencia; la columna corregida
                calcula W₂ y Δh automáticamente.
              </p>
            </FieldGroup>
          </div>
        </aside>

        <main className="content">
          {bundle && inputs ? (
            <>
              <section className="results">
                <ScenarioCard
                  result={bundle.literal}
                  error={bundle.literalError}
                  tone="literal"
                  caption={`${inputs.steps - 1} de ${inputs.steps} intervalos, igual que la hoja`}
                  onExport={() => bundle.literal && exportScenario(bundle.literal)}
                />
                <ScenarioCard
                  result={bundle.corrected}
                  tone="corrected"
                  caption={`Solver 2×2 · ${fmtInt(bundle.corrected.iterations)} iteraciones${
                    bundle.corrected.intervals.length !== Math.round(inputs.steps)
                      ? ` · malla refinada a ${bundle.corrected.intervals.length}`
                      : ''
                  }`}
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
                    <strong>¿Por qué cambia el resultado?</strong> La columna Excel
                    suma solo {inputs.steps - 1} de {inputs.steps} intervalos y calcula
                    el calor con la entalpía del estado 2 en adelante. La columna
                    corregida usa todos los intervalos y resuelve <em>W₂</em> y{' '}
                    <em>Δh</em> para cerrar el balance.
                    {bundle.intermediate ? (
                      <>
                        {' '}
                        Con los {bundle.intermediate.intervalsUsed.length} intervalos y
                        las suposiciones originales se obtiene NTU ={' '}
                        {fmt(bundle.intermediate.ntu, 4)} y Q ={' '}
                        {fmt(bundle.intermediate.qAir, 2)} kW.
                      </>
                    ) : (
                      <>
                        {' '}
                        Con los supuestos W₂ y Δh actuales la columna de{' '}
                        {inputs.steps} intervalos no es física, así que solo se muestra
                        la columna corregida.
                      </>
                    )}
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
                    <Charts result={selected} inputs={inputs} />
                  )
                ) : (
                  <div className="alert alert--warning" role="status">
                    <AlertIcon className="alert__icon" />
                    <div>
                      <strong>Este escenario no está disponible</strong>
                      <p>
                        {bundle.literalError ??
                          'No se pudo calcular este escenario con los datos indicados.'}
                      </p>
                    </div>
                  </div>
                )}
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
                    label="Caudal volumétrico"
                    value={fmt(
                      bundle.corrected.airMassFlow *
                        bundle.corrected.specificVolume,
                      4,
                    )}
                    unit="m³/s"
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
          ) : (
            <section className="panel empty-state" aria-live="polite">
              <span className="empty-state__icon">
                {missing.length > 0 ? (
                  <TowerIcon className="empty-state__glyph" />
                ) : (
                  <AlertIcon className="empty-state__glyph" />
                )}
              </span>
              <h2>
                {missing.length > 0
                  ? 'Introduce los datos de la torre'
                  : 'Sin resultados todavía'}
              </h2>
              {missing.length > 0 ? (
                <>
                  <p>
                    Completa los datos de entrada y el cálculo se hará
                    automáticamente. <em>N</em>, <em>W₂</em> y <em>Δh</em> son
                    opcionales: si los dejas vacíos se usan 14 intervalos y los
                    valores iniciales del solver.
                  </p>
                  <p className="empty-state__missing">
                    Faltan: {missing.join(' · ')}
                  </p>
                  <button type="button" className="button" onClick={loadExample}>
                    Cargar ejemplo
                  </button>
                </>
              ) : (
                <p>
                  Corrige los datos indicados arriba para calcular la torre.
                </p>
              )}
            </section>
          )}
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
  error,
  tone,
  caption,
  onExport,
}: {
  result: ScenarioResult | null;
  error?: string | null;
  tone: 'literal' | 'corrected';
  caption: string;
  onExport: () => void;
}) {
  return (
    <article className={`scenario scenario--${tone}`}>
      <header className="scenario__head">
        <div>
          <Pill tone={tone}>{result ? result.label : tone === 'literal' ? 'Excel' : 'Corregido'}</Pill>
          <p>{caption}</p>
        </div>
        {result ? (
          <button
            type="button"
            className="button button--small"
            onClick={onExport}
            title="Descargar estados e intervalos en CSV"
          >
            <DownloadIcon className="button__icon" />
            CSV
          </button>
        ) : null}
      </header>

      {result ? (
        <>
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
        </>
      ) : (
        <div className="scenario__empty">
          <AlertIcon className="status-icon" />
          <div>
            <strong>No disponible con estos supuestos</strong>
            <p>
              {error ??
                'La columna literal necesita que W₂ y Δh produzcan una marcha física.'}
            </p>
          </div>
        </div>
      )}
    </article>
  );
}

function ComparisonTable({ bundle }: { bundle: CalculationBundle }) {
  const literal = bundle.literal;
  const corrected = bundle.corrected;
  const lit = (read: (result: ScenarioResult) => string) =>
    literal ? read(literal) : '—';
  const rows: Array<{
    label: string;
    literal: string;
    corrected: string;
    delta?: string;
  }> = [
    {
      label: 'Intervalos usados',
      literal: lit((r) => `${r.intervalsUsed.length} de ${r.intervals.length}`),
      corrected: `${corrected.intervalsUsed.length} de ${corrected.intervals.length}`,
    },
    {
      label: 'W₂ (kg/kg)',
      literal: lit((r) => fmt(r.w2, 6)),
      corrected: fmt(corrected.w2, 6),
    },
    {
      label: 'Δh (kJ/kg)',
      literal: lit((r) => fmt(r.dh, 5)),
      corrected: fmt(corrected.dh, 5),
    },
    {
      label: 'NTU',
      literal: lit((r) => fmt(r.ntu, 5)),
      corrected: fmt(corrected.ntu, 5),
      delta: literal ? fmt(corrected.ntu - literal.ntu, 5) : undefined,
    },
    {
      label: 'Carga característica CT',
      literal: lit((r) => fmt(r.ct, 5)),
      corrected: fmt(corrected.ct, 5),
      delta: literal ? fmt(corrected.ct - literal.ct, 5) : undefined,
    },
    {
      label: 'Q aire = G·Δh (kW)',
      literal: lit((r) => fmt(r.qAir, 2)),
      corrected: fmt(corrected.qAir, 2),
      delta: literal ? fmt(corrected.qAir - literal.qAir, 2) : undefined,
    },
    {
      label: 'Q agua = L·cpw·ΔT (kW)',
      literal: lit((r) => fmt(r.qWater, 2)),
      corrected: fmt(corrected.qWater, 2),
      delta: literal ? fmt(corrected.qWater - literal.qWater, 2) : undefined,
    },
    {
      label: 'Evaporación (kg/s)',
      literal: lit((r) => fmt(r.evaporation, 5)),
      corrected: fmt(corrected.evaporation, 5),
    },
    {
      label: 'Tbs aire salida (°C)',
      literal: lit((r) => fmt(r.finalState.airDryBulb, 3)),
      corrected: fmt(corrected.finalState.airDryBulb, 3),
    },
    {
      label: 'HR aire salida (%)',
      literal: lit((r) => fmt(r.finalState.airRelHumidity, 2)),
      corrected: fmt(corrected.finalState.airRelHumidity, 2),
    },
    {
      label: 'Tw final (°C)',
      literal: lit((r) => fmt(r.finalState.waterTemp, 3)),
      corrected: fmt(corrected.finalState.waterTemp, 3),
    },
    {
      label: 'Residuo Tw (K)',
      literal: lit((r) => fmt(r.residuals.waterTemp, 4)),
      corrected: fmt(corrected.residuals.waterTemp, 4),
    },
    {
      label: 'Residuo W₂ (kg/kg)',
      literal: lit((r) => fmt(r.residuals.w2, 6)),
      corrected: fmt(corrected.residuals.w2, 6),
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
          La hoja suma {result.intervalsUsed.length} de {result.intervals.length}{' '}
          intervalos: el intervalo {result.intervalsUsed.length + 1} →{' '}
          {result.intervalsUsed.length + 2} queda fuera de la suma de NTU, aunque
          sus estados sí se calculan.
        </p>
      ) : null}
    </div>
  );
}

function Charts({
  result,
  inputs,
}: {
  result: ScenarioResult;
  inputs: TowerInputs;
}) {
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
          {
            y: inputs.waterHot,
            label: `Ti = ${fmt(inputs.waterHot, 1)} °C`,
            color: COLORS.waterHot,
          },
          {
            y: inputs.waterCold,
            label: `Ts = ${fmt(inputs.waterCold, 1)} °C`,
            color: COLORS.sat,
          },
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
