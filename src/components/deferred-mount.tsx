/**
 * Mounts its children after the browser is idle post-hydration.
 * Used to defer non-critical UI (chat widget, PWA prompt, cookie banner,
 * toaster) so it doesn't compete with the initial paint on mobile.
 */
import { useEffect, useState, type ReactNode } from "react";

export function DeferredMount({
  children,
  delay = 1200,
}: {
  children: ReactNode;
  delay?: number;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const trigger = () => {
      if (cancelled) return;
      const w = window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      if (typeof w.requestIdleCallback === "function") {
        w.requestIdleCallback(() => !cancelled && setReady(true), { timeout: delay + 800 });
      } else {
        setTimeout(() => !cancelled && setReady(true), delay);
      }
    };
    if (document.readyState === "complete") {
      trigger();
    } else {
      window.addEventListener("load", trigger, { once: true });
      // Safety net in case load fires slowly on mobile
      const t = setTimeout(trigger, delay + 1500);
      return () => {
        cancelled = true;
        clearTimeout(t);
        window.removeEventListener("load", trigger);
      };
    }
    return () => {
      cancelled = true;
    };
  }, [delay]);
  return ready ? <>{children}</> : null;
}
