/**
 * Numeric stepper for cart/checkout quantity fields — minus, number, plus.
 */
import { Minus, Plus } from "lucide-react";

export type QuantityStepperProps = {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  className?: string;
};

export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max = 99,
  disabled,
  className,
}: QuantityStepperProps) {
  const dec = () => onChange(Math.max(min, value - 1));
  const inc = () => onChange(Math.min(max, value + 1));
  const btn =
    "grid h-11 w-11 place-items-center transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-40 disabled:cursor-not-allowed md:h-9 md:w-9";
  return (
    <div
      className={`inline-flex items-center border border-border ${className ?? ""}`}
      role="group"
      aria-label="Quantity"
    >
      <button
        type="button"
        onClick={dec}
        disabled={disabled || value <= min}
        aria-label="Decrease quantity"
        className={btn}
      >
        <Minus size={14} aria-hidden="true" />
      </button>
      <span
        className="min-w-[2.75rem] px-2 text-center text-sm tabular-nums"
        aria-live="polite"
        aria-atomic="true"
      >
        <span className="sr-only">Quantity: </span>
        {value}
      </span>
      <button
        type="button"
        onClick={inc}
        disabled={disabled || value >= max}
        aria-label="Increase quantity"
        className={btn}
      >
        <Plus size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

