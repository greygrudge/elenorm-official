# Controlled Order Amendments

## What will be built

- Add an **Amend order** flow to each Admin order page.
- Allow authorized staff to add or remove products, change variants and quantities, override unit prices, and adjust delivery fees or discounts.
- Require staff to confirm they contacted the customer and provide a clear amendment reason before saving.
- Show the recalculated subtotal and total before confirmation.
- Prevent amendments to cancelled, delivered, or refunded orders.

## Safety and customer experience

- Reconcile inventory through the existing stock ledger; never edit stock directly.
- Reject unavailable inventory unless staff explicitly permits a backorder.
- Preserve product, price, and variant snapshots so invoices and packing slips update immediately and remain historically accurate.
- Record before/after values, the reason, confirmation, and acting staff member in the existing admin audit log.
- Add an order timeline event and send an **in-app-only** notification to signed-in customers. Guest orders retain the audit/timeline record but cannot receive account notifications.
- Ensure failed multi-step changes compensate stock and restore the previous order state.

## Admin experience

- Use the existing product/variant search for adding lines.
- Provide accessible quantity and price controls, remove actions, stock indicators, validation, loading, error, and empty states.
- Display customer-notification eligibility before saving.
- Refresh the order detail, invoice, packing slip, totals, and item count from the saved result.

## Technical details

- Add a validated, authenticated order-amendment server function protected by the existing `orders:write` capability.
- Add a server-only amendment service for variant snapshots, stock deltas, compensation, total calculation, timeline insertion, in-app notification, and audit logging.
- Extend stock-ledger accounting to include amendment movements so cancellation and reinstatement remain correct.
- Reuse the existing manual-order variant search rather than duplicate product loading.
- Add a release entry to the System Version Log and verify the admin flow in a signed-in browser session, including mobile layout and an unchanged-order validation case.
