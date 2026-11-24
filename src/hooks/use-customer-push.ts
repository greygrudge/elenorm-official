/**
 * Browser hook for enabling/disabling customer push notifications.
 */
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  getCustomerVapidPublicKey,
  subscribeCustomerPush,
  unsubscribeCustomerPush,
} from "@/lib/customer-push.functions";
import { recordPwaPushEvent } from "@/lib/pwa.functions";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export type PushState = "unsupported" | "denied" | "granted" | "default" | "checking";

export function useCustomerPush() {
  const getKey = useServerFn(getCustomerVapidPublicKey);
  const subscribe = useServerFn(subscribeCustomerPush);
  const unsubscribe = useServerFn(unsubscribeCustomerPush);
  const track = useServerFn(recordPwaPushEvent);
  const pushEnabled = useFeatureFlag("customer_push_notifications").enabled;
  const [state, setState] = useState<PushState>("checking");
  const [isSubscribed, setIsSubscribed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!pushEnabled) {
      setState("unsupported");
      return;
    }
    if (
      !("Notification" in window) ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      setState("unsupported");
      return;
    }
    setState(Notification.permission as PushState);
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setIsSubscribed(!!sub))
      .catch(() => setIsSubscribed(false));
  }, [pushEnabled]);

  const enable = useCallback(async () => {
    try {
      if (typeof window === "undefined") return { ok: false, error: "SSR" };
      if (!("serviceWorker" in navigator) || !("PushManager" in window))
        return { ok: false, error: "unsupported" };
      const permission = await Notification.requestPermission();
      setState(permission as PushState);
      if (permission === "granted") {
        track({ data: { event: "permission_granted" } }).catch(() => {});
      } else {
        track({ data: { event: "permission_denied" } }).catch(() => {});
        return { ok: false, error: "denied" };
      }
      const { publicKey } = await getKey();
      if (!publicKey) return { ok: false, error: "vapid_missing" };
      const reg =
        (await navigator.serviceWorker.getRegistration("/sw.js")) ??
        (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      // Clean up any stale subscription (e.g. from previous key pair) before subscribing
      const existing = await reg.pushManager.getSubscription().catch(() => null);
      if (existing) {
        try {
          await existing.unsubscribe();
        } catch {
          // ignore
        }
      }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey).buffer as ArrayBuffer,
      });
      const raw = sub.toJSON() as any;
      if (!raw?.keys?.p256dh || !raw?.keys?.auth) {
        return { ok: false, error: "invalid_subscription" };
      }
      await subscribe({
        data: {
          endpoint: sub.endpoint,
          p256dh: raw.keys.p256dh,
          auth: raw.keys.auth,
          user_agent: navigator.userAgent.slice(0, 500),
        },
      });
      setIsSubscribed(true);
      track({ data: { event: "subscribed" } }).catch(() => {});
      return { ok: true };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[customer-push] enable failed:", msg);
      track({ data: { event: "failed", meta: { error: msg.slice(0, 200) } } }).catch(() => {});
      return { ok: false, error: msg };
    }
  }, [getKey, subscribe, track]);

  const disable = useCallback(async () => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return { ok: false };
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await unsubscribe({ data: { endpoint: sub.endpoint } });
      await sub.unsubscribe();
      track({ data: { event: "unsubscribed" } }).catch(() => {});
    }
    setIsSubscribed(false);
    return { ok: true };
  }, [unsubscribe, track]);

  return { state, isSubscribed, enable, disable };
}
