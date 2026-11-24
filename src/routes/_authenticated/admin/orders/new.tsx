/**
 * Manual order entry — record an in-person / phone sale from the admin.
 *
 * Mobile-first: single column, large tap targets, numeric keypads and a sticky
 * bottom action bar carrying the live total. Desktop keeps a two-column layout.
 *
 * Every control is wired to real logic: delivery fee comes from the store's
 * delivery settings (with free-shipping threshold), promo codes go through the
 * same validator as the storefront, payment methods respect `requires_txn`, and
 * the phone field can pull a returning customer's saved details.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, Loader2, Minus, Plus, Search, Trash2, UserSearch, X } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  adminCreateManualOrder,
  adminLookupManualCustomer,
  adminSearchVariants,
} from "@/lib/manual-orders.functions";
import { adminListPaymentMethods } from "@/lib/payments.functions";
import { validatePromoCode } from "@/lib/promo.functions";
import { settingsQueryOptions } from "@/lib/settings";
import { formatBDT } from "@/lib/format";
import { useIsMobile } from "@/hooks/use-mobile";

type Line = {
  variantId: string;
  name: string;
  size: string;
  color: string | null;
  stock: number;
  qty: number;
  price: number;
  image_url?: string | null;
};

// 44px minimum touch target on mobile, tighter on desktop.
const inputCls =
  "w-full max-w-full min-w-0 box-border h-11 sm:h-10 border border-border bg-white px-3 text-base sm:text-sm outline-none focus:border-foreground";
const textareaCls =
  "w-full max-w-full min-w-0 box-border border border-border bg-white px-3 py-2.5 text-base sm:text-sm outline-none focus:border-foreground";
const labelCls = "block text-[10px] uppercase tracking-[0.2em] text-muted-foreground";
const sectionCls = "min-w-0 max-w-full overflow-hidden border border-border bg-white p-4";
const h2Cls = "text-xs uppercase tracking-[0.2em]";

/**
 * Card section that collapses on mobile (< 768px) to cut scroll fatigue and
 * stays permanently expanded on desktop so the dashboard view is unchanged.
 */
