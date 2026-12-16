import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { fmt } from '../lib/format';

export interface ChartPoint {
  x: number;
  y: number;
}

export interface ChartSeries {
  name: string;
  color: string;
  points: ChartPoint[];
  dashed?: boolean;
}

export interface RefLine {
  y: number;
  label: string;
  color?: string;
}

const W = 680;
const H = 300;
const M = { top: 20, right: 22, bottom: 44, left: 64 };
const PLOT_W = W - M.left - M.right;
const PLOT_H = H - M.top - M.bottom;

function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const span = max - min;
  const rough = span / count;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const normalized = rough / magnitude;
  const step =
    (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10) *
    magnitude;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = start; value <= end + step * 1e-9; value += step) {
    ticks.push(Number(value.toFixed(10)));
  }
  return ticks.length > 1 ? ticks : [min, max];
}

function nearestPoint(points: ChartPoint[], x: number): ChartPoint | null {
  let best: ChartPoint | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const point of points) {
    const candidate = Math.abs(point.x - x);
    if (candidate < distance) {
      distance = candidate;
      best = point;
    }
  }
  return best;
}

function pathFor(
  points: ChartPoint[],
  xScale: (x: number) => number,
  yScale: (y: number) => number,
): string {
  return points
    .map(
      (point, index) =>
        `${index === 0 ? 'M' : 'L'}${xScale(point.x).toFixed(2)},${yScale(
          point.y,
        ).toFixed(2)}`,
    )
    .join(' ');
}

