/**
 * Small helpers for reading/writing the customer's local account snapshot (name, phone, saved address) in localStorage. No server calls.
 *
 * Shared TypeScript module.
 */
// Browser-only cache of the customer's delivery details.
// Used for instant autofill at checkout for both guests and signed-in users.
// Signed-in users also mirror this to the profiles table so it follows them across devices.

const KEY = "elenorm.account.v1";

export type LocalAccount = {
  display_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  district?: string | null;
  area?: string | null;
  postal_code?: string | null;
  pathao_city_id?: number | null;
  pathao_city_name?: string | null;
  pathao_zone_id?: number | null;
  pathao_zone_name?: string | null;
  pathao_area_id?: number | null;
  pathao_area_name?: string | null;
};

export function getLocalAccount(): LocalAccount {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as LocalAccount) : {};
  } catch {
    return {};
  }
}

export function setLocalAccount(patch: LocalAccount): LocalAccount {
  if (typeof window === "undefined") return patch;
  const current = getLocalAccount();
  const next: LocalAccount = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    const key = k as keyof LocalAccount;
    if (v === undefined) continue;
    if (typeof v === "string") {
      const trimmed = v.trim();
      (next as any)[key] = trimmed === "" ? null : trimmed;
    } else {
      (next as any)[key] = v;
    }
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode / quota — ignore */
  }
  return next;
}

export function clearLocalAccount(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

// Merge remote profile into local, only filling fields local doesn't have.
// Returns the merged object AND writes it back to localStorage.
export function mergeIntoLocal(remote: LocalAccount | null | undefined): LocalAccount {
  const local = getLocalAccount();
  if (!remote) return local;
  const merged: LocalAccount = { ...local };
  for (const [k, v] of Object.entries(remote)) {
    const key = k as keyof LocalAccount;
    if (v === null || v === undefined || v === "") continue;
    if (merged[key] === undefined || merged[key] === null || merged[key] === "") {
      (merged as any)[key] = v;
    }
  }
  return setLocalAccount(merged);
}
