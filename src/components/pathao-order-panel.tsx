/**
 * Admin panel on an order page: send this order to Pathao for delivery, view courier status.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/pathao-order-panel";
 */
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ExternalLink } from "lucide-react";
import {
  pathaoListCities,
  pathaoListZones,
  pathaoListAreas,
  pathaoCreateOrder,
  pathaoRefreshStatus,
  pathaoGetSettings,
} from "@/lib/pathao.functions";
import { getWeatherAdvisory } from "@/lib/free-apis.functions";
import { adminSettingsQueryOptions, DEFAULT_SETTINGS } from "@/lib/settings";

type Props = {
  order: any;
  onChanged: () => void;
};

export function PathaoOrderPanel({ order, onChanged }: Props) {
  const listCities = useServerFn(pathaoListCities);
  const listZones = useServerFn(pathaoListZones);
  const listAreas = useServerFn(pathaoListAreas);
  const createOrder = useServerFn(pathaoCreateOrder);
  const refresh = useServerFn(pathaoRefreshStatus);
  const getSettings = useServerFn(pathaoGetSettings);
  const getWeather = useServerFn(getWeatherAdvisory);

  const [expanded, setExpanded] = useState(false);
  const [cityId, setCityId] = useState<number | "">(order.pathao_city_id ?? "");
  const [zoneId, setZoneId] = useState<number | "">(order.pathao_zone_id ?? "");
  const [areaId, setAreaId] = useState<number | "">(order.pathao_area_id ?? "");
  const [storeId, setStoreId] = useState<number | "">(order.pathao_store_id ?? "");
  const [deliveryType, setDeliveryType] = useState(48);
  const [weight, setWeight] = useState(0.5);
  const [description, setDescription] = useState("Apparel");
  const [instruction, setInstruction] = useState("");

  const settings = useQuery({
    queryKey: ["pathao-settings-panel"],
    queryFn: () => getSettings(),
    staleTime: 5 * 60 * 1000,
  });

  const stores: { id: number; name: string; is_default?: boolean }[] =
    (settings.data?.settings as any)?.stores ?? [];
  const defaultStoreId: number | null =
    (settings.data?.settings as any)?.default_store_id ??
    stores.find((s) => s.is_default)?.id ??
    null;

  // Set default store once settings load, if not already assigned
  useEffect(() => {
    if (!storeId && defaultStoreId) setStoreId(defaultStoreId);
  }, [defaultStoreId, storeId]);

  const cities = useQuery({
    queryKey: ["pathao-cities"],
    queryFn: () => listCities(),
    enabled: expanded,
    staleTime: 24 * 60 * 60 * 1000,
  });
  const zones = useQuery({
    queryKey: ["pathao-zones", cityId],
    queryFn: () => listZones({ data: { city_id: Number(cityId) } }),
    enabled: expanded && !!cityId,
    staleTime: 24 * 60 * 60 * 1000,
  });
  const areas = useQuery({
    queryKey: ["pathao-areas", zoneId],
    queryFn: () => listAreas({ data: { zone_id: Number(zoneId) } }),
    enabled: expanded && !!zoneId,
    staleTime: 24 * 60 * 60 * 1000,
  });

  // Weather advisory for delivery city (works whether panel is expanded or not).
  // Gated by Settings → Integrations → "Weather advisory".
  const siteSettings = useQuery(adminSettingsQueryOptions);
  const weatherEnabled =
    (siteSettings.data?.integrations ?? DEFAULT_SETTINGS.integrations).weather_advisory !== false;
  const weather = useQuery({
    queryKey: ["order-weather", order.pathao_city_name ?? order.district],
    queryFn: () =>
      getWeather({
        data: {
          city: (order.pathao_city_name ?? order.district ?? "Dhaka") as string,
          days_ahead: 2,
        },
      }),
    enabled: weatherEnabled && !order.pathao_consignment_id,
    staleTime: 6 * 60 * 60 * 1000,
  });

  const send = useMutation({
    mutationFn: () =>
      createOrder({
        data: {
          order_id: order.id,
          store_id: storeId ? Number(storeId) : undefined,
          recipient_city: Number(cityId),
          recipient_zone: Number(zoneId),
          recipient_area: areaId ? Number(areaId) : undefined,
          delivery_type: deliveryType,
          item_type: 2,
          item_quantity: (order.order_items ?? []).reduce((s: number, i: any) => s + i.qty, 0) || 1,
          item_weight: weight,
          amount_to_collect: order.payment_method === "cod" ? order.total_bdt : 0,
          item_description: description,
          special_instruction: instruction,
        },
      }),
    onSuccess: (r) => {
      toast.success(`Sent to Pathao · ${r.consignment_id}`);
      setExpanded(false);
      onChanged();
    },
    onError: (e: any) => toast.error(e.message ?? "Send failed"),
  });

  const refreshMut = useMutation({
    mutationFn: () => refresh({ data: { order_id: order.id } }),
    onSuccess: (r) => {
      toast.success(`Status: ${r.status}`);
      onChanged();
    },
    onError: (e: any) => toast.error(e.message ?? "Refresh failed"),
  });

  const sent = !!order.pathao_consignment_id;
  const autoFilled = !!order.pathao_city_id && !!order.pathao_zone_id && !sent;

  return (
    <section className="min-w-0 overflow-hidden border border-border p-4 sm:p-6">
      <h2 className="text-xs uppercase tracking-[0.15em]">Pathao delivery</h2>

      {weather.data?.advisory && !sent && (
        <p className="mt-3 min-w-0 break-words border border-border bg-neutral-50 px-3 py-2 text-xs">
          <span className="uppercase tracking-[0.15em] text-muted-foreground">Weather · </span>
          {weather.data.label} · {weather.data.advisory}
        </p>
      )}

      {sent ? (
        <div className="mt-3 min-w-0 space-y-2 text-sm">
          <p>
            <span className="text-muted-foreground">Consignment: </span>
            <span className="break-all font-medium">{order.pathao_consignment_id}</span>
          </p>
          <p>
            <span className="text-muted-foreground">Status: </span>
            <span className="font-medium">{order.pathao_status ?? "—"}</span>
          </p>
          {order.pathao_store_id && (
            <p>
              <span className="text-muted-foreground">Store: </span>
              <span className="break-words font-medium">
                {stores.find((s) => s.id === order.pathao_store_id)?.name ?? order.pathao_store_id}
              </span>
            </p>
          )}
          {(order.pathao_tracking_url || order.pathao_consignment_id) && (
            <a
              href={
                order.pathao_tracking_url ||
                `https://merchant.pathao.com/tracking?consignment_id=${order.pathao_consignment_id}`
              }
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-w-0 items-center gap-1 text-xs underline underline-offset-2 hover:text-foreground"
            >
              <ExternalLink size={11} /> Open tracking
            </a>
          )}
          {order.pathao_last_synced_at && (
            <p className="text-xs text-muted-foreground">
              Last synced {new Date(order.pathao_last_synced_at).toLocaleString()}
            </p>
          )}
          <button
            onClick={() => refreshMut.mutate()}
            disabled={refreshMut.isPending}
            className="mt-2 border border-foreground px-3 py-2 text-xs uppercase tracking-[0.12em] sm:tracking-[0.15em]"
          >
            {refreshMut.isPending ? "Refreshing…" : "Refresh status"}
          </button>
        </div>
      ) : !expanded ? (
        <div className="mt-3 min-w-0 space-y-2">
          {autoFilled && (
            <p className="min-w-0 break-words text-xs text-muted-foreground">
              Auto-filled from checkout:{" "}
              <span className="text-foreground">
                {order.pathao_city_name}
                {order.pathao_zone_name ? ` · ${order.pathao_zone_name}` : ""}
                {order.pathao_area_name ? ` · ${order.pathao_area_name}` : ""}
              </span>
            </p>
          )}
          <button
            onClick={() => setExpanded(true)}
            className="btn-elenorm w-full px-4 py-3 text-xs sm:w-auto"
          >
            Send to Pathao
          </button>
        </div>
      ) : (
        <div className="mt-3 min-w-0 space-y-3 text-sm">
          {stores.length > 0 && (
            <label className="block">
              <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Store
              </span>
              <select
                value={storeId}
                onChange={(e) => setStoreId(Number(e.target.value) || "")}
                className="mt-1 w-full min-w-0 border border-border bg-white p-2 text-sm"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.id}
                    {s.id === defaultStoreId ? " (default)" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">City</span>
            <select
              value={cityId}
              onChange={(e) => {
                setCityId(Number(e.target.value) || "");
                setZoneId("");
                setAreaId("");
              }}
              disabled={cities.isLoading}
              className="mt-1 w-full min-w-0 border border-border bg-white p-2 text-sm"
            >
              <option value="">— Select —</option>
              {(cities.data ?? []).map((c: any) => (
                <option key={c.city_id} value={c.city_id}>
                  {c.city_name}
                </option>
              ))}
            </select>
            {cities.isError && (
              <span className="mt-1 block text-xs text-red-600">
                {(cities.error as any)?.message}
              </span>
            )}
          </label>

          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Zone</span>
            <select
              value={zoneId}
              onChange={(e) => {
                setZoneId(Number(e.target.value) || "");
                setAreaId("");
              }}
              disabled={!cityId || zones.isLoading}
              className="mt-1 w-full min-w-0 border border-border bg-white p-2 text-sm"
            >
              <option value="">— Select —</option>
              {(zones.data ?? []).map((z: any) => (
                <option key={z.zone_id} value={z.zone_id}>
                  {z.zone_name}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Area (optional)
            </span>
            <select
              value={areaId}
              onChange={(e) => setAreaId(Number(e.target.value) || "")}
              disabled={!zoneId || areas.isLoading}
              className="mt-1 w-full min-w-0 border border-border bg-white p-2 text-sm"
            >
              <option value="">— Any —</option>
              {(areas.data ?? []).map((a: any) => (
                <option key={a.area_id} value={a.area_id}>
                  {a.area_name}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Delivery type
            </span>
            <select
              value={deliveryType}
              onChange={(e) => setDeliveryType(Number(e.target.value))}
              className="mt-1 w-full min-w-0 border border-border bg-white p-2 text-sm"
            >
              <option value={48}>Normal (48h)</option>
              <option value={12}>On demand (12h)</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Weight (kg)
            </span>
            <input
              type="number"
              step="0.1"
              min="0.1"
              value={weight}
              onChange={(e) => setWeight(Number(e.target.value))}
              className="mt-1 w-full min-w-0 border border-border bg-white p-2 text-sm"
            />
          </label>

          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Description
            </span>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={300}
              className="mt-1 w-full min-w-0 border border-border bg-white p-2 text-sm"
            />
          </label>

          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Special instruction
            </span>
            <textarea
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              rows={2}
              maxLength={300}
              className="mt-1 w-full min-w-0 border border-border bg-white p-2 text-sm"
            />
          </label>

          <p className="min-w-0 break-words text-xs text-muted-foreground">
            COD amount:{" "}
            <span className="font-medium text-foreground">
              {order.payment_method === "cod" ? `৳${order.total_bdt}` : "৳0 (already paid)"}
            </span>
          </p>

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              onClick={() => send.mutate()}
              disabled={!cityId || !zoneId || send.isPending}
              className="btn-elenorm px-4 py-3 text-xs"
            >
              {send.isPending ? "Sending…" : "Confirm dispatch"}
            </button>
            <button
              onClick={() => setExpanded(false)}
              className="btn-elenorm-outline px-4 py-3 text-xs"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