export function LineChart({
  title,
  yUnit,
  series,
  xLabel = 'Estado',
  yDigits = 3,
  refLines = [],
}: {
  title: string;
  yUnit: string;
  series: ChartSeries[];
  xLabel?: string;
  yDigits?: number;
  refLines?: RefLine[];
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);

  const allPoints = series.flatMap((item) => item.points);
  if (allPoints.length === 0) {
    return (
      <div className="chart-card">
        <div className="chart-card__head">
          <h3>{title}</h3>
          <span>{yUnit}</span>
        </div>
        <p className="chart-empty">Sin datos para graficar.</p>
      </div>
    );
  }

  const xValues = Array.from(new Set(allPoints.map((point) => point.x))).sort(
    (a, b) => a - b,
  );
  const xMin = xValues[0];
  const xMax = xValues[xValues.length - 1];
  const xSpan = xMax - xMin || 1;

  const yCandidates = [
    ...allPoints.map((point) => point.y),
    ...refLines.map((line) => line.y),
  ];
  const yTicks = niceTicks(
    Math.min(...yCandidates),
    Math.max(...yCandidates),
    5,
  );
  const yMin = yTicks[0];
  const yMax = yTicks[yTicks.length - 1];

  const xScale = (x: number) => M.left + ((x - xMin) / xSpan) * PLOT_W;
  const yScale = (y: number) =>
    M.top + PLOT_H - ((y - yMin) / (yMax - yMin || 1)) * PLOT_H;

  const xLabelStep = Math.max(1, Math.ceil(xValues.length / 13));
  const xTicks = xValues.filter(
    (_, index) => index % xLabelStep === 0 || index === xValues.length - 1,
  );

  const handleMove = (event: PointerEvent<SVGRectElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const pixelX = ((event.clientX - rect.left) / rect.width) * W;
    const dataX = xMin + ((pixelX - M.left) / PLOT_W) * xSpan;
    let nearest = xValues[0];
    let distance = Number.POSITIVE_INFINITY;
    for (const value of xValues) {
      const candidate = Math.abs(value - dataX);
      if (candidate < distance) {
        distance = candidate;
        nearest = value;
      }
    }
    setHoverX(nearest);
  };

  const tooltipLeft = hoverX === null ? 0 : (xScale(hoverX) / W) * 100;

  return (
    <div className="chart-card">
      <div className="chart-card__head">
        <h3>{title}</h3>
        <span>{yUnit}</span>
      </div>
      <div className="chart">
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
          {yTicks.map((tick) => (
            <g key={`y-${tick}`}>
              <line
                x1={M.left}
                x2={W - M.right}
                y1={yScale(tick)}
                y2={yScale(tick)}
                className="chart-grid"
              />
              <text
                x={M.left - 10}
                y={yScale(tick) + 4}
                textAnchor="end"
                className="chart-axis"
              >
                {fmt(tick, yDigits)}
              </text>
            </g>
          ))}

          <line
            x1={M.left}
            x2={W - M.right}
            y1={H - M.bottom}
            y2={H - M.bottom}
            className="chart-axis-line"
          />
          <line
            x1={M.left}
            x2={M.left}
            y1={M.top}
            y2={H - M.bottom}
            className="chart-axis-line"
          />

          {xTicks.map((tick) => (
            <g key={`x-${tick}`}>
              <line
                x1={xScale(tick)}
                x2={xScale(tick)}
                y1={M.top}
                y2={H - M.bottom}
                className="chart-grid chart-grid--vertical"
              />
              <text
                x={xScale(tick)}
                y={H - M.bottom + 20}
                textAnchor="middle"
                className="chart-axis"
              >
                {tick}
              </text>
            </g>
          ))}

          <text
            x={M.left + PLOT_W / 2}
            y={H - 8}
            textAnchor="middle"
            className="chart-axis-title"
          >
            {xLabel}
          </text>

          {refLines.map((line) => (
            <g key={`ref-${line.label}`}>
              <line
                x1={M.left}
                x2={W - M.right}
                y1={yScale(line.y)}
                y2={yScale(line.y)}
                stroke={line.color ?? '#94a3b8'}
                strokeDasharray="5 4"
                strokeWidth={1.2}
              />
              <text
                x={W - M.right}
                y={
                  yScale(line.y) < M.top + 14
                    ? yScale(line.y) + 14
                    : yScale(line.y) - 5
                }
                textAnchor="end"
                className="chart-ref-label"
              >
                {line.label}
              </text>
            </g>
          ))}

          {series.map((item) => (
            <path
              key={item.name}
              d={pathFor(item.points, xScale, yScale)}
              fill="none"
              stroke={item.color}
              strokeWidth={2.2}
              strokeDasharray={item.dashed ? '6 4' : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {hoverX !== null ? (
            <g>
              <line
                x1={xScale(hoverX)}
                x2={xScale(hoverX)}
                y1={M.top}
                y2={H - M.bottom}
                className="chart-hover-line"
              />
              {series.map((item) => {
                const point = nearestPoint(item.points, hoverX);
                if (!point) return null;
                return (
                  <circle
                    key={`dot-${item.name}`}
                    cx={xScale(point.x)}
                    cy={yScale(point.y)}
                    r={4}
                    fill={item.color}
                    stroke="#fff"
                    strokeWidth={2}
                  />
                );
              })}
            </g>
          ) : null}

          <rect
            x={M.left}
            y={M.top}
            width={PLOT_W}
            height={PLOT_H}
            fill="transparent"
            onPointerMove={handleMove}
            onPointerLeave={() => setHoverX(null)}
          />
        </svg>

        {hoverX !== null ? (
          <div
            className="chart__tooltip"
            style={{
              left: `${Math.min(84, Math.max(16, tooltipLeft))}%`,
            }}
          >
            <div className="chart__tooltip-title">
              {xLabel} {hoverX}
            </div>
            {series.map((item) => {
              const point = nearestPoint(item.points, hoverX);
              return (
                <div className="chart__tooltip-row" key={item.name}>
                  <span
                    className="legend-dot"
                    style={{ background: item.color }}
                  />
                  <span>{item.name}</span>
                  <strong>{point ? fmt(point.y, yDigits) : '—'}</strong>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="chart__legend">
        {series.map((item) => (
          <span key={item.name}>
            <span className="legend-dot" style={{ background: item.color }} />
            {item.name}
          </span>
        ))}
      </div>
    </div>
  );
}

export function BarChart({
  title,
  yUnit,
  bars,
  summary,
  color = '#0b7a75',
}: {
  title: string;
  yUnit: string;
  bars: ChartPoint[];
  summary?: string;
  color?: string;
}) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  if (bars.length === 0) {
    return (
      <div className="chart-card">
        <div className="chart-card__head">
          <h3>{title}</h3>
          <span>{yUnit}</span>
        </div>
        <p className="chart-empty">Sin datos para graficar.</p>
      </div>
    );
  }

  const maxY = Math.max(...bars.map((bar) => bar.y));
  const yTicks = niceTicks(0, maxY * 1.1, 5);
  const yMin = 0;
  const yMax = yTicks[yTicks.length - 1];
  const yScale = (y: number) =>
    M.top + PLOT_H - ((y - yMin) / (yMax - yMin || 1)) * PLOT_H;
  const barWidth = (PLOT_W / bars.length) * 0.62;

  const xCenter = (index: number) =>
    M.left + (PLOT_W / bars.length) * (index + 0.5);

  const labelStep = Math.max(1, Math.ceil(bars.length / 13));

  return (
    <div className="chart-card">
      <div className="chart-card__head">
        <h3>{title}</h3>
        <span>{yUnit}</span>
      </div>
      <div className="chart">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
          {yTicks.map((tick) => (
            <g key={`y-${tick}`}>
              <line
                x1={M.left}
                x2={W - M.right}
                y1={yScale(tick)}
                y2={yScale(tick)}
                className="chart-grid"
              />
              <text
                x={M.left - 10}
                y={yScale(tick) + 4}
                textAnchor="end"
                className="chart-axis"
              >
                {fmt(tick, 4)}
              </text>
            </g>
          ))}

          <line
            x1={M.left}
            x2={W - M.right}
            y1={H - M.bottom}
            y2={H - M.bottom}
            className="chart-axis-line"
          />
          <line
            x1={M.left}
            x2={M.left}
            y1={M.top}
            y2={H - M.bottom}
            className="chart-axis-line"
          />

          {bars.map((bar, index) => {
            const x = xCenter(index) - barWidth / 2;
            const y = yScale(bar.y);
            const height = Math.max(1, H - M.bottom - y);
            const isHovered = hoverIndex === index;
            return (
              <g key={`bar-${bar.x}`}>
                <rect
                  x={x}
                  y={y}
                  width={barWidth}
                  height={height}
                  rx={3}
                  fill={color}
                  opacity={isHovered ? 1 : 0.82}
                  onPointerEnter={() => setHoverIndex(index)}
                  onPointerLeave={() => setHoverIndex(null)}
                />
                {index % labelStep === 0 || index === bars.length - 1 ? (
                  <text
                    x={xCenter(index)}
                    y={H - M.bottom + 20}
                    textAnchor="middle"
                    className="chart-axis"
                  >
                    {bar.x}
                  </text>
                ) : null}
              </g>
            );
          })}

          <text
            x={M.left + PLOT_W / 2}
            y={H - 8}
            textAnchor="middle"
            className="chart-axis-title"
          >
            Intervalo
          </text>
        </svg>

        {hoverIndex !== null ? (
          <div
            className="chart__tooltip"
            style={{
              left: `${Math.min(
                84,
                Math.max(16, (xCenter(hoverIndex) / W) * 100),
              )}%`,
            }}
          >
            <div className="chart__tooltip-title">
              Intervalo {bars[hoverIndex].x}
            </div>
            <div className="chart__tooltip-row">
              <span className="legend-dot" style={{ background: color }} />
              <span>J</span>
              <strong>{fmt(bars[hoverIndex].y, 6)}</strong>
            </div>
          </div>
        ) : null}
      </div>
      {summary ? <p className="chart-summary">{summary}</p> : null}
    </div>
  );
}
