/**
 * Server-side error redaction helpers so internal database, PostgREST,
 * environment variable names, or stack traces never reach public callers.
 */
import { sanitizeErrorMessage } from "./http-security";

export { sanitizeErrorMessage };

export function toSafePublicError(
  error: unknown,
  contextLabel: string,
  fallback = "Unable to complete request. Please try again.",
): Error {
  console.error(`[${contextLabel}]`, error);
  return new Error(sanitizeErrorMessage(error, fallback));
}
