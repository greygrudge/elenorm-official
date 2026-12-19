/**
 * Admin panel: send this order to Steadfast Courier instead of Pathao.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/steadfast-order-panel";
 */
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Truck, RefreshCcw, ExternalLink } from "lucide-react";
import { steadfastShipOrder, steadfastRefreshStatus } from "@/lib/steadfast.functions";

export function SteadfastOrderPanel({ order, onChanged }: { order: any; onChanged: () => void }) {
  const ship = useServerFn(steadfastShipOrder);
  const refresh = useServerFn(steadfastRefreshStatus);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const cd = (order.courier_data ?? {}) as any;
  const sent = order.courier === "steadfast" && cd.consignment_id;

  async function onShip() {
    if (!confirm(`Dispatch order ${order.order_number} via Steadfast?`)) return;
    setBusy(true);
    try {
      const r = await ship({ data: { orderId: order.id, note: note.trim() || undefined } });
      toast.success(`Steadfast consignment ${r.consignment_id} created`);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Steadfast failed");
    } finally {
      setBusy(false);
    }
  }

  async function onRefresh() {
    setBusy(true);
    try {
      const r = await refresh({ data: { orderId: order.id } });
      toast.success(`Status: ${r.delivery_status}`);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Refresh failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="min-w-0 overflow-hidden border border-border p-4 sm:p-6">
      <div className="flex min-w-0 items-center gap-2">
        <Truck size={14} className="shrink-0" />
        <h2 className="text-xs uppercase tracking-[0.15em]">Steadfast dispatch</h2>
      </div>
      {sent ? (
        <div className="mt-3 min-w-0 space-y-2 text-sm">
          <p>
            <span className="text-muted-foreground">Consignment:</span>{" "}
            <span className="break-all font-mono">{cd.consignment_id}</span>
          </p>
          <p>
            <span className="text-muted-foreground">Tracking:</span>{" "}
            <span className="break-all font-mono">{cd.tracking_code}</span>
          </p>
          <p>
            <span className="text-muted-foreground">Status:</span>{" "}
            {cd.delivery_status ?? cd.status ?? "pending"}
          </p>
          <div className="grid gap-2 pt-2 sm:grid-cols-2">
            <button
              onClick={onRefresh}
              disabled={busy}
              className="inline-flex items-center justify-center gap-1 border border-border px-3 py-2 text-xs uppercase tracking-[0.12em] hover:bg-neutral-100 disabled:opacity-50 sm:tracking-[0.15em]"
            >
              <RefreshCcw size={12} /> Refresh
            </button>
            {(cd.tracking_code || cd.consignment_id) && (
              <a
                href={`https://steadfast.com.bd/t/${cd.tracking_code || cd.consignment_id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1 border border-border px-3 py-2 text-xs uppercase tracking-[0.12em] hover:bg-neutral-100 sm:tracking-[0.15em]"
              >
                <ExternalLink size={12} /> Track
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Optional note for courier…"
            className="w-full min-w-0 border border-border bg-white p-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
          />
          <button
            onClick={onShip}
            disabled={busy}
            className="btn-elenorm w-full px-4 py-3 text-xs disabled:opacity-50"
          >
            {busy ? "Dispatching…" : "Send to Steadfast"}
          </button>
        </div>
      )}
    </section>
  );
}
