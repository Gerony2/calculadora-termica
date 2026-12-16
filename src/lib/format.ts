/** Number formatting with dot decimals, matching the reference spreadsheet. */

export function fmt(value: number, digits = 3): string {
  if (!Number.isFinite(value)) return '—';
  const text = value.toFixed(digits);
  return text === `-${(0).toFixed(digits)}` ? (0).toFixed(digits) : text;
}

export function fmtInt(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return Math.round(value).toString();
}

export function fmtSigned(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return '—';
  const text = fmt(value, digits);
  return value > 0 ? `+${text}` : text;
}

export function fmtPct(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return '—';
  return `${fmt(value, digits)} %`;
}
