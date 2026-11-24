import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  analyticsActive,
  analyticsReady,
  trackPageView,
  trackViewItem,
  trackAddToCart,
  trackBeginCheckout,
  trackPurchase,
  type CartLike,
} from "@/lib/analytics/track";
import { getDiagnostics, subscribeDiagnostics, type DiagEntry } from "@/lib/analytics/diagnostics";
import {
  clearMetaDebugLog,
  getMetaDebugLog,
  isMetaDebug,
  setMetaDebug,
  subscribeMetaDebug,
  type MetaDebugEntry,
} from "@/lib/analytics/debug";

/**
 * Hidden verification harness for Meta Pixel / GA4 detection.
 *
 * Unlinked from every nav surface, `noindex, nofollow`, and excluded from the
 * sitemaps. It fires REAL pixel events with obviously-synthetic product data so
 * Events Manager's "Test events" and the pixel helper can be validated on the
 * live custom domain without touching catalog or order data.
 */
export const Route = createFileRoute("/pixel-test")({
  head: () => ({
    meta: [
      { title: "Pixel Test Harness — ELENORM" },
      { name: "description", content: "Internal analytics verification page." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PixelTest,
});

const TEST_LINE: CartLike = {
  productId: "PIXEL-TEST-SKU",
  name: "Pixel Test Article (synthetic)",
  price: 990,
  qty: 1,
  size: "M",
  color: "Black",
  category: "Diagnostics",
};

function PixelTest() {
  const [ready, setReady] = useState(false);
  const [tags, setTags] = useState<Record<string, unknown>>({});
  const [entries, setEntries] = useState<DiagEntry[]>([]);
  const [fired, setFired] = useState<string[]>([]);
  const [debug, setDebug] = useState(false);
  const [metaLog, setMetaLog] = useState<MetaDebugEntry[]>([]);

  const refresh = useCallback(() => {
    setReady(analyticsReady());
    setTags(analyticsActive() as unknown as Record<string, unknown>);
    setEntries(getDiagnostics().entries.slice(0, 25));
    setDebug(isMetaDebug());
    setMetaLog(getMetaDebugLog().slice(0, 25));
  }, []);

  useEffect(() => {
    refresh();
    const unsub = subscribeDiagnostics(refresh);
    const unsubDebug = subscribeMetaDebug(refresh);
    const t = window.setInterval(refresh, 1500);
    return () => {
      unsub();
      unsubDebug();
      window.clearInterval(t);
    };
  }, [refresh]);

  const log = (label: string) =>
    setFired((f) => [`${new Date().toLocaleTimeString()} — ${label}`, ...f].slice(0, 20));

  const actions: Array<{ label: string; hint: string; run: () => void }> = [
    {
      label: "PageView",
      hint: "Meta PageView + GA4 page_view (mirrored to Conversions API)",
      run: () => {
        trackPageView("/pixel-test", "Pixel Test Harness");
        log("PageView");
      },
    },
    {
      label: "ViewContent",
      hint: "Meta ViewContent + GA4 view_item",
      run: () => {
        trackViewItem(TEST_LINE);
        log("ViewContent / view_item");
      },
    },
    {
      label: "AddToCart",
      hint: "Meta AddToCart + GA4 add_to_cart (value 990 BDT)",
      run: () => {
        trackAddToCart(TEST_LINE);
        log("AddToCart / add_to_cart");
      },
    },
    {
      label: "InitiateCheckout",
      hint: "Meta InitiateCheckout + GA4 begin_checkout",
      run: () => {
        trackBeginCheckout([TEST_LINE], TEST_LINE.price * TEST_LINE.qty);
        log("InitiateCheckout / begin_checkout");
      },
    },
    {
      label: "Purchase",
      hint: "Meta Purchase + GA4 purchase — synthetic order id, deduplicated against the CAPI mirror",
      run: () => {
        const orderId = `PIXEL-TEST-${Date.now()}`;
        trackPurchase({
          transactionId: orderId,
          value: TEST_LINE.price * TEST_LINE.qty,
          shipping: 0,
          items: [TEST_LINE],
        });
        log(`Purchase / purchase (${orderId})`);
      },
    },
    {
      label: "Full funnel",
      hint: "PageView → ViewContent → AddToCart → InitiateCheckout → Purchase, 600ms apart",
      run: () => {
        const seq = [
          () => trackPageView("/pixel-test", "Pixel Test Harness"),
          () => trackViewItem(TEST_LINE),
          () => trackAddToCart(TEST_LINE),
          () => trackBeginCheckout([TEST_LINE], TEST_LINE.price * TEST_LINE.qty),
          () =>
            trackPurchase({
              transactionId: `PIXEL-TEST-${Date.now()}`,
              value: TEST_LINE.price * TEST_LINE.qty,
              shipping: 0,
              items: [TEST_LINE],
            }),
        ];
        seq.forEach((fn, i) =>
          window.setTimeout(() => {
            fn();
            log(`funnel step ${i + 1}/5`);
          }, i * 600),
        );
      },
    },
  ];

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Pixel Test Harness</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Internal page — not indexed and not linked anywhere. Fires real pixel events with synthetic
        product data so Meta Events Manager (Test events) and GA4 DebugView can be verified.
      </p>

      <section className="mt-6 border border-border p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide">Runtime</h2>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Tracking initialised</dt>
            <dd>{ready ? "yes" : "no"}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">fbq present</dt>
            <dd>{typeof window !== "undefined" && (window as any).fbq ? "yes" : "no"}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">gtag present</dt>
            <dd>{typeof window !== "undefined" && (window as any).gtag ? "yes" : "no"}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Active tags</dt>
            <dd className="truncate">
              {Object.entries(tags)
                .filter(([, v]) => Boolean(v))
                .map(([k]) => k)
                .join(", ") || "none"}
            </dd>
          </div>
        </dl>
      </section>

      <section className="mt-6 grid gap-3">
        {actions.map((a) => (
          <div
            key={a.label}
            className="flex items-center justify-between gap-4 border border-border p-4"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium">{a.label}</p>
              <p className="text-xs text-muted-foreground">{a.hint}</p>
            </div>
            <Button onClick={a.run} className="shrink-0">
              Fire
            </Button>
          </div>
        ))}
      </section>

      <section className="mt-6 border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold uppercase tracking-wide">Meta debug mode</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Logs every Meta Pixel and Conversions API payload to the browser console with eventID,
              currency, value, content_type, content_ids and contents — and flags anything Events
              Manager would reject. Persists for this browser; also togglable with{" "}
              <code>?analytics_debug=1</code> on any page, or{" "}
              <code>window.__elenormAnalyticsDebug(true)</code>. Dump the trace any time with{" "}
              <code>window.__elenormMetaDebugLog()</code>.
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant={debug ? "default" : "outline"} onClick={() => setMetaDebug(!debug)}>
              {debug ? "Disable" : "Enable"}
            </Button>
            <Button variant="outline" onClick={() => clearMetaDebugLog()}>
              Clear
            </Button>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {!debug && <p className="text-xs text-muted-foreground">Debug mode is off.</p>}
          {debug && metaLog.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Enabled — fire an event above (or browse the storefront) to capture payloads.
            </p>
          )}
          {metaLog.map((e, i) => (
            <details key={`${e.at}-${i}`} className="border border-border p-3 text-xs">
              <summary className="cursor-pointer">
                <span className="font-medium">
                  {e.channel === "pixel" ? "fbq" : "CAPI"} · {e.metaEvent}
                </span>{" "}
                <span className="text-muted-foreground">
                  {new Date(e.at).toLocaleTimeString()} ·{" "}
                  {e.warnings.length ? `${e.warnings.length} problem(s)` : "valid"}
                </span>
              </summary>
              <dl className="mt-2 grid gap-1 sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">eventID</dt>
                  <dd className="break-all">{e.eventId}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">currency / value</dt>
                  <dd>
                    {String(e.currency ?? "—")} / {String(e.value ?? "—")}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">content_type</dt>
                  <dd>{String(e.content_type ?? "—")}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">content_ids</dt>
                  <dd className="break-all">
                    {Array.isArray(e.content_ids) ? (e.content_ids as string[]).join(", ") : "—"}
                  </dd>
                </div>
              </dl>
              {e.warnings.length > 0 && (
                <ul className="mt-2 list-inside list-disc text-muted-foreground">
                  {e.warnings.map((w, j) => (
                    <li key={j}>{w}</li>
                  ))}
                </ul>
              )}
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all text-[11px] text-muted-foreground">
                {JSON.stringify(e.payload, null, 2)}
              </pre>
            </details>
          ))}
        </div>
      </section>

      <section className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="border border-border p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide">Fired here</h2>
          <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
            {fired.length === 0 && <li>No events fired yet.</li>}
            {fired.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
        <div className="border border-border p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide">Dispatch log</h2>
          <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
            {entries.length === 0 && <li>Nothing recorded yet.</li>}
            {entries.map((e, i) => (
              <li key={i} className="truncate">
                {e.kind} · {("event" in e && (e as any).event) || ""}{" "}
                {("destination" in e && (e as any).destination) || ""}{" "}
                {("outcome" in e && (e as any).outcome) || ""}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}
