# Guardian Phase 35 — A checkout rehearsal

Open Products → Merchant desk → Review checkout. The same one-item breakdown appears in a manager’s private Leo conversation in Nimue. Draft prices stay unchanged.

The desk checks one saved Printify variant, shop, SKU, explicit enabled and available flags, USD price, cost and a matching US catalog shipping profile. It uses the highest first-item rate. The first 50 catalog records and 20 most recent drafts are in scope. A catalog rate does not guarantee service to an address.

With no saved policy the illustration uses a $5 contribution target, 3% plus $0.30 processing and $1 reserve. These are examples. Check your own rates and taxes. The suggestion rounds up to the next price ending in .95 at or above both the draft and the target floor. The preview supports $1 through $500.

## Test safely

A platform administrator can run a Square Sandbox test from the web Products dashboard. The server rechecks the supplier quote and ignores client amounts. Each unchanged quote on the same portal and UTC date reuses its payment and refund keys. A pending refund is unverified. Recheck the same quote on the same UTC date. After a date or quote change, inspect Sandbox first.

The test uses a Square test nonce and no buyer information. It does not exercise public card entry, taxes, address delivery, real settlement or supplier dispatch. The seven local scenarios simulate order handling. Keep products unpublished until those separate checks are resolved.
