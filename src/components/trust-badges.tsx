/**
 * Row of trust-signal icons (secure payment, easy returns) shown at checkout and product page.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/trust-badges";
 */
import { useQuery, queryOptions } from "@tanstack/react-query";
import {
  Award,
  BadgeCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  Gift,
  Globe,
  Headphones,
  Heart,
  Leaf,
  Lock,
  type LucideIcon,
  Mail,
  MapPin,
  MessageCircle,
  Package,
  PackageCheck,
  Phone,
  Recycle,
  RefreshCcw,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  ThumbsUp,
  Timer,
  Truck,
  Undo2,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import { listTrustBadges, type TrustBadgeLocation } from "@/lib/trust-badges.functions";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

export const trustBadgesQueryOptions = (location: TrustBadgeLocation) =>
  queryOptions({
    queryKey: ["trust-badges", location],
    queryFn: () => listTrustBadges({ data: { location } }),
    // Rarely edited; admin invalidates ["trust-badges"] on save.
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
  });

const TRUST_ICON_MAP: Record<string, LucideIcon> = {
  ShieldCheck,
  Award,
  BadgeCheck,
  CheckCircle2,
  Truck,
  Package,
  PackageCheck,
  CreditCard,
  Wallet,
  Lock,
  Sparkles,
  Star,
  Heart,
  Gift,
  RefreshCcw,
  Undo2,
  Phone,
  MessageCircle,
  Mail,
  Headphones,
  Clock,
  Timer,
  MapPin,
  Globe,
  Leaf,
  Recycle,
  Zap,
  ThumbsUp,
  Users,
  Store,
};

// Curated icon set — must stay in sync with the admin picker.
export const TRUST_ICONS: string[] = Object.keys(TRUST_ICON_MAP);

function resolveIcon(name: string): LucideIcon {
  return TRUST_ICON_MAP[name] ?? ShieldCheck;
}

export function TrustBadges({
  location,
  className = "",
}: {
  location: TrustBadgeLocation;
  className?: string;
}) {
  const flag = useFeatureFlag("trust_badges");
  const q = useQuery(trustBadgesQueryOptions(location));
  const badges = q.data ?? [];
  if (!flag.enabled || badges.length === 0) return null;

  return (
    <section
      className={`uiverse-pattern-band relative isolate overflow-hidden border-y border-border bg-muted ${className}`}
      aria-label="Store guarantees"
    >
      <ul className="mx-auto grid w-full max-w-7xl grid-cols-2 gap-4 px-4 py-8 sm:px-6 md:grid-cols-3 md:gap-6 lg:grid-cols-6">
        {badges.map((b) => {
          const Icon = resolveIcon(b.icon_name);
          const inner = (
            <>
              <Icon size={22} strokeWidth={1.5} className="shrink-0 text-foreground" aria-hidden />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-foreground">
                  {b.title}
                </p>
                {b.description && (
                  <p className="mt-1 text-xs leading-snug text-muted-foreground line-clamp-2">
                    {b.description}
                  </p>
                )}
              </div>
            </>
          );
          const cls = b.link_url
            ? "flex min-h-[44px] items-start gap-3 border border-transparent p-2.5 transition-all duration-200 hover:border-border/80 hover:bg-background/60 sm:min-h-0"
            : "flex items-start gap-3 border border-transparent p-2.5 transition-all duration-200 hover:border-border/60 hover:bg-background/40";
          return (
            <li key={b.id}>
              {b.link_url ? (
                <a
                  href={b.link_url}
                  className={cls}
                  target={b.link_url.startsWith("http") ? "_blank" : undefined}
                  rel="noopener noreferrer"
                >
                  {inner}
                </a>
              ) : (
                <div className={cls}>{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export { resolveIcon as resolveTrustIcon };
