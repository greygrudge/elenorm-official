/**
 * Helpers to turn a caught error into form-field error messages.
 *
 * Shared TypeScript module.
 */
import { z, ZodError } from "zod";
import { AppError } from "./app-error";

/** Parse input with Zod, throwing an AppError("validation") with field details. */
export function parseOrThrow<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  throw new AppError("validation", "Invalid input", {
    details: { fieldErrors: flattenZod(r.error) },
  });
}

/** Convert a ZodError into a flat { fieldName: firstMessage } record. */
export function flattenZod(err: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Extract field errors from an unknown error (AppError with details or ZodError). */
export function extractFieldErrors(err: unknown): Record<string, string> | null {
  if (err instanceof ZodError) return flattenZod(err);
  if (err instanceof AppError && err.details && typeof err.details.fieldErrors === "object") {
    return err.details.fieldErrors as Record<string, string>;
  }
  return null;
}
