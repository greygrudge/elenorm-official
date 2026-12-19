/**
 * Storefront banner for the currently live broadcast campaign.
 *
 * Renders only when an admin has launched a campaign that includes the
 * `storefront_banner` channel. Dismissal is remembered per campaign.
 */
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useQuery, queryOptions } from "@tanstack/react-query";
import { getLiveCampaignBanner } from "@/lib/campaigns.functions";

const KEY = "elenorm_campaign_banner_dismissed";

export const campaignBannerQueryOptions = queryOptions({
  queryKey: ["campaign-banner"],
  queryFn: async () => {
    try {
      return await getLiveCampaignBanner();
    } catch {
      return null;
    }
  },
  staleTime: 60_000,
  gcTime: 10 * 60_000,
});

export function CampaignBanner() {
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(KEY));
    } catch {
      /* storage unavailable */
    }
  }, []);

  const { data } = useQuery({
    ...campaignBannerQueryOptions,
    refetchInterval: 120_000,
  });

  if (!data || dismissed === data.id) return null;

  const cfg = (data.banner_config ?? {}) as {
    text?: string;
    variant?: "solid" | "outline";
    dismissible?: boolean;
  };
  const text = cfg.text?.trim() || data.content_text;
  const solid = cfg.variant !== "outline";

  return (
    <div
      data-campaign-banner=""
      role="region"
      aria-label="Promotion"
      className={
        solid
          ? "relative flex items-center justify-center gap-3 bg-foreground px-4 py-2 text-center text-xs text-background"
          : "relative flex items-center justify-center gap-3 border-b border-border bg-background px-4 py-2 text-center text-xs text-foreground"
      }
    >
      <span className="line-clamp-2">{text}</span>
      {data.cta_url && (
        <a href={data.cta_url} className="whitespace-nowrap underline underline-offset-4">
          {data.cta_label?.trim() || "Shop now"}
        </a>
      )}
      {cfg.dismissible !== false && (
        <button
          type="button"
          aria-label="Dismiss promotion"
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 opacity-70 hover:opacity-100"
          onClick={() => {
            try {
              localStorage.setItem(KEY, data.id);
            } catch {
              /* ignore */
            }
            setDismissed(data.id);
          }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
