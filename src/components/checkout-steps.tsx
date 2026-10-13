/**
 * A tiny presentational stepper used on the Cart, Checkout and Order confirmation pages
 * so the customer always knows where they are in the purchase flow.
 */
import { Check } from "lucide-react";

type Step = "bag" | "details" | "confirm";

const ORDER: Step[] = ["bag", "details", "confirm"];
const LABELS: Record<Step, string> = {
  bag: "Bag",
  details: "Details",
  confirm: "Confirm",
};

export function CheckoutSteps({ current }: { current: Step }) {
  const activeIndex = ORDER.indexOf(current);
  return (
    <nav aria-label="Checkout progress" className="mt-4">
      <ol className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
        {ORDER.map((step, idx) => {
          const done = idx < activeIndex;
          const active = idx === activeIndex;
          return (
            <li key={step} className="flex items-center gap-2">
              <span
                aria-current={active ? "step" : undefined}
                className={[
                  "grid h-5 w-5 place-items-center border text-[10px] transition-colors",
                  done
                    ? "border-foreground bg-foreground text-background"
                    : active
                      ? "border-foreground text-foreground"
                      : "border-border text-muted-foreground",
                ].join(" ")}
              >
                {done ? <Check size={11} strokeWidth={2.4} /> : idx + 1}
              </span>
              <span className={active ? "text-foreground" : ""}>{LABELS[step]}</span>
              {idx < ORDER.length - 1 && (
                <span
                  aria-hidden
                  className={`h-px w-6 sm:w-10 ${idx < activeIndex ? "bg-foreground" : "bg-border"}`}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
