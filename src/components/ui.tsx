import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { parseDecimalInput } from '../lib/form';

interface NumberFieldProps {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  unit?: string;
  step?: number | 'any';
  min?: number;
  max?: number;
  hint?: string;
  placeholder?: string;
  disabled?: boolean;
}

export function NumberField({
  label,
  value,
  onChange,
  unit,
  step = 'any',
  min,
  max,
  hint,
  placeholder,
  disabled,
}: NumberFieldProps) {
  const [draft, setDraft] = useState(() => draftFromValue(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(draftFromValue(value));
  }, [value]);

  return (
    <label className="field">
      <span className="field__label">
        {label}
        {hint ? <span className="field__hint">{hint}</span> : null}
      </span>
      <span className="field__control">
        <input
          className="field__input"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          placeholder={placeholder}
          step={step}
          min={min}
          max={max}
          disabled={disabled}
          onFocus={() => {
            focused.current = true;
          }}
          onBlur={() => {
            focused.current = false;
            setDraft(draftFromValue(value));
          }}
          onChange={(event) => {
            const text = event.target.value;
            setDraft(text);
            onChange(parseDecimalInput(text));
          }}
        />
        {unit ? <span className="field__unit">{unit}</span> : null}
      </span>
    </label>
  );
}

function draftFromValue(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '';
  // Round for display only: converted values (e.g. m³/s → kg/s) carry many
  // digits, while the state keeps full precision.
  return String(Number(value.toFixed(6)));
}

export function FieldGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="field-group">
      <legend className="field-group__title">{title}</legend>
      <div className="field-group__body">{children}</div>
    </fieldset>
  );
}

export type PillTone =
  | 'neutral'
  | 'literal'
  | 'corrected'
  | 'warn'
  | 'ok'
  | 'danger';

export function Pill({
  tone = 'neutral',
  children,
}: {
  tone?: PillTone;
  children: ReactNode;
}) {
  return <span className={`pill pill--${tone}`}>{children}</span>;
}

export interface TabOption<T extends string> {
  value: T;
  label: string;
}

export function Tabs<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
}: {
  value: T;
  options: TabOption<T>[];
  onChange: (value: T) => void;
  size?: 'md' | 'sm';
}) {
  return (
    <div className={`tabs tabs--${size}`} role="tablist">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          className={`tab${value === option.value ? ' tab--active' : ''}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Metric({
  label,
  value,
  unit,
  tone,
}: {
  label: string;
  value: string;
  unit?: string;
  tone?: 'accent' | 'warn';
}) {
  return (
    <div className={`metric${tone ? ` metric--${tone}` : ''}`}>
      <span className="metric__label">{label}</span>
      <span className="metric__value">
        {value}
        {unit ? <span className="metric__unit">{unit}</span> : null}
      </span>
    </div>
  );
}
