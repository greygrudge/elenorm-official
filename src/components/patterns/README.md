# Pattern Components

Shared, composed UI primitives extracted from repeated markup across the
project. Import from the barrel files:

```ts
import { AdminPageHeader, AdminSection, AdminDataTable } from "@/components/patterns/admin";
import {
  PageHero,
  SectionHeader,
  ProductGrid,
  PriceDisplay,
  QuantityStepper,
} from "@/components/patterns/shop";
import { CheckoutStep, OrderSummary, LineItemRow } from "@/components/patterns/checkout";
```

## Rules

- **Design tokens only** — no hardcoded colors, fonts, or radii. Every primitive
  uses the same Tailwind utilities the app already uses.
- **Locked areas untouched** — payment methods logic, RLS helpers,
  auto-generated files, and `src/integrations/supabase/*` are never imported
  from or modified by these primitives.
- **Pure presentation** — patterns don't call server functions or mutate
  state. Consumers pass data and handlers as props.
- **Backward compatible** — existing exported components keep the same public
  API. Patterns are additive.

## When to add a new primitive

If you find yourself copying the same JSX/styles into a third file, extract it
into `patterns/{area}/` and re-export from the `index.ts` barrel.
