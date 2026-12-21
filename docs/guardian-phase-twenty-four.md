# Guardian Phase Twenty-Four — Try a different price

Open the portal that owns your Printify connection. In Spaces or Nimue, open your personal Leo direct message. Ask "Compare Printify shipping and margins on my drafts." Select **Try a different price**. Only managers with a verified private conversation can retrieve the numbers.

Choose a draft and one of the US first-item rates. Type a test price. For example, a $10 print and $4 shipping leave $3 at a $17 price. The preview assumes the seller covers shipping and excludes fees, taxes and returns. Use Products → Check supplier for a fuller calculation. Nothing you type into the calculator changes a listing or creates an order.

The check includes up to 20 recent drafts matched against the first supplier page and up to six provider and blueprint combinations. Missing or unverified rates are excluded. Check the connection and worksheet if a draft is missing. Close, hide the screen or change portals to discard the estimate. Messages and Leo replies follow normal chat retention.

## How the card works

A matching question offers a local control. Tapping it requests the current portal's private card. Core checks the signed-in user, portal role, space and sole membership in the Leo DM before reading supplier data. The response is private and uncached. The v1 delivery-price renderer accepts a list of titles, USD amounts in cents and verified rates. It ignores extra fields and rejects unknown card kinds and versions. Each client owns its controls. Model text cannot supply code, links or actions.

Keep src/components/primerCard.ts and PrimerPanel.tsx in sync across both repositories. Test new versions with old clients before enabling additional cards. Square sandbox verification requires separate test credentials. This feature needs no payment access.
