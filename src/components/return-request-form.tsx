/**
 * Form the customer fills to request a return, with reason + photos.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/return-request-form";
 */
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ImagePlus, X, Loader2 } from "lucide-react";
import { settingsQueryOptions } from "@/lib/settings";
import { formatPolicyReturnText, normalizePolicies } from "@/lib/policies";
import {
  submitReturnRequest,
  listOrderReturnRequests,
  getReturnEligibility,
  getReturnsWindowHours,
  uploadReturnEvidence,
} from "@/lib/returns.functions";

function windowLabel(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return "24 hours";
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${days} day${days === 1 ? "" : "s"}`;
  }
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result as string;
      const base64 = res.split(",")[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function ReturnRequestForm({ orderId, eligible }: { orderId: string; eligible: boolean }) {
  const submit = useServerFn(submitReturnRequest);
  const list = useServerFn(listOrderReturnRequests);
  const eligibility = useServerFn(getReturnEligibility);
  const fetchWindow = useServerFn(getReturnsWindowHours);
  const uploadEvidence = useServerFn(uploadReturnEvidence);

  const [type, setType] = useState<"return" | "exchange" | "refund">("return");
  const [reason, setReason] = useState("");
  const [contact, setContact] = useState("");
  const [evidence, setEvidence] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState<any[] | null>(null);
  const [gate, setGate] = useState<{ eligible: boolean; reason: string | null } | null>(null);
  const [windowHours, setWindowHours] = useState<number>(24);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const settingsQ = useQuery(settingsQueryOptions);
  const policies = normalizePolicies(settingsQ.data?.policies);
  const effectiveWindowHours =
    settingsQ.data?.policies?.returns?.windowHours ?? windowHours;

  function refresh() {
    list({ data: { order_id: orderId } })
      .then(setExisting)
      .catch(() => setExisting([]));
  }
  useEffect(() => {
    refresh();
    fetchWindow()
      .then((r) => setWindowHours(r.hours))
      .catch(() => setWindowHours(24));
    if (eligible) {
      eligibility({ data: { order_id: orderId } })
        .then(setGate)
        .catch(() => setGate({ eligible: false, reason: "Unable to verify eligibility." }));
    } else {
      setGate({ eligible: false, reason: "Returns open once the order is delivered." });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, eligible]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    if (evidence.length + files.length > 5) {
      toast.error("Maximum 5 photos allowed.");
      return;
    }
    setUploading(true);
    try {
      const newUrls: string[] = [];
      for (const file of files) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
          toast.error(`${file.name}: only JPG, PNG, or WebP images are allowed.`);
          continue;
        }
        if (file.size > 5 * 1024 * 1024) {
          toast.error(`${file.name} exceeds 5MB limit.`);
          continue;
        }
        const base64 = await fileToBase64(file);
        const res = await uploadEvidence({
          data: {
            filename: file.name,
            contentType: file.type as "image/jpeg" | "image/png" | "image/webp",
            dataBase64: base64,
          },
        });
        newUrls.push(res.publicUrl);
      }
      setEvidence((prev) => [...prev, ...newUrls].slice(0, 5));
      if (newUrls.length > 0)
        toast.success(`Uploaded ${newUrls.length} photo${newUrls.length > 1 ? "s" : ""}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Photo upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function removePhoto(idx: number) {
    setEvidence((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (contact.trim().length < 3) {
      toast.error("Enter the email or phone used on your order.");
      return;
    }
    if (reason.trim().length < 10) {
      toast.error("Please describe the issue (min 10 characters).");
      return;
    }
    setBusy(true);
    try {
      await submit({
        data: {
          order_id: orderId,
          type,
          reason: reason.trim(),
          customer_contact: contact.trim(),
          evidence,
        },
      });
      toast.success("Request submitted. We'll be in touch shortly.");
      setReason("");
      setEvidence([]);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Submission failed");
    } finally {
      setBusy(false);
    }
  }

  // Blocked (custom-designed / final-sale / delivery pending / window closed).
  if (gate && !gate.eligible) {
    // Nothing to show for undelivered orders — quieter UX.
    if (!eligible) return null;
    return (
      <div className="mt-8 border border-border p-5">
        <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">After-sales</p>
        <h2 className="mt-2 text-lg font-medium">Returns unavailable</h2>
        <p className="mt-2 text-sm text-muted-foreground">{gate.reason}</p>
      </div>
    );
  }

  if (!gate) return null;

  return (
    <div className="mt-8 border border-border p-5">
      <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">After-sales</p>
      <h2 className="mt-2 text-lg font-medium">Return, Exchange or Refund</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Available within {windowLabel(effectiveWindowHours)} of delivery. Our team will contact you
        after review.
      </p>
      <ul className="mt-3 space-y-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
        <li className="flex gap-2">
          <span aria-hidden className="mt-2 h-1 w-1 shrink-0 bg-foreground" />
          <span>
            {formatPolicyReturnText(policies.returns.exchangePolicyText, effectiveWindowHours)}
          </span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden className="mt-2 h-1 w-1 shrink-0 bg-foreground" />
          <span>{policies.returns.finalSaleText}</span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden className="mt-2 h-1 w-1 shrink-0 bg-foreground" />
          <span>Keep original tags and packaging. Add clear photos in your message below.</span>
        </li>
      </ul>

      {existing && existing.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-border pt-4">
          <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Your requests</p>
          {existing.map((r) => (
            <div key={r.id} className="border border-border/60 p-3 text-sm space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="uppercase tracking-[0.1em] text-xs text-muted-foreground">
                    {r.type}
                  </p>
                  <p className="mt-0.5">{r.reason}</p>
                  {r.admin_note && (
                    <p className="mt-1 text-xs text-muted-foreground">Note: {r.admin_note}</p>
                  )}
                </div>
                <span className="whitespace-nowrap border border-border px-2 py-0.5 text-xs uppercase tracking-[0.1em]">
                  {r.status}
                </span>
              </div>
              {Array.isArray(r.evidence) && r.evidence.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1 border-t border-border/40">
                  {r.evidence.map((url: string, i: number) => (
                    <a
                      key={i}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block h-12 w-12 border border-border bg-muted overflow-hidden hover:opacity-80 transition-opacity"
                    >
                      <img
                        src={url}
                        alt={`Evidence ${i + 1}`}
                        className="h-full w-full object-cover"
                      />
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
        <div className="flex gap-2">
          {(["return", "exchange", "refund"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`flex-1 border px-3 py-2.5 min-h-[44px] text-xs uppercase tracking-[0.15em] transition-colors ${
                type === t
                  ? "border-foreground bg-foreground text-background font-medium"
                  : "border-border hover:bg-muted"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <input
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          maxLength={120}
          placeholder="Email or phone used on this order"
          className="w-full border border-border bg-card px-3 py-2.5 min-h-[44px] text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
        />
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={4}
          maxLength={2000}
          placeholder="Tell us what went wrong — item, size, and reason."
          className="w-full border border-border bg-card px-3 py-2.5 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
        />

        {/* Photo evidence upload section */}
        <div className="space-y-2 border border-border p-3.5 bg-muted/20">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Photos of item ({evidence.length}/5)
            </span>
            {evidence.length < 5 && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="flex items-center gap-1.5 border border-border bg-card px-3 py-2 min-h-[38px] text-xs uppercase tracking-[0.1em] hover:bg-muted transition-colors disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <ImagePlus size={13} />
                )}
                <span>Add photos</span>
              </button>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={handleFileSelect}
            className="hidden"
          />
          {evidence.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {evidence.map((url, i) => (
                <div key={i} className="relative h-16 w-16 border border-border bg-card">
                  <img src={url} alt={`Evidence ${i + 1}`} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => removePhoto(i)}
                    className="absolute -right-1.5 -top-1.5 bg-foreground text-background p-1 hover:opacity-80 transition-opacity"
                    aria-label="Remove photo"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={busy || uploading}
          className="btn-elenorm w-full min-h-[48px] disabled:opacity-50"
        >
          {busy ? "Submitting…" : "Submit Request"}
        </button>
      </form>
    </div>
  );
}
