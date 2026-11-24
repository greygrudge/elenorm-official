import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2, Minus, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AdminModal } from "@/components/patterns/admin/AdminModal";
import { adminSearchVariants } from "@/lib/manual-orders.functions";
import { adminAmendOrder } from "@/lib/order-amendments.functions";
import { formatBDT } from "@/lib/format";

type EditableLine = {
  variantId: string;
  name: string;
  size: string;
  color: string | null;
  stock: number;
  qty: number;
  price: number;
  image_url?: string | null;
  custom_design_url?: string | null;
  custom_design_file_path?: string | null;
  custom_design_nobg_path?: string | null;
};

const DEFAULT_REASON = "Customer approved these changes over the phone.";
const REASON_PRESETS = [
  "Customer approved these changes over the phone.",
  "Customer changed size after confirmation call.",
  "Item out of stock — replaced with customer's approval.",
  "Price or delivery fee adjusted as agreed with the customer.",
];

export function OrderAmendmentModal({
  open,
  order,
  onClose,
  onSaved,
}: {
  open: boolean;
  order: any;
  onClose: () => void;
  onSaved: () => void;
}) {
  const amend = useServerFn(adminAmendOrder);
  const searchVariants = useServerFn(adminSearchVariants);
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [query, setQuery] = useState("");
  const [deliveryFee, setDeliveryFee] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [reason, setReason] = useState(DEFAULT_REASON);
  const [saving, setSaving] = useState(false);

  const [unmatched, setUnmatched] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const items: any[] = order.order_items ?? [];
    setLines(
      items.flatMap((item: any) =>
        item.variant_id
          ? [
              {
                variantId: item.variant_id,
                name: item.name_snapshot,
                size: item.size_snapshot,
                color: item.color_snapshot,
                stock: 0,
                qty: item.qty,
                price: item.price_snapshot,
                image_url: item.image_snapshot,
                custom_design_url: item.custom_design_url,
                custom_design_file_path: item.custom_design_file_path,
                custom_design_nobg_path: item.custom_design_nobg_path,
              },
            ]
          : [],
      ),
    );
    setDeliveryFee(Number(order.delivery_fee_bdt) || 0);
    setDiscount(Number(order.discount_bdt) || 0);
    setReason(DEFAULT_REASON);
    setUnmatched([]);
    setQuery("");

    // Older orders stored only snapshots. Re-link them to live product
    // variants so those lines can be edited instead of vanishing.
    const legacy = items.filter((item) => !item.variant_id);
    if (legacy.length) {
      void (async () => {
        const missing: string[] = [];
        for (const item of legacy) {
          const term = String(item.sku_snapshot || item.name_snapshot || "").trim();
          if (!term) continue;
          let match: any = null;
          try {
            const found = await searchVariants({ data: { q: term } });
            match =
              (found ?? []).find(
                (variant: any) =>
                  String(variant.size ?? "").toLowerCase() ===
                    String(item.size_snapshot ?? "").toLowerCase() &&
                  String(variant.name ?? "").toLowerCase() ===
                    String(item.name_snapshot ?? "").toLowerCase(),
              ) ??
              (found ?? []).find(
                (variant: any) =>
                  String(variant.size ?? "").toLowerCase() ===
                  String(item.size_snapshot ?? "").toLowerCase(),
              ) ??
              null;
          } catch {
            match = null;
          }
          if (cancelled) return;
          if (!match) {
            missing.push(`${item.name_snapshot} (${item.size_snapshot})`);
            continue;
          }
          setLines((current) =>
            current.some((line) => line.variantId === match.variant_id)
              ? current.map((line) =>
                  line.variantId === match.variant_id
                    ? { ...line, qty: line.qty + item.qty }
                    : line,
                )
              : [
                  ...current,
                  {
                    variantId: match.variant_id,
                    name: match.name,
                    size: match.size,
                    color: match.color,
                    stock: match.stock,
                    qty: item.qty,
                    price: item.price_snapshot,
                    image_url: item.image_snapshot ?? match.image_url,
                    custom_design_url: item.custom_design_url,
                    custom_design_file_path: item.custom_design_file_path,
                    custom_design_nobg_path: item.custom_design_nobg_path,
                  },
                ],
          );
        }
        if (!cancelled) setUnmatched(missing);
      })();
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, order]);

  const results = useQuery({
    queryKey: ["order-amendment-variants", query],
    queryFn: () => searchVariants({ data: { q: query.trim() } }),
    enabled: open,
    staleTime: 30_000,
  });
  const subtotal = useMemo(
    () => lines.reduce((sum, line) => sum + line.qty * line.price, 0),
    [lines],
  );
  const total = Math.max(0, subtotal - Math.min(discount, subtotal) + deliveryFee);
  const valid = lines.length > 0 && reason.trim().length >= 5 && discount <= subtotal;

  function addVariant(variant: any) {
    setLines((current) => {
      const existing = current.find((line) => line.variantId === variant.variant_id);
      if (existing) {
        return current.map((line) =>
          line.variantId === variant.variant_id ? { ...line, qty: line.qty + 1 } : line,
        );
      }
      return [
        ...current,
        {
          variantId: variant.variant_id,
          name: variant.name,
          size: variant.size,
          color: variant.color,
          stock: variant.stock,
          qty: 1,
          price: variant.price_bdt,
          image_url: variant.image_url,
        },
      ];
    });
  }

  function patchLine(variantId: string, patch: Partial<EditableLine>) {
    setLines((current) =>
      current.map((line) => (line.variantId === variantId ? { ...line, ...patch } : line)),
    );
  }

  async function save() {
    if (!valid) return;
    setSaving(true);
    try {
      const result = await amend({
        data: {
          orderId: order.id,
          items: lines.map((line) => ({
            variantId: line.variantId,
            qty: line.qty,
            price_bdt: line.price,
            custom_design_url: line.custom_design_url,
            custom_design_file_path: line.custom_design_file_path,
            custom_design_nobg_path: line.custom_design_nobg_path,
          })),
          delivery_fee_bdt: deliveryFee,
          discount_bdt: discount,
          reason: reason.trim(),
          customer_contact_confirmed: true,
          allow_backorder: true,
        },
      });
      toast.success(
        result.customer_notified ? "Order amended and customer notified" : "Order amended",
      );
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Order amendment failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminModal
      open={open}
      onClose={onClose}
      title={`Amend ${order.order_number}`}
      description="Changes update inventory, totals, invoices, and the customer order timeline."
      size="2xl"
      footer={
        <div className="flex items-center justify-between gap-3">
          <div className="text-sm">
            <span className="text-muted-foreground">New total </span>
            <strong>{formatBDT(total)}</strong>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-elenorm-outline"
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              className="btn-elenorm"
              disabled={!valid || saving}
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save
              amendment
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        <section>
          <h3 className="text-xs font-medium uppercase tracking-[0.18em]">Order items</h3>
          <div className="mt-3 flex items-center gap-2 border border-border px-3">
            <Search size={14} className="text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search products to add…"
              className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </div>
          {query.trim() && (
            <div className="mt-2 max-h-48 divide-y divide-border overflow-y-auto border border-border">
              {results.isPending ? (
                <p className="p-3 text-sm text-muted-foreground">Searching…</p>
              ) : (
                (results.data ?? []).map((variant: any) => (
                  <button
                    key={variant.variant_id}
                    type="button"
                    onClick={() => addVariant(variant)}
                    className="flex w-full items-center gap-3 p-3 text-left hover:bg-muted"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{variant.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {variant.size}
                        {variant.color ? ` · ${variant.color}` : ""} · Stock {variant.stock}
                      </span>
                    </span>
                    <span className="text-sm tabular-nums">{formatBDT(variant.price_bdt)}</span>
                    <Plus size={14} />
                  </button>
                ))
              )}
            </div>
          )}
          {unmatched.length > 0 && (
            <p className="mt-3 border border-border p-3 text-xs text-muted-foreground">
              These original items are no longer in the catalogue, so add a replacement above if
              needed: {unmatched.join(", ")}.
            </p>
          )}
          <div className="mt-3 divide-y divide-border border border-border">
            {lines.map((line) => (
              <div
                key={line.variantId}
                className="grid gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] sm:items-center"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{line.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {line.size}
                    {line.color ? ` · ${line.color}` : ""}
                  </p>
                </div>
                <div className="flex h-10 items-center border border-border">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => patchLine(line.variantId, { qty: Math.max(1, line.qty - 1) })}
                    className="grid h-10 w-10 place-items-center"
                  >
                    <Minus size={13} />
                  </button>
                  <input
                    aria-label={`${line.name} quantity`}
                    type="number"
                    min={1}
                    max={500}
                    value={line.qty}
                    onChange={(event) =>
                      patchLine(line.variantId, {
                        qty: Math.max(1, Math.min(500, Number(event.target.value) || 1)),
                      })
                    }
                    className="h-10 w-14 border-x border-border text-center text-sm tabular-nums outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => patchLine(line.variantId, { qty: Math.min(500, line.qty + 1) })}
                    className="grid h-10 w-10 place-items-center"
                  >
                    <Plus size={13} />
                  </button>
                </div>
                <label className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">৳</span>
                  <input
                    aria-label={`${line.name} unit price`}
                    type="number"
                    min={0}
                    max={10000000}
                    value={line.price}
                    onChange={(event) =>
                      patchLine(line.variantId, {
                        price: Math.max(0, Number(event.target.value) || 0),
                      })
                    }
                    className="h-10 w-28 border border-border px-2 text-right text-sm tabular-nums outline-none"
                  />
                </label>
                <button
                  type="button"
                  aria-label={`Remove ${line.name}`}
                  onClick={() =>
                    setLines((current) =>
                      current.filter((item) => item.variantId !== line.variantId),
                    )
                  }
                  className="grid h-10 w-10 place-items-center border border-border text-muted-foreground hover:text-foreground"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            {!lines.length && (
              <p className="p-4 text-sm text-muted-foreground">
                Add at least one item to continue.
              </p>
            )}
          </div>
        </section>

        <section className="grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
          <label>
            <span className="text-xs text-muted-foreground">Delivery fee</span>
            <input
              type="number"
              min={0}
              max={100000}
              value={deliveryFee}
              onChange={(event) => setDeliveryFee(Math.max(0, Number(event.target.value) || 0))}
              className="mt-1 h-11 w-full border border-border px-3 text-sm outline-none"
            />
          </label>
          <label>
            <span className="text-xs text-muted-foreground">Order discount</span>
            <input
              type="number"
              min={0}
              max={subtotal}
              value={discount}
              onChange={(event) => setDiscount(Math.max(0, Number(event.target.value) || 0))}
              className="mt-1 h-11 w-full border border-border px-3 text-sm outline-none"
            />
          </label>
          <div className="sm:col-span-2 grid gap-2 text-sm">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatBDT(subtotal)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 font-medium">
              <span>New total</span>
              <span>{formatBDT(total)}</span>
            </div>
          </div>
        </section>

        <section className="space-y-3 border-t border-border pt-5">
          <label>
            <span className="text-xs text-muted-foreground">Why is this order changing?</span>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              minLength={5}
              maxLength={500}
              rows={2}
              placeholder="What changed and what was agreed with the customer?"
              className="mt-1 w-full border border-border p-3 text-sm outline-none"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {REASON_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setReason(preset)}
                className="border border-border px-2 py-1 text-[11px] text-muted-foreground hover:border-foreground hover:text-foreground"
              >
                {preset}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {order.user_id
              ? "The customer gets an in-app notification with the new total."
              : "This is a guest order, so there is no account to notify — the change is still recorded."}
          </p>
        </section>
      </div>
    </AdminModal>
  );
}
