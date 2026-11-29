import { useEffect, useRef } from "react";

type Props = {
  min: number | null;
  max: number | null;
  invalid: boolean;
  onChange: (min: number | null, max: number | null) => void;
};

const readBound = (input: HTMLInputElement | null) =>
  input && Number.isFinite(input.valueAsNumber) ? Math.max(0, Math.floor(input.valueAsNumber)) : null;

// The inputs keep their own text; the page gets the numbers once typing pauses.
// Remount with a new `key` to reset the text after the numbers change from outside.
export function ViewerRange({ min, max, invalid, onChange }: Props) {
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
      <div className="field f-min">
        <label htmlFor="min">Min viewers</label>
        <input
          className="input"
          id="min"
          name="min"
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          autoComplete="off"
          aria-describedby="viewers-help"
          aria-invalid={invalid}
          ref={minInput}
          defaultValue={min ?? ""}
          onInput={onInput}
        />
      </div>
      <div className="field f-max">
        <label htmlFor="max">Max viewers</label>
        <input
          className="input"
          id="max"
          name="max"
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          autoComplete="off"
          aria-describedby="viewers-help"
          aria-invalid={invalid}
          ref={maxInput}
          defaultValue={max ?? ""}
          onInput={onInput}
        />
      </div>
    </>
  );
}
