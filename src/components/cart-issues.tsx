/**
 * Cart reconciliation notice.
 *
 * Validates the local cart against live catalogue state and, when something
 * moved, shows exactly what changed with a single action that brings the cart
 * back in line. Rendered on both the cart page and checkout so a customer can
 * never reach the payment step with a cart the server will reject.
 *
 * React component.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Loader2 } from "lucide-react";
import { validateCart, type CartValidationResult } from "@/lib/cart-validate.functions";
import { useCart, type CartFix } from "@/lib/cart";
import { Button } from "@/components/ui/button";

export function CartIssuesNotice({
  onResolved,
  className,
}: {
  onResolved?: () => void;
  className?: string;
}) {
  const { items, hydrated, applyFixes } = useCart();
  const check = useServerFn(validateCart);
  const [result, setResult] = useState<CartValidationResult | null>(null);
  const [busy, setBusy] = useState(false);
  // Signature of the cart we last validated — prevents a validate/apply loop.
  const lastChecked = useRef<string>("");

  const signature = items
    .map((i) => `${i.variantId}:${i.qty}:${i.price}`)
    .join("|");

  const run = useCallback(async () => {
    if (!hydrated || items.length === 0) {
      setResult(null);
      return;
    }
    if (lastChecked.current === signature) return;
    lastChecked.current = signature;
    setBusy(true);
    try {
      const res = await check({
        data: {
          items: items.map((i) => ({
            variantId: i.variantId,
            qty: i.qty,
            price: i.price,
          })),
        },
      });
      setResult(res.ok ? null : res);
    } catch {
      // Network or server hiccup: stay silent. Checkout re-validates anyway,
      // so a false alarm here would be worse than no warning.
      setResult(null);
    } finally {
      setBusy(false);
    }
  }, [check, hydrated, items, signature]);

  useEffect(() => {
    void run();
  }, [run]);

  if (!result || result.issues.length === 0) return null;

  function fixAll() {
    const fixes: CartFix[] = result!.issues.map((issue) => {
      if (issue.kind === "removed" || issue.kind === "unavailable" || issue.kind === "sold_out") {
        return { index: issue.index, remove: true };
      }
      return {
        index: issue.index,
        qty: issue.suggestedQty,
        price: issue.price,
        maxStock: issue.maxStock,
      };
    });
    applyFixes(fixes);
    setResult(null);
    lastChecked.current = "";
    onResolved?.();
  }

  return (
    <div
      role="alert"
      aria-live="polite"
      className={`border border-border bg-muted/40 p-4 ${className ?? ""}`}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle size={16} strokeWidth={2} className="mt-0.5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Your cart needs an update</p>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {result.issues.map((issue) => (
              <li key={`${issue.variantId}-${issue.index}-${issue.kind}`}>{issue.message}</li>
            ))}
          </ul>
          <Button type="button" size="sm" className="mt-3" onClick={fixAll} disabled={busy}>
            {busy && <Loader2 size={14} className="animate-spin" strokeWidth={2} />}
            {result.hasBlocking ? "Update cart" : "Apply new prices"}
          </Button>
        </div>
      </div>
    </div>
  );
}
