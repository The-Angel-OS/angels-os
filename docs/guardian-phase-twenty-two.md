# Guardian Phase Twenty-Two — What a shirt costs

## Private supplier review

On the intended portal, open Dashboard → Products → Printify → Check supplier. Nimue’s Creator desk links to this section for connected Printify catalogs. The browser may require a separate manager login.

A check reads the latest 20 local Printify drafts and one page of 50 connected supplier products. For larger catalogs try successive supplier pages. The request uses the current host, checks management access and does not accept a tenant override. The review compares shop, product, single variant, SKU when saved, availability, USD currency and saved price. Missing costs and mismatches stop the calculation. A missing item on one page does not establish that it was removed.

Supplier cost is intentionally omitted from public imports. The review retrieves it on demand. Results are private, do not update the products and expire from the view when you leave. Do not share the screen publicly.

## Pricing worksheet

The difference is the saved retail price less the current unit cost. It excludes other expenses. Enter shipping paid by the seller, fixed and percentage processing fees, expected loss from returns, advertising per order and the desired contribution. The calculator finds the lowest whole-cent price that covers these inputs, rounding the percentage fee to cents. It assumes one unit per order and a fee charged on the entered selling price. Account separately for other costs and any different fee base. No price is applied automatically.

## Feedback validation

Managers can open Site Log → Cloudflare & journey playback → Test feedback validation. Three synthetic requests check rejection without consent, acceptance of a valid category and rejection of an invalid category. Preview mode skips the database write. A privacy signal can block the test. This check cannot establish readership, payment, fulfillment or a conversion rate.

## Release boundaries

Review does not authorize supplier orders, charges or publication. Printify remains catalog-only. A controlled payment, settlement, cancellation and refund still need isolated test accounts. No Alpha release is included.
