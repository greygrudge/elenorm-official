/**
 * Admin panel: attach a shipment tracking link created manually inside the
 * Pathao or Steadfast merchant panel, so the customer can follow their parcel.
 */
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, ExternalLink, Link2 } from "lucide-react";
import { adminAttachShipment } from "@/lib/manual-shipment.functions";

const COURIERS = [
  { value: "pathao", label: "Pathao" },
  { value: "steadfast", label: "Steadfast" },
  { value: "other", label: "Other" },
] as const;

export function ManualShipmentPanel({
  order,
  onChanged,
  disabled = false,
}: {
  order: any;
  onChanged: () => void;
  disabled?: boolean;
}) {
  const attach = useServerFn(adminAttachShipment);
  const cd = (order.courier_data ?? {}) as any;
  const [courier, setCourier] = useState<(typeof COURIERS)[number]["value"]>(
    cd.manual_courier ?? (order.courier === "steadfast" ? "steadfast" : "pathao"),
  );
  const [url, setUrl] = useState<string>(order.pathao_tracking_url ?? "");
  const [consignment, setConsignment] = useState<string>(order.pathao_consignment_id ?? "");
  const [markShipped, setMarkShipped] = useState(true);
  const [notify, setNotify] = useState(Boolean(order.user_id));
  const [busy, setBusy] = useState(false);

  const valid = /^https?:\/\/\S+$/i.test(url.trim());

  async function save() {
    if (!valid || disabled) return;
    setBusy(true);
    try {
      const result = await attach({
        data: {
          orderId: order.id,
          courier,
          trackingUrl: url.trim(),
          consignmentId: consignment.trim() || null,
          markShipped,
          notifyCustomer: notify,
        },
      });
      toast.success(
        result.customer_notified ? "Tracking saved and customer notified" : "Tracking link saved",
      );
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the tracking link");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="min-w-0 overflow-hidden border border-border p-4 sm:p-6">
      <div className="flex min-w-0 items-center gap-2">
        <Link2 size={14} className="shrink-0" />
        <h2 className="text-xs uppercase tracking-[0.15em]">Attach tracking link</h2>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Created the parcel yourself in the courier merchant panel? Paste its tracking link here and
        the customer can follow it from their order page.
      </p>

      <div className="mt-4 space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {COURIERS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setCourier(option.value)}
              disabled={disabled}
              className={`h-10 border px-2 text-[10px] uppercase tracking-[0.15em] disabled:opacity-50 ${
                courier === option.value
                  ? "border-foreground bg-foreground text-background"
                  : "border-border hover:bg-neutral-100"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <label className="block">
          <span className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            Tracking link
          </span>
          <input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://…"
            maxLength={2000}
            disabled={disabled}
            className="mt-1 h-11 w-full min-w-0 border border-border bg-white px-3 text-sm focus:border-foreground focus:outline-none disabled:opacity-50"
          />
        </label>

        <label className="block">
          <span className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            Consignment / tracking ID (optional)
          </span>
          <input
            value={consignment}
            onChange={(event) => setConsignment(event.target.value)}
            maxLength={120}
            disabled={disabled}
            className="mt-1 h-11 w-full min-w-0 border border-border bg-white px-3 text-sm focus:border-foreground focus:outline-none disabled:opacity-50"
          />
        </label>

        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={markShipped}
            onChange={(event) => setMarkShipped(event.target.checked)}
            disabled={disabled}
            className="h-4 w-4"
          />
          <span>Mark this order as shipped</span>
        </label>
        <label
          className={`flex items-center gap-2 text-xs ${!order.user_id ? "text-muted-foreground" : ""}`}
        >
          <input
            type="checkbox"
            checked={order.user_id ? notify : false}
            onChange={(event) => setNotify(event.target.checked)}
            disabled={disabled || !order.user_id}
            className="h-4 w-4"
          />
          <span>
            Notify the customer{order.user_id ? "" : " (guest order — no account to notify)"}
          </span>
        </label>

        <button
          type="button"
          onClick={save}
          disabled={busy || !valid || disabled}
          className="btn-elenorm w-full px-4 py-3 text-xs disabled:opacity-50"
        >
          {busy ? (
            "Saving…"
          ) : (
            <>
              <Check size={12} /> Save tracking link
            </>
          )}
        </button>

        {order.pathao_tracking_url && (
          <a
            href={order.pathao_tracking_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.15em] underline underline-offset-4"
          >
            <ExternalLink size={11} /> Open current tracking link
          </a>
        )}
      </div>
    </section>
  );
}