function Section({
  title,
  aside,
  defaultOpen = true,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(defaultOpen);
  const expanded = !isMobile || open;
  return (
    <section className={sectionCls}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={expanded}
          className="flex min-w-0 items-center gap-2 text-left md:pointer-events-none"
        >
          <h2 className={`${h2Cls} truncate`}>{title}</h2>
          <ChevronDown
            size={14}
            className={`shrink-0 text-muted-foreground transition-transform md:hidden ${open ? "rotate-180" : ""}`}
          />
        </button>
        <div className="shrink-0">{aside}</div>
      </div>
      {expanded && <div>{children}</div>}
    </section>
  );
}

function ManualOrderPage() {
  const navigate = useNavigate();
  const search = useServerFn(adminSearchVariants);
  const create = useServerFn(adminCreateManualOrder);
  const listPm = useServerFn(adminListPaymentMethods);
  const lookup = useServerFn(adminLookupManualCustomer);
  const checkPromo = useServerFn(validatePromoCode);
  const { data: settings } = useSuspenseQuery(settingsQueryOptions);

  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [saving, setSaving] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<{ code: string; discount: number } | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);
  const [autoDelivery, setAutoDelivery] = useState(true);

  const [form, setForm] = useState({
    customer_name: "",
    phone: "",
    email: "",
    address: "",
    area: "dhaka" as "dhaka" | "outside",
    district: "",
    postal_code: "",
    payment_method: "",
    payment_status: "verified" as "pending" | "verified",
    status: "confirmed" as "pending" | "confirmed" | "shipped" | "delivered",
    transaction_number: "",
    delivery_fee_bdt: 0,
    discount_bdt: 0,
    internal_notes: "",
    customer_notes: "",
    allow_backorder: false,
  });

  const pm = useQuery({
    queryKey: ["admin-payment-methods-manual"],
    queryFn: () => listPm(),
    staleTime: 5 * 60_000,
  });

  // Debounced live search — no submit needed on a phone.
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => setQuery(q.trim()), 300);
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, [q]);

  const results = useQuery({
    queryKey: ["manual-order-variants", query],
    queryFn: () => search({ data: { q: query } }),
    staleTime: 60_000,
  });

  const subtotal = useMemo(() => lines.reduce((s, l) => s + l.price * l.qty, 0), [lines]);

  // Real delivery pricing from store settings, including free-shipping threshold.
  const baseFee =
    form.area === "dhaka" ? settings.delivery.dhaka_fee : settings.delivery.outside_fee;
  const freeThreshold = settings.delivery.free_shipping_threshold ?? 0;
  const freeShipping = freeThreshold > 0 && subtotal >= freeThreshold;
  const autoFee = freeShipping ? 0 : baseFee;
  const deliveryFee = autoDelivery ? autoFee : Math.max(0, form.delivery_fee_bdt);

  const promoDiscount = promo?.discount ?? 0;
  const discount = Math.min(promoDiscount + Math.max(0, form.discount_bdt), subtotal);
  const total = Math.max(0, subtotal - discount + deliveryFee);

  const methods = (pm.data ?? []).filter((m: any) => m.enabled);
  const paymentMethod = form.payment_method || methods[0]?.code || "";
  const activeMethod = methods.find((m: any) => m.code === paymentMethod);
  const requiresTxn = !!activeMethod?.requires_txn;
  const minOrder = Math.max(0, (settings as any).store?.min_order_bdt ?? 0);

  // Promo discount depends on subtotal, so re-validate whenever items change.
  useEffect(() => {
    if (!promo) return;
    let cancelled = false;
    (async () => {
      try {
        const res: any = await checkPromo({
          data: { code: promo.code, subtotal, email: form.email.trim() || undefined },
        });
        if (cancelled) return;
        if (res?.ok) setPromo({ code: res.code, discount: res.discount });
        else {
          setPromo(null);
          toast.info(res?.message ?? "Promo code no longer applies.");
        }
      } catch {
        /* keep the previous discount on a transient failure */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal]);

  function addVariant(v: any) {
    setLines((prev) => {
      const found = prev.find((l) => l.variantId === v.variant_id);
      if (found)
        return prev.map((l) => (l.variantId === v.variant_id ? { ...l, qty: l.qty + 1 } : l));
      return [
        ...prev,
        {
          variantId: v.variant_id,
          name: v.name,
          size: v.size,
          color: v.color,
          stock: v.stock,
          qty: 1,
          price: v.price_bdt,
          image_url: v.image_url,
        },
      ];
    });
    if (navigator.vibrate) navigator.vibrate(8);
  }

  function patchLine(id: string, patch: Partial<Line>) {
    setLines((prev) => prev.map((x) => (x.variantId === id ? { ...x, ...patch } : x)));
  }

  async function applyPromo() {
    const code = promoInput.trim();
    if (!code) return;
    if (subtotal <= 0) return toast.error("Add items before applying a promo code.");
    setPromoBusy(true);
    try {
      const res: any = await checkPromo({
        data: { code, subtotal, email: form.email.trim() || undefined },
      });
      if (res?.ok) {
        setPromo({ code: res.code, discount: res.discount });
        toast.success(res.message ?? "Promo applied.");
      } else {
        setPromo(null);
        toast.error(res?.message ?? "That code is not valid.");
      }
    } catch (e: any) {
      toast.error(e?.message ?? "Could not check that code.");
    } finally {
      setPromoBusy(false);
    }
  }

  async function lookupCustomer() {
    const phone = form.phone.trim();
    if (phone.replace(/\D/g, "").length < 6) return toast.error("Enter a phone number first.");
    setLookingUp(true);
    try {
      const c: any = await lookup({ data: { phone } });
      if (!c) return toast.info("No previous orders for this number.");
      setForm((f) => ({
        ...f,
        customer_name: f.customer_name || c.customer_name || "",
        email: f.email || c.email || "",
        address: f.address || c.address || "",
        area: (c.area as "dhaka" | "outside") ?? f.area,
        district: f.district || c.district || "",
        postal_code: f.postal_code || c.postal_code || "",
      }));
      toast.success(
        `Returning customer · ${c.orders_count} order${c.orders_count === 1 ? "" : "s"} · ${formatBDT(c.lifetime_bdt)}`,
      );
    } catch (e: any) {
      toast.error(e?.message ?? "Lookup failed.");
    } finally {
      setLookingUp(false);
    }
  }

  async function submit() {
    if (!lines.length) return toast.error("Add at least one item.");
    if (form.customer_name.trim().length < 2) return toast.error("Enter the customer name.");
    if (form.phone.trim().length < 6) return toast.error("Enter a valid phone number.");
    if (form.address.trim().length < 3) return toast.error("Enter an address.");
    if (!paymentMethod) return toast.error("Select a payment method.");
    if (requiresTxn && !form.transaction_number.trim())
      return toast.error("This payment method needs a transaction / reference number.");
    if (minOrder > 0 && subtotal < minOrder)
      return toast.error(`Minimum order is ${formatBDT(minOrder)}.`);
    setSaving(true);
    try {
      const res = await create({
        data: {
          customer_name: form.customer_name.trim(),
          phone: form.phone.trim(),
          email: form.email.trim() || undefined,
          address: form.address.trim(),
          area: form.area,
          district: form.district.trim() || undefined,
          postal_code: form.postal_code.trim() || undefined,
          payment_method: paymentMethod,
          payment_status: form.payment_status,
          status: form.status,
          transaction_number: form.transaction_number.trim() || undefined,
          delivery_fee_bdt: deliveryFee,
          discount_bdt: Math.max(0, Number(form.discount_bdt) || 0),
          promo_code: promo?.code || undefined,
          internal_notes: form.internal_notes.trim() || undefined,
          customer_notes: form.customer_notes.trim() || undefined,
          allow_backorder: form.allow_backorder,
          items: lines.map((l) => ({ variantId: l.variantId, qty: l.qty, price_bdt: l.price })),
        },
      });
      toast.success(`Order ${res.order_number} created`);
      navigate({ to: "/admin/orders/$id", params: { id: res.id } });
    } catch (e: any) {
      toast.error(e?.message ?? "Could not create the order.");
    } finally {
      setSaving(false);
    }
  }

  const itemCount = lines.reduce((s, l) => s + l.qty, 0);

  return (
    <AdminShell>
      <AdminPageHeader eyebrow="Sales" title="Manual Order" />
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        Record an in-person or phone sale. Stock is deducted exactly like a storefront order and the
        action is written to the audit log.
      </p>

      <div className="mt-6 grid w-full max-w-full gap-4 overflow-x-hidden pb-32 sm:gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:pb-0">
        {/* Items */}
        <div className="min-w-0 space-y-4 sm:space-y-6">
          <Section
            title="Items"
            aside={
              <span className="text-[11px] text-muted-foreground">
                {itemCount} unit{itemCount === 1 ? "" : "s"}
              </span>
            }
          >
            <div className="mt-3 flex w-full max-w-full items-center gap-2 border border-border px-3">
              <Search size={14} className="shrink-0 text-muted-foreground" />
              <input
                className="w-full min-w-0 bg-transparent py-2.5 text-base outline-none sm:text-sm"
                placeholder="Search products…"
                value={q}
                inputMode="search"
                onFocus={() => setPickerOpen(true)}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPickerOpen(true);
                }}
              />
              {q && (
                <button type="button" aria-label="Clear search" onClick={() => setQ("")}>
                  <X size={14} className="text-muted-foreground" />
                </button>
              )}
            </div>

            {(pickerOpen || lines.length === 0) && (
              <div className="mt-3 max-h-72 max-w-full divide-y divide-border overflow-y-auto overflow-x-hidden border border-border">
                {results.isPending ? (
                  <p className="p-3 text-xs text-muted-foreground">Loading…</p>
                ) : (results.data ?? []).length === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground">No variants found.</p>
                ) : (
                  (results.data ?? []).map((v: any) => (
                    <button
                      key={v.variant_id}
                      type="button"
                      onClick={() => addVariant(v)}
                      className="flex w-full items-center gap-3 p-2.5 text-left active:bg-neutral-100 sm:hover:bg-neutral-100"
                    >
                      {v.image_url ? (
                        <img src={v.image_url} alt="" className="h-11 w-11 shrink-0 object-cover" />
                      ) : (
                        <span className="h-11 w-11 shrink-0 bg-neutral-200" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{v.name}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {v.size}
                          {v.color ? ` · ${v.color}` : ""} ·{" "}
                          {v.stock > 0 ? `stock ${v.stock}` : "out of stock"}
                          {v.active ? "" : " · hidden"}
                        </span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-sm">
                        {formatBDT(v.price_bdt)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}

            <div className="mt-4 space-y-2">
              {lines.length === 0 && (
                <p className="text-xs text-muted-foreground">No items added yet.</p>
              )}
              {lines.map((l) => {
                const over = l.qty > l.stock;
                return (
                  <div key={l.variantId} className="min-w-0 max-w-full border border-border p-2.5">
                    <div className="flex min-w-0 items-start gap-3">
                      {l.image_url ? (
                        <img src={l.image_url} alt="" className="h-11 w-11 shrink-0 object-cover" />
                      ) : (
                        <span className="h-11 w-11 shrink-0 bg-neutral-200" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">{l.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {l.size}
                          {l.color ? ` · ${l.color}` : ""} · stock {l.stock}
                        </p>
                        {over && (
                          <p className="mt-0.5 text-[11px] text-red-600">
                            Exceeds stock — enable backorder to allow.
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label="Remove item"
                        className="border border-border p-2"
                        onClick={() =>
                          setLines((prev) => prev.filter((x) => x.variantId !== l.variantId))
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    <div className="mt-2.5 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 sm:flex sm:justify-between sm:gap-3">
                      <div className="flex shrink-0 items-center border border-border">
                        <button
                          type="button"
                          aria-label="Decrease quantity"
                          className="h-11 px-3 sm:h-9"
                          onClick={() => patchLine(l.variantId, { qty: Math.max(1, l.qty - 1) })}
                        >
                          <Minus size={14} className="mx-auto" />
                        </button>
                        <span className="w-9 text-center text-sm">{l.qty}</span>
                        <button
                          type="button"
                          aria-label="Increase quantity"
                          className="h-11 px-3 sm:h-9"
                          onClick={() => patchLine(l.variantId, { qty: l.qty + 1 })}
                        >
                          <Plus size={14} className="mx-auto" />
                        </button>
                      </div>
                      <div className="flex min-w-0 items-center justify-end gap-2">
                        <span className={`${labelCls} shrink-0`}>Unit ৳</span>
                        <input
                          type="number"
                          min={0}
                          inputMode="numeric"
                          value={l.price}
                          onChange={(e) =>
                            patchLine(l.variantId, {
                              price: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="h-11 w-16 min-w-0 border border-border px-2 text-right text-base sm:h-9 sm:w-24 sm:text-sm"
                          aria-label="Unit price"
                        />
                        <span className="shrink-0 whitespace-nowrap text-right text-sm sm:w-20">
                          {formatBDT(l.price * l.qty)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>

          <Section title="Customer">
            <div className="mt-3 grid w-full max-w-full grid-cols-2 gap-3">
              <label className="col-span-2">
                <span className={labelCls}>Phone *</span>
                <div className="flex min-w-0 max-w-full gap-2">
                  <input
                    className={inputCls}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                  <button
                    type="button"
                    onClick={lookupCustomer}
                    disabled={lookingUp}
                    className="flex h-11 shrink-0 items-center gap-1.5 border border-border px-3 text-xs uppercase tracking-[0.15em] disabled:opacity-50 sm:h-10"
                  >
                    {lookingUp ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <UserSearch size={14} />
                    )}
                    Fill
                  </button>
                </div>
              </label>
              <label>
                <span className={labelCls}>Name *</span>
                <input
                  className={inputCls}
                  value={form.customer_name}
                  onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
                />
              </label>
              <label>
                <span className={labelCls}>Email</span>
                <input
                  className={inputCls}
                  type="email"
                  inputMode="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </label>
              <label className="col-span-2">
                <span className={labelCls}>Address *</span>
                <input
                  className={inputCls}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Store counter / customer address"
                />
              </label>
              <label>
                <span className={labelCls}>Area</span>
                <select
                  className={inputCls}
                  value={form.area}
                  onChange={(e) =>
                    setForm({ ...form, area: e.target.value as "dhaka" | "outside" })
                  }
                >
                  <option value="dhaka">
                    Inside Dhaka · {formatBDT(settings.delivery.dhaka_fee)}
                  </option>
                  <option value="outside">
                    Outside Dhaka · {formatBDT(settings.delivery.outside_fee)}
                  </option>
                </select>
              </label>
              <label>
                <span className={labelCls}>District</span>
                <input
                  className={inputCls}
                  value={form.district}
                  onChange={(e) => setForm({ ...form, district: e.target.value })}
                />
              </label>
              <label>
                <span className={labelCls}>Postal code</span>
                <input
                  className={inputCls}
                  inputMode="numeric"
                  value={form.postal_code}
                  onChange={(e) => setForm({ ...form, postal_code: e.target.value })}
                />
              </label>
            </div>
          </Section>
        </div>

        {/* Payment + totals */}
        <div className="min-w-0 space-y-4 sm:space-y-6">
          <Section title="Payment">
            <div className="mt-3 space-y-3">
              <label className="block">
                <span className={labelCls}>Method</span>
                <select
                  className={inputCls}
                  value={paymentMethod}
                  onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                >
                  {methods.length === 0 && <option value="">No enabled methods</option>}
                  {methods.map((m: any) => (
                    <option key={m.code} value={m.code}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
                <label className="block">
                  <span className={labelCls}>Payment status</span>
                  <select
                    className={inputCls}
                    value={form.payment_status}
                    onChange={(e) =>
                      setForm({ ...form, payment_status: e.target.value as "pending" | "verified" })
                    }
                  >
                    <option value="verified">Paid / verified</option>
                    <option value="pending">Pending</option>
                  </select>
                </label>
                <label className="block">
                  <span className={labelCls}>Order status</span>
                  <select
                    className={inputCls}
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value as typeof form.status })
                    }
                  >
                    <option value="confirmed">Confirmed</option>
                    <option value="pending">Pending</option>
                    <option value="shipped">Shipped</option>
                    <option value="delivered">Delivered</option>
                  </select>
                </label>
              </div>

              <label className="block">
                <span className={labelCls}>
                  Transaction / reference {requiresTxn ? "*" : "(optional)"}
                </span>
                <input
                  className={inputCls}
                  value={form.transaction_number}
                  onChange={(e) => setForm({ ...form, transaction_number: e.target.value })}
                />
                {requiresTxn && (
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    Required by this payment method.
                  </span>
                )}
              </label>
            </div>
          </Section>

          <Section title="Totals">
            <div className="mt-3 space-y-3">
              <div>
                <span className={labelCls}>Promo code</span>
                <div className="flex min-w-0 max-w-full gap-2">
                  <input
                    className={inputCls}
                    value={promo?.code ?? promoInput}
                    disabled={!!promo}
                    placeholder="ELENORM10"
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                  />
                  {promo ? (
                    <button
                      type="button"
                      className="h-11 shrink-0 border border-border px-3 text-xs uppercase tracking-[0.15em] sm:h-10"
                      onClick={() => {
                        setPromo(null);
                        setPromoInput("");
                      }}
                    >
                      Clear
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={applyPromo}
                      disabled={promoBusy}
                      className="h-11 shrink-0 border border-border px-3 text-xs uppercase tracking-[0.15em] disabled:opacity-50 sm:h-10"
                    >
                      {promoBusy ? "…" : "Apply"}
                    </button>
                  )}
                </div>
                {promo && (
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    {promo.code} · −{formatBDT(promo.discount)} (validated against live rules)
                  </span>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className={labelCls}>Delivery fee (BDT)</span>
                  <label className="flex items-center gap-1.5 text-[11px]">
                    <input
                      type="checkbox"
                      checked={autoDelivery}
                      onChange={(e) => {
                        setAutoDelivery(e.target.checked);
                        if (!e.target.checked) setForm({ ...form, delivery_fee_bdt: autoFee });
                      }}
                    />
                    Auto
                  </label>
                </div>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  className={inputCls}
                  disabled={autoDelivery}
                  value={autoDelivery ? autoFee : form.delivery_fee_bdt}
                  onChange={(e) =>
                    setForm({ ...form, delivery_fee_bdt: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  {freeShipping
                    ? `Free shipping — subtotal is over ${formatBDT(freeThreshold)}.`
                    : `${form.area === "dhaka" ? "Inside Dhaka" : "Outside Dhaka"} rate from delivery settings.`}
                </span>
              </div>

              <label className="block">
                <span className={labelCls}>Manual discount (BDT)</span>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  className={inputCls}
                  value={form.discount_bdt}
                  onChange={(e) =>
                    setForm({ ...form, discount_bdt: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </label>

              <dl className="space-y-1 border-t border-border pt-3 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Subtotal</dt>
                  <dd>{formatBDT(subtotal)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Delivery</dt>
                  <dd>{formatBDT(deliveryFee)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Discount</dt>
                  <dd>−{formatBDT(discount)}</dd>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-base font-medium">
                  <dt>Total</dt>
                  <dd>{formatBDT(total)}</dd>
                </div>
              </dl>
              {minOrder > 0 && subtotal < minOrder && (
                <p className="text-[11px] text-red-600">
                  Store minimum order is {formatBDT(minOrder)}.
                </p>
              )}
            </div>
          </Section>

          <Section title="Notes" defaultOpen={false}>
            <div className="mt-3 space-y-3">
              <label className="block">
                <span className={labelCls}>Internal note</span>
                <textarea
                  className={textareaCls}
                  rows={2}
                  value={form.internal_notes}
                  onChange={(e) => setForm({ ...form, internal_notes: e.target.value })}
                />
              </label>
              <label className="block">
                <span className={labelCls}>Customer note</span>
                <textarea
                  className={textareaCls}
                  rows={2}
                  value={form.customer_notes}
                  onChange={(e) => setForm({ ...form, customer_notes: e.target.value })}
                />
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={form.allow_backorder}
                  onChange={(e) => setForm({ ...form, allow_backorder: e.target.checked })}
                />
                Allow negative stock (backorder)
              </label>
            </div>
          </Section>

          <button
            type="button"
            onClick={submit}
            disabled={saving}
            className="btn-elenorm hidden w-full justify-center disabled:opacity-50 lg:flex"
          >
            {saving ? "Creating…" : `Create order · ${formatBDT(total)}`}
          </button>
        </div>
      </div>

      {/* Sticky mobile action bar */}
      <div
        className="fixed inset-x-0 bottom-0 z-40 box-border w-full max-w-full overflow-x-hidden border-t border-border bg-white px-4 py-3 lg:hidden"
        style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
      >
        <div className="flex min-w-0 max-w-full items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              {itemCount} unit{itemCount === 1 ? "" : "s"}
            </p>
            <p className="truncate text-base font-medium">{formatBDT(total)}</p>
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={saving}
            className="btn-elenorm ml-auto min-w-0 shrink-0 justify-center whitespace-nowrap disabled:opacity-50"
          >
            {saving ? "Creating…" : "Create order"}
          </button>
        </div>
      </div>
    </AdminShell>
  );
}

export const Route = createFileRoute("/_authenticated/admin/orders/new")({
  head: () => ({
    meta: [{ title: "Manual Order — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQueryOptions),
  component: ManualOrderPage,
  errorComponent: adminErrorComponent("manual order"),
  notFoundComponent: AdminNotFound,
});
