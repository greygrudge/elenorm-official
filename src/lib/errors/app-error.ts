/**
 * Custom AppError class + toUserMessage() so we show human-readable errors, not stack traces.
 *
 * Shared TypeScript module.
 */
// Shared, isomorphic typed error class + friendly-message mapping.
// Use across server functions AND client code so the UI can render
// consistent, non-technical messages.

export type AppErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "validation"
  | "conflict"
  | "rate_limited"
  | "external_service"
  | "network"
  | "internal";

export class AppError extends Error {
  code: AppErrorCode;
  status: number;
  details?: Record<string, unknown>;
  cause?: unknown;

  constructor(
    code: AppErrorCode,
    message: string,
    opts: { status?: number; details?: Record<string, unknown>; cause?: unknown } = {},
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = opts.status ?? statusForCode(code);
    this.details = opts.details;
    this.cause = opts.cause;
  }
}

function statusForCode(code: AppErrorCode): number {
  switch (code) {
    case "unauthorized":
      return 401;
    case "forbidden":
      return 403;
    case "not_found":
      return 404;
    case "validation":
      return 400;
    case "conflict":
      return 409;
    case "rate_limited":
      return 429;
    case "external_service":
      return 502;
    case "network":
      return 503;
    default:
      return 500;
  }
}

const FRIENDLY: Record<AppErrorCode, string> = {
  unauthorized: "Please sign in to continue.",
  forbidden: "You don't have permission to do that.",
  not_found: "We couldn't find what you're looking for.",
  validation: "Please check the highlighted fields and try again.",
  conflict: "That change conflicts with existing data.",
  rate_limited: "You're doing that too fast. Please wait a moment.",
  external_service: "An upstream service is unavailable. Please try again shortly.",
  network: "Network issue. Check your connection and retry.",
  internal: "Something went wrong on our end. Please try again.",
};

/** Map any error to a user-friendly message. Never leaks stack/provider text. */
export function toUserMessage(err: unknown): string {
  if (err instanceof AppError) return err.message || FRIENDLY[err.code];
  if (err instanceof Error) {
    const msg = err.message || "";
    // Common backend surfaces we normalize
    if (/unauthor/i.test(msg) || /no authorization header/i.test(msg)) return FRIENDLY.unauthorized;
    if (/forbidden|not_allowed|permission/i.test(msg)) return FRIENDLY.forbidden;
    if (/not[_ ]?found/i.test(msg)) return FRIENDLY.not_found;
    if (/rate/i.test(msg) && /limit/i.test(msg)) return FRIENDLY.rate_limited;
    if (/network|failed to fetch|load failed/i.test(msg)) return FRIENDLY.network;
    if (/duplicate|unique|conflict/i.test(msg)) return FRIENDLY.conflict;
  }
  return FRIENDLY.internal;
}

export function isAppError(x: unknown): x is AppError {
  return (
    x instanceof AppError || (typeof x === "object" && x !== null && (x as any).name === "AppError")
  );
}
