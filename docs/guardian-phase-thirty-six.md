# Guardian 36 — Reviewing a proposed price

Ask Leo “Propose draft prices” in your private conversation or open Products → Merchant desk. Expand a quote and inspect the fee assumptions before approving. Approval records the latest review for that portal and product. It never changes a listing, publishes a draft or authorizes dispatch. Refresh after changing the variant, costs or policy.

Buyer preview is a private rehearsal for unpublished items. Select a public sample destination to request standard US shipping. The quote changes estimated contribution, while the buyer total includes shipping. If the provider rejects the quote, the catalog estimate remains labeled and the destination rate is unknown. Only web platform administrators can use the Square Sandbox test. No buyer contact information is requested.

The merchant desk checks 90 days of local Printify lines for missing references, cross-order conflicts and missing shipment tracking. This is a local audit. Remote order reconciliation requires separate access.

Site Log splits opt-in product views, cart additions and checkout starts by Direct and Street Sign over seven UTC dates. Rates count events, not unique visitors. Repeated starts can exceed views. These figures do not establish sales.

On Nimue, Browse and story pages link to the active portal shop and My orders. Order details and tracking open on the portal and may require sign-in.

## Deployment

Apply scripts/price-reviews.sql before deploying. This adds an empty review table. Keep Printify dispatch, live payment tests and Alpha releases on hold.

## Optional order comparison

Platform administrators can compare recent local lines against the connected shop’s first 50 Printify orders. The dashboard displays aggregate counts only. A reference outside the returned page is not proof of a missing order. Review conflicts manually. No corrections or shipments are sent.

Use Replace read-only Printify token on the supplier card to verify a replacement before saving. The shop ID is fixed during replacement. Personal tokens can cover other shops on the same Printify account. Obtain account approval first and use only the required read permissions.
