# ELENORM Design System (`DESIGN.md`)

> Canonical visual, typographic, motion, and accessibility contract for ELENORM.
> Distilled from `Saint Laurent` (monochrome luxury editorial restraint), `Nike` (photography-first commerce & display hierarchy), and `Vercel` (`1px` hairline structural precision) — adapted strictly to ELENORM's locked brand identity.

## 1. Visual Theme & Non-Negotiable Locks

- **Primary Baseline (`classic` — LOCKED):** Pure black ink (`#000000`), pure white canvas (`#FFFFFF`), neutral grayscale ladder (`#FAFAFA`–`#171717`), **Poppins** typography only, and **`0px` border-radius** across every card, button, input, modal, and badge.
- **No decorative chrome in `classic`:** Zero gradients, zero drop-shadow clutter, zero rounded pills, zero decorative color accents. Color lives exclusively in product photography and minimal semantic status states (destructive error `#B91C1C`).
- **Switchable Presets:** Optional appearance presets (`soft`, `astryx`, `uiverse`) remain isolated behind `[data-theme="<id>"]` and CSS token overrides (`--ap-*`). Changes to `classic` must never break preset overrides.
- **Payment Methods (LOCKED):** Checkout payment configuration and payment business logic are strictly outside visual/UI refactors.

## 2. Color Palette & Semantic Roles (`classic`)

| Token | Value | Role |
| :--- | :--- | :--- |
| `--background` | `#FFFFFF` | Primary storefront & drawer canvas |
| `--foreground` | `#000000` | Primary ink, display headlines, borders on active controls |
| `--primary` | `#000000` | Solid primary CTA fill (`Add to Bag`, `Proceed to Checkout`, `Shop Collection`) |
| `--primary-foreground` | `#FFFFFF` | Text/icons inside solid primary CTAs |
| `--secondary` / `--muted` | `#F4F4F4` | Product packshot tile backdrop & quiet secondary surfaces |
| `--muted-foreground` | `#525252` | Secondary copy, metadata, helper labels (WCAG AA contrast ≥ 7:1 on white) |
| `--border` / `--input` | `#E5E5E5` | `1px` hairline structural dividers, grid rules, resting form borders |
| `--ring` | `#000000` | Keyboard `:focus-visible` indicator |
| `--destructive` | `#B91C1C` | Inline validation errors and irreversible-action confirmations |

## 3. Typography Rules (`Poppins` Only)

- **Loaded Weights:** `400` (regular), `500` (medium), `600` (semibold) with metric-compatible `Poppins Fallback` (`size-adjust: 112%`) to prevent CLS.
- **Hierarchy:**
  - **Hero Display (`h1`):** `clamp(2rem, 4.5vw, 3.5rem)`, weight `600`, tight tracking (`-0.02em`), `text-wrap: balance`, line-height `1.08`.
  - **Section Headings (`h2`):** `1.25rem–1.75rem`, weight `500–600`, `text-wrap: balance`, uppercase only for short editorial eyebrows.
  - **Micro-Labels / Nav / Eyebrows / Buttons:** `11px–12px`, weight `500`, uppercase, `letter-spacing: 0.12em–0.18em`.
  - **Body Copy:** `14px–16px`, weight `400`, line-height `1.55–1.65`, plain active voice.
- **Numerical Discipline:** Apply `font-variant-numeric: tabular-nums` (`tabular-nums`) to **every** price (`৳`), compare-at price, discount, quantity stepper, subtotal, shipping rate, and badge count.
- **Punctuation:** Use typographic ellipsis `…` (never ASCII `...`) for loading labels (`Loading…`, `Saving…`) and input placeholders.

## 4. Layout & Composition Principles

- **Photography-First Commerce:** Product imagery leads with zero caption clutter underneath editorial heroes and lookbook frames. Product tiles sit on uniform `#F4F4F4` aspect-locked frames with `0px` radius.
- **Equal Content Edges:** Every section aligns left and right edges to the same container grid (`max-w-[1440px]` / balanced horizontal padding across `1440`, `1024`, `768`, `390`).
- **One Calm Screen per Section:** The homepage hero fits cleanly inside the initial viewport (`1440×900` and `390×844`) with one clear headline, brief supporting line, and primary verb+object CTA.
- **No Nested Cards-in-Cards:** Separate content groups with whitespace and single `1px` hairline rules (`border-t` / `border-b` on `#E5E5E5`), never boxes nested inside bordered boxes.
- **Zero Horizontal Overflow:** `document.documentElement.scrollWidth <= window.innerWidth` at `1440×900`, `1024×768`, `768×1024`, and `390×844`.

## 5. Component Specifications

- **Primary Button:** Solid `--primary` fill, `--primary-foreground` text, `0px` radius, min height `44px` on touch surfaces, crisp uppercase label (verb + object, e.g. `Add to Bag`, `Proceed to Checkout`).
- **Secondary / Outline Button:** `1px solid --foreground`, transparent/white fill, sharp `0px` corners, inverts or dims cleanly on hover.
- **Product Card:** Frameless editorial tile by default (`minimal`), clipped portrait image frame, subtle wishlist toggle top-right (`aria-label` required), uppercase title, `tabular-nums` price, optional minimal size bar. Zero outer box clutter.
- **Slide-Over Cart Drawer & Sheets:** Docked flush right, `0px` radius, `1px` hairline item dividers, slim `2px` solid-black free-delivery bar, `overscroll-behavior: contain` to trap background scroll.
- **Form Fields:** Sharp `0px` rectangle or bottom hairline, explicit clickable `<label htmlFor>`, `spellCheck={false}` on email/codes/tracking IDs, inline error text, high-contrast `:focus-visible` ring.

## 6. Motion & Micro-Interactions

- **Compositor-Only Rule:** Never use `transition-all` / `transition: all`. Always declare explicit properties (`transform`, `opacity`, `background-color`, `border-color`, `color`, `width`).
- **Hover Micro-Motion:** Product photo scales `1.02–1.03` smoothly inside its clipped container (`duration-300 ease-out`); linked cards may lift at most `2px`; buttons press subtly (`active:scale-[0.985]`).
- **Reduced Motion:** Under `@media (prefers-reduced-motion: reduce)`, decorative animations and reveal transforms are disabled or collapsed to `0–1ms`.

## 7. Accessibility & Interaction Contract (`web-design-guidelines`)

- **Keyboard Focus Visibility:** Never leave `outline-none` without a paired visible `:focus-visible` ring (`focus-visible:ring-2 focus-visible:ring-foreground` or explicit `outline: 2px solid var(--ring)`). Suppress rings only on mouse click (`:focus:not(:focus-visible)`).
- **Semantics:** Native `<button>` for actions (including modal backdrops if clickable), `<a>`/`<Link>` for navigation, `aria-label` on all icon-only buttons, `aria-hidden="true"` on decorative icons, `aria-live="polite"` on live status announcements.
- **Touch Hygiene:** `touch-action: manipulation` on all interactive elements to eliminate mobile tap delay; `env(safe-area-inset-bottom)` on sticky mobile purchase bars.
