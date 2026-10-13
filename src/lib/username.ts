/**
 * Client-side helpers for username validation/formatting.
 *
 * Shared TypeScript module.
 */
// Shared username helpers (client + server safe).

export const USERNAME_RE = /^[a-z][a-z0-9_.]{2,29}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isEmailLike(input: string): boolean {
  return /@/.test(input);
}

export function usernameFormatError(username: string): string | null {
  const u = normalizeUsername(username);
  if (u.length < 3) return "At least 3 characters.";
  if (u.length > 30) return "At most 30 characters.";
  if (!/^[a-z]/.test(u)) return "Must start with a letter.";
  if (!USERNAME_RE.test(u)) return "Only lowercase letters, numbers, dot and underscore.";
  return null;
}

// Client-side reserved list mirror (server also enforces via trigger).
export const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "support",
  "help",
  "api",
  "root",
  "system",
  "elenorm",
  "mod",
  "moderator",
  "owner",
  "staff",
  "official",
  "null",
  "undefined",
  "me",
  "you",
  "user",
  "account",
  "login",
  "signin",
  "signup",
  "register",
  "logout",
  "auth",
  "billing",
  "checkout",
  "cart",
  "order",
  "orders",
  "product",
  "products",
  "shop",
  "search",
  "about",
  "contact",
  "privacy",
  "terms",
  "shipping",
  "returns",
  "wishlist",
  "newsletter",
  "unsubscribe",
  "sitemap",
  "robots",
  "www",
  "mail",
  "email",
  "info",
  "hello",
  "security",
  "team",
  "press",
  "legal",
  "help-center",
]);
