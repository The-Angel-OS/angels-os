# Guardian Phase Thirty-Four — What stays in the shop?

## Set the target

Open Dashboard → Products → Open merchant desk. Portal managers can save a target contribution in USD, fixed processing fee, processing percentage and a per-order reserve for other costs. Enter a percentage like 3.00 for three percent. No amounts are assumed. Saving changes the portal’s estimates only. Refresh if another manager has changed the policy.

The calculator considers one unit per order with the seller covering the highest listed US catalog shipping rate. The minimum is the lowest cent that meets the target after the percentage fee rounds to cents. Actual taxes, returns and other costs require your own estimates. Verify rates for the customer’s destination before launch.

## Talk to Leo

In a private Leo conversation on Core or Nimue, try “Show merchant desk”. Load the desk and use your portal’s IDs. “Preview product 42 at $24.95” compares a price without editing the product. The desk checks up to 20 recent Printify drafts against the first catalog page. Missing variants, costs or delivery rates require review.

“Set category 3 to media” or “Label media 17 with category 3” previews the matching record. Check the portal and name before confirming. These controls do not order, charge or publish anything.

## Inspect your story

Ask for a daily briefing, select photos and open the story editor. Tap a thumbnail for a larger view, step through the sequence or choose Move to front. Check your title and introduction. Changes stay local until you create a draft.

## Verification

Apply scripts/merchant-policy.sql before Core. Run the seven offline commerce checks on the Products dashboard. They simulate callbacks, delivery, cancellation and refunds.

For a separate Square provider test, supply SQUARE_SANDBOX_ACCESS_TOKEN and SQUARE_SANDBOX_LOCATION_ID only in a protected environment. Run node node_modules/payload/bin.js run scripts/square-rehearsal.mts with a unique 8–32 character run ID. The script uses a $25 USD test payment and a matching full test refund. Reuse the same ID on retries. Only a completed refund with matching identifiers and amount passes. Supplier events remain simulated. Keep live payments, supplier orders and Alpha releases on hold.

### Verification on December 22, 2026

Square Sandbox completed one $25.00 USD test payment and one matching full refund. The initial refund response was pending. A read-only follow-up verified both final statuses, the payment link, location, amount and currency. Seven local checkout and fulfillment scenarios passed. This exercise covered the Square API directly. Browser checkout, live settlement and supplier fulfillment remain unverified.
