# Guardian Phase Fifteen · The two shirts

Clearwater Cruisin uses the portal for shopping, Square for planned checkout and an API store for Printify. The old Pop-Up link is removed. Both Escape Crew and Soul Van at Sunset remain unpublished. The API shop uses manual approval.

## Verify the catalog

1. In Printify, choose Clearwater Cruisin - Angel OS. Under Connections use only shops.read and products.read. Keep the token out of source control and logs.
2. In Clearwater’s Products dashboard expand Connect Printify API Token. Enter the API store ID explicitly. Check the connected name before preview.
3. Preview both designs and check size, color, price and availability. Gross is retail less print cost before fees, shipping or tax. Missing cost means unknown. Import one variant at a time as a draft. Check public /shop separately.
4. In Nimue’s Studio check the current portal and catalog mode. Counts include all products and orders in that portal.

## Launch criteria

Keep PRINTIFY_ORDER_SHOP_ID unset. The supplier dispatch check and the checkout block are independent. Changing the environment alone will not enable checkout. Verify Square seller identity, payouts, tax handling, supplier billing and a fresh shipping quote before a separate reviewed checkout release. Never put a live transaction through for verification without approval.

Test orders must preserve the paid product and quantity even if a cart changes. A supplier receipt leaves a line pending. A signed event must match the tenant and supplier order before advancing a Printify line. Do not retry a recorded supplier order automatically. Confirm webhook registration, signatures, tracking and delivery with fixtures and a controlled trial before launch.

Run the Guardian workflow including tests/unit/phaseFifteen.test.ts. The tests use simulated supplier replies.
