# Guardian Phase Twenty-Three — Can we cover delivery?

## One comparison, three views

The Angel OS retrieves the latest 20 Printify drafts for the current portal, matches one connected catalog page and requests US first-item shipping profiles for up to six distinct blueprint and print provider pairs. Repeated items share a lookup within a request. No customer address or order submission is involved. The versioned response separates a short readiness summary from the manager’s detailed worksheet.

* In Dashboard → Products → Printify, select Check supplier. Choose a US rate to fill the shipping field. You can still enter a confirmed quote manually. Review unit cost, shipping, the processing fee, returns, ad cost and target contribution before deciding on a price.
* In your own Leo direct message, ask “Compare Printify shipping and margins on my drafts.” The tool requires an explicit cost question, a private single-member Leo conversation in this portal and active portal manager or platform super administrator access. It reads the first catalog page. The reply contains private commercial information. Keep it in that conversation.
* In Nimue’s connected Creator desk, ask “Can we cover US shipping?” This action fetches counts on request. The private web worksheet opens separately. If you switch portals or leave the screen, the summary clears.

## What the numbers mean

Delivered cost here means unit cost plus one US catalog first-item rate paid by the seller. The difference is the saved retail price minus that amount. A positive difference can still disappear after fees, returns, taxes or ads. The calculation excludes multi-item discounts, destination-specific adjustments and any amount the buyer pays for delivery. Unavailable or conflicting data stays unresolved. A rate is an estimate, never a promise to the customer.

The review reads shipping information using the [Printify catalog API](https://developers.printify.com/). It neither submits an order nor changes a listing.

## Square Sandbox boundary

A platform super administrator running the supplier check can see the result of a read-only sandbox location check. Use separate SQUARE_SANDBOX_ACCESS_TOKEN and SQUARE_SANDBOX_LOCATION_ID runtime secrets from a [Square Sandbox test account](https://developer.squareup.com/docs/devtools/sandbox/overview). Keep the existing SQUARE_ENVIRONMENT unchanged. The check rejects reused production values, prohibits redirects and contacts only the sandbox location endpoint. Missing credentials leave the check unavailable. It cannot charge, refund or settle a payment. The offline rehearsal is separate.

## Before a release

Confirm the intended portal, a sample, actual shipping terms, seller obligations, the final contribution and the handling of cancellations and returns. Review provider reconciliation in an isolated test environment. The connected Printify catalog remains draft-only for checkout. This phase does not authorize live transactions or a Play release.
