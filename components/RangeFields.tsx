import { useEffect, useRef } from "react";

type Props = {
  // Label noun ("viewers") and the form-field prefix ("" or "f"), so two ranges can share a form.
  noun: string;
  prefix: string;
  helpId: string;
  min: number | null;
  max: number | null;
  invalid: boolean;
  onChange: (min: number | null, max: number | null) => void;
};

const readBound = (input: HTMLInputElement | null) =>
  input && Number.isFinite(input.valueAsNumber) ? Math.max(0, Math.floor(input.valueAsNumber)) : null;

// The inputs keep their own text; the page gets the numbers once typing pauses.
// One min/max pair. Remount with a new `key` to reset the text after the numbers change from outside.
export function RangeFields({ noun, prefix, helpId, min, max, invalid, onChange }: Props) {
  const minInput = useRef<HTMLInputElement>(null);
  const maxInput = useRef<HTMLInputElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function onInput() {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onChange(readBound(minInput.current), readBound(maxInput.current)), 150);
  }

  return (
    <>
      <div className={`field f-${prefix}min`}>
        <label htmlFor={`${prefix}min`}>Min {noun}</label>
        <input
          className="input"
          id={`${prefix}min`}
          name={`${prefix}min`}
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          autoComplete="off"
          aria-describedby={helpId}
          aria-invalid={invalid}
          ref={minInput}
          defaultValue={min ?? ""}
          onInput={onInput}
        />
      </div>
      <div className={`field f-${prefix}max`}>
        <label htmlFor={`${prefix}max`}>Max {noun}</label>
        <input
          className="input"
          id={`${prefix}max`}
          name={`${prefix}max`}
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          autoComplete="off"
          aria-describedby={helpId}
          aria-invalid={invalid}
          ref={maxInput}
          defaultValue={max ?? ""}
          onInput={onInput}
        />
      </div>
    </>
  );
}
