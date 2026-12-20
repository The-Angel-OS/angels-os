# Phase Thirteen • Independent creators

## First visit

Open [Memberships](https://www.spacesangels.com/dashboard/memberships) on the intended portal. An absent menu inherits five hidden supporter templates from the Clearwater pattern. Free, Founding Dollar, Crew and Navigator start at $0, $1, $10 and $25 monthly. Pilgrim Annual starts at $100 per year. These are USD examples for a creator’s supporters. Portal hosting plans are separate. Activate only terms you intend to offer. A saved empty list stays empty. Hiding a plan leaves current renewals in place.

Platform super administrators can explicitly change the seller for new paid memberships under Memberships. This choice does not migrate existing subscribers or alter shop and booking routes. Independent mode blocks checkout until the portal connects Square.

Managers see the membership route and available Square readiness indicators. Only platform super administrators see platform deposit checks. Older grants may lack bank and payout read permissions. Use Square’s own dashboard when an indicator is unavailable. A verified bank status does not establish that a particular payment settled.

## Ownership

First-party membership charges use platform credentials. Independent memberships require the portal’s Square connection. Direct checkout checks the environment and seller location, then records their IDs. Confirmation checks that binding again. Changing accounts during a pending payment requires reconciliation. Square recurring checkout does not support application fees. Never infer fee income from a tier price.

For the shop, keep externally hosted Spreadshop products at their supplier checkout. A local cart must contain products from one portal. Configure Printful or Printify products in the supplier catalog and import from the fulfillment panel. New imports are drafts. Review existing products before refreshing them, as a sync can update prices. Verify a physical sample, tax responsibilities, returns, shipping and actual payout before enabling live automation.

## Supervised maintenance

Open [the private briefing](https://www.spacesangels.com/api/guardian/bridge#covers) for published flagship posts missing share images. The list is limited to twelve examples with a total count. Look for a relevant licensed image in Media first. A missing share image can coexist with a hero image.

In Engineering, select an approved, passing review and export it. Save the JSON outside a clean checkout. Inspect its digest against the private review and read the diff. Only use files obtained from your authenticated briefing. A self-contained digest checks integrity, not authorship.

```sh
node tools/review-guardian.mjs ../guardian-review.json
```

The dry run verifies the pinned revision, allowed paths, file blobs and applicability. In a dedicated guardian/ branch, append --apply to edit the working tree. Review git diff, run the Guardian workflow tests and open a PR. No GitHub write token is given to Leo. A stale source requires a new review.

## Release checks

Test public and hidden tiers, two tenants, seller changes, mixed carts and supplier links. Confirm a normal checkout, renewal, cancellation, duplicate webhook and settlement separately in the appropriate provider environment before claiming live readiness. Nimue 209 adds issue links and empty states. For the database probe, follow [the isolation procedure](guardian-phase-twelve.md).

## Payload 4 rehearsal

The Phase Twelve direct-switch probe remains the negative control. To run the successful variant, copy tools/payload4-trial to a fresh scratch directory as described there. In the scratch copy only, copy converted.mjs over trial.mjs before running trial.ps1. We ran this on PostgreSQL 18 with 3.97.0 and 4.0.0-beta.15.

The disposable fixture has one leaf array. Preserve its logical IDs in _uuid, introduce physical integer keys and add the author relation tables for the fixture collections and version history. The editor explicitly requests privileged draft access while guest reads still enforce access rules. Both runs verify the public relationship and evidence. The converted run verifies a draft edit, prior version and row IDs.

Never run fixture SQL on Core. A real migration needs the adapter’s full row-ids migration from the previous schema snapshot, a permissions review and a separate rehearsal with nested, localized and versioned relationships. Production remains on 3.97.0.
