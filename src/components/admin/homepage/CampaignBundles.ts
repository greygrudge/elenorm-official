import type { HomepageBlockType, HomepageBlockConfig } from "@/lib/homepage-blocks.functions";
import { DEFAULT_POLICIES, formatPolicyReturnText } from "@/lib/policies";

export interface CampaignBundleBlock {
  type: HomepageBlockType;
  config: HomepageBlockConfig;
  relativeStartsOffsetHours?: number;
  relativeEndsOffsetHours?: number;
}

export interface CampaignBundle {
  id: string;
  name: string;
  tagline: string;
  description: string;
  sectionCount: number;
  badge?: string;
  blocks: CampaignBundleBlock[];
}

export const CAMPAIGN_BUNDLES: CampaignBundle[] = [
  {
    id: "new-drop",
    name: "New Drop Release",
    tagline: "High-impact seasonal drop launch",
    description:
      "Orchestrates a bold hero statement, active countdown clock, and a 4-column new arrivals showcase.",
    sectionCount: 3,
    badge: "Most Popular",
    blocks: [
      {
        type: "hero",
        config: {
          eyebrow: "SEASONAL DROP",
          title: "THE MONOCHROME SERIES",
          body: "Precision-tailored minimalist essentials crafted in 280 GSM heavyweight combed cotton.",
          cta: { kind: "shop", label: "EXPLORE THE DROP", href: "/shop" },
          style: { background: "inverted", align: "center", heading_size: "lg" },
        },
      },
      {
        type: "countdown",
        config: {
          eyebrow: "LIMITED AVAILABILITY",
          title: "DROP RESERVATION WINDOW",
          body: "Orders placed during the drop window receive complimentary priority courier dispatch.",
          countdown_to: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          cta: { kind: "shop", label: "CLAIM PIECES", href: "/shop" },
          style: { background: "muted", align: "center" },
        },
      },
      {
        type: "new",
        config: {
          eyebrow: "LATEST CUTS",
          title: "NEW ARRIVALS",
          source: { kind: "newest", limit: 8 },
          columns: 4,
          cta: { kind: "shop", label: "VIEW ALL", href: "/shop" },
          style: { background: "default", align: "left" },
        },
      },
    ],
  },
  {
    id: "social-proof",
    name: "Social Proof & Trust Stack",
    tagline: "Conversion accelerator for hesitant buyers",
    description:
      "Pairs verifiable trust assurances with authentic customer feedback and an expandable FAQ.",
    sectionCount: 3,
    blocks: [
      {
        type: "trust_badges",
        config: {
          eyebrow: "THE ELENORM STANDARD",
          title: "UNCOMPROMISING LUXURY",
          style: { background: "default", align: "center" },
        },
      },
      {
        type: "testimonial",
        config: {
          eyebrow: "VERIFIED PATRONS",
          quote:
            "The fabric weight, neckline resilience, and drape surpass any streetwear label in Dhaka. Truly international caliber.",
          author: "Rahim Chowdhury",
          author_role: "Architect & Collector, Dhaka",
          style: { background: "muted", align: "center" },
        },
      },
      {
        type: "faq",
        config: {
          eyebrow: "CLARITY & ASSURANCE",
          title: "FREQUENTLY ASKED QUESTIONS",
          items: [
            {
              title: "What are the standard delivery timelines?",
              body: `Orders inside Dhaka take ${DEFAULT_POLICIES.delivery.dhaka.etaText}. Nationwide delivery outside Dhaka takes ${DEFAULT_POLICIES.delivery.outside.etaText} via Pathao and Steadfast Express.`,
            },
            {
              title: "What is your return & exchange policy?",
              body: `${formatPolicyReturnText(DEFAULT_POLICIES.returns.exchangePolicyText, DEFAULT_POLICIES.returns.windowHours)} ${DEFAULT_POLICIES.returns.finalSaleText}`,
            },
            {
              title: "How should I care for the 280 GSM heavyweight cotton?",
              body: "Machine wash cold inside-out with like colors. Air dry flat in the shade to preserve garment shape and deep black dye intensity.",
            },
          ],
          style: { background: "default", align: "center" },
        },
      },
    ],
  },
  {
    id: "flash-sale",
    name: "Seasonal Flash Sale",
    tagline: "Urgency-driven clearance or weekend surge",
    description:
      "Deploys a top notification bar, countdown deadline, and an auto-curated on-sale product rail.",
    sectionCount: 3,
    badge: "High Urgency",
    blocks: [
      {
        type: "announcement",
        config: {
          body: "FLASH ARCHIVE SALE: COMPLIMENTARY EXPRESS NATIONWIDE SHIPPING ON ALL ORDERS THIS WEEKEND.",
          cta: { kind: "shop", label: "SHOP ARCHIVE", href: "/shop" },
          style: { background: "inverted" },
        },
      },
      {
        type: "countdown",
        config: {
          eyebrow: "LIMITED RUN",
          title: "SEASONAL ARCHIVE CLOSES IN",
          body: "Prices revert automatically to full MSRP when the countdown expires.",
          countdown_to: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
          cta: { kind: "shop", label: "SHOP THE SALE", href: "/shop" },
          style: { background: "default", align: "center" },
        },
      },
      {
        type: "flashsale",
        config: {
          eyebrow: "DISCOUNTED CUTS",
          title: "SALE HIGHLIGHTS",
          source: { kind: "on_sale", limit: 8 },
          columns: 4,
          cta: { kind: "shop", label: "VIEW ALL SALE ITEMS", href: "/shop" },
          style: { background: "muted", align: "left" },
        },
      },
    ],
  },
  {
    id: "editorial-story",
    name: "Editorial Brand Storytelling",
    tagline: "Luxury brand immersion & narrative",
    description:
      "Elevates brand perception with a 50/50 split visual feature, key brand metrics, and VIP newsletter capture.",
    sectionCount: 3,
    blocks: [
      {
        type: "split",
        config: {
          eyebrow: "DESIGN PHILOSOPHY",
          title: "PROPORTION, WEIGHT & DISCIPLINE",
          body: "We reject the churn of fast-fashion cycles. Each silhouette undergoes months of sample fittings to achieve the definitive drop shoulder and neckline balance.",
          cta: { kind: "shop", label: "READ OUR STORY", href: "/about" },
          style: { background: "default", align: "left" },
        },
      },
      {
        type: "stats",
        config: {
          eyebrow: "BY THE NUMBERS",
          title: "UNAPOLOGETIC CRAFTSMANSHIP",
          items: [
            { value: "280 GSM", title: "Heavyweight Combed Cotton" },
            { value: "10,000+", title: "Wardrobes Elevated" },
            { value: "100%", title: "Bangladeshi Craftsmanship" },
          ],
          style: { background: "inverted", align: "center" },
        },
      },
      {
        type: "newsletter",
        config: {
          eyebrow: "PRIVATE ACCESS",
          title: "JOIN THE MONOCHROME SOCIETY",
          body: "Subscribe to receive private preview links 24 hours prior to public drop dates.",
          style: { background: "muted", align: "center" },
        },
      },
    ],
  },
];
