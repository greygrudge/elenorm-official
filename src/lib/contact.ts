import { z } from "zod";

export const CONTACT_TOPICS = [
  "Order status",
  "Returns & exchanges",
  "Product enquiry",
  "Sizing help",
  "Wholesale / bulk",
  "Something else",
] as const;

export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export const CONTACT_STATUSES = ["new", "read", "resolved"] as const;
export type ContactMessageStatus = (typeof CONTACT_STATUSES)[number];

/**
 * Normalizes optional Bangladeshi phone numbers to `+8801XXXXXXXXX`.
 * Returns `null` for empty input, or throws a validation message if malformed.
 */
export function normalizeBdPhone(raw: string | null | undefined): string | null {
  const cleaned = (raw ?? "").trim().replace(/[\s()-]/g, "");
  if (!cleaned) return null;

  let normalized = cleaned;
  if (normalized.startsWith("8801")) normalized = `+${normalized}`;
  else if (normalized.startsWith("01")) normalized = `+88${normalized}`;

  if (!/^\+8801[3-9]\d{8}$/.test(normalized)) {
    throw new Error("Please enter a valid Bangladesh mobile number (e.g. +88017XXXXXXXX or 017XXXXXXXX).");
  }
  return normalized;
}

export const contactSubmissionSchema = z.object({
  name: z.string().trim().min(1, "Please enter your name.").max(100, "Name must be 100 characters or fewer."),
  email: z
    .string()
    .trim()
    .min(3, "Please enter a valid email address.")
    .max(200)
    .email("Please enter a valid email address."),
  phone: z
    .string()
    .trim()
    .max(30)
    .optional()
    .nullable()
    .transform((v, ctx) => {
      if (!v) return null;
      try {
        return normalizeBdPhone(v);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : "Invalid phone number.",
        });
        return z.NEVER;
      }
    }),
  topic: z.enum(CONTACT_TOPICS),
  orderRef: z.string().trim().max(40, "Order ID must be 40 characters or fewer.").optional().nullable(),
  message: z
    .string()
    .trim()
    .min(10, "Message must be at least 10 characters.")
    .max(2000, "Message must be 2000 characters or fewer."),
  /** Honeypot field — bots fill this in; real users leave it empty. */
  companyWebsite: z.string().max(200).optional().default(""),
  /** Timestamp (ms) when the form mounted; used for minimum submit time check. */
  formStartedAt: z.number().finite().optional(),
  /** Optional CAPTCHA token once a provider is configured by the owner. */
  captchaToken: z.string().max(4000).optional().nullable(),
});

export type ContactSubmissionInput = z.input<typeof contactSubmissionSchema>;
