INSERT INTO public.version_logs (version, title, release_date, category, author, impact_level, summary, changes, affected_routes, sort_index)
VALUES (
  'v1.8.1',
  'Simpler order amendments + manual courier tracking',
  '2026-09-12',
  'Admin Operations',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Order amendments now work end to end for every staff role, the amendment form is simplified with one-tap reason presets, older orders re-link their items automatically, and staff can attach a Pathao/Steadfast tracking link created manually so customers get a live tracking button and a notification.',
  jsonb_build_object(
    'added', jsonb_build_array(
      'Attach tracking link panel on the admin order page for shipments created directly in Pathao, Steadfast or any other courier portal.',
      'Customer order page now shows a Shipment block with a Track shipment button and the latest courier status.',
      'Reason presets in the amendment form so staff can confirm a phone-approved change in one tap.'
    ),
    'improved', jsonb_build_array(
      'Amendment form simplified: no extra confirmation checkboxes, sensible default reason, totals recalculated live.',
      'Older orders that only stored product snapshots are matched back to live product variants so their items can be edited.',
      'Attaching a shipment can mark the order shipped and notify the customer in one action, with an audit log entry and order timeline event.'
    ),
    'fixed', jsonb_build_array(
      'Order amendment failed with a Forbidden error for every staff account; authorisation is now checked correctly.',
      'Saving an amendment failed because the stock ledger rejected the new amendment and manual-order reasons.'
    )
  ),
  ARRAY['/admin/orders/$id', '/order/$id'],
  1810
);

UPDATE public.orders
SET status = 'pending',
    courier = NULL,
    pathao_tracking_url = NULL,
    pathao_status = NULL,
    pathao_last_synced_at = NULL,
    courier_data = '{}'::jsonb
WHERE id = 'c90346ee-dbed-4a7a-8971-7954d23d5f3f';