# Invoice System

Every admin order page has a printable / PDF-exportable invoice at
`/admin/orders/:id/invoice`.

## Rendering

- Single-column A4 (210 × 297 mm) React component.
- Uses `@media print` and `@page` rules so browser Print produces a
  paper-perfect page with no dashboard chrome.
- Save-as-PDF is the browser's built-in "Print → Save as PDF" — no
  server-side PDF generation required.

## QR code

- Generated client-side with the `qrcode` npm package as a PNG data URL.
- Encodes `${origin}/order/${order.id}` — the public order-tracking page.
- Data URL survives print and PDF export (no external fetch at render time).
- Rendered at 96×96 CSS pixels; `imageRendering: pixelated` keeps QR modules
  crisp on both screen and paper.

## Layout

```
┌─── Header ────────────────────────────────────────┐
│ Brand block                          Invoice # │
│                                      Order  # │
├─── Bill to / Ship to ────────────────────────────┤
├─── Items table ──────────────────────────────────┤
├─── Totals (right-aligned) ───────────────────────┤
├─── Payment | Notes | QR ─────────────────────────┤
├─── Terms ────────────────────────────────────────┤
└─── Footer ───────────────────────────────────────┘
```

## Extending

- To include a company logo, add `settings.brand.invoice_logo_url` and swap
  the header wordmark for an `<img>`.
- To switch QR target to a custom-domain track URL, set `origin` from
  `settings.seo.canonical_url` (add the field) instead of `window.location`.
- Server-side PDF (headless Chromium) is not required today; keep the
  browser-print flow unless email attachments are added.
