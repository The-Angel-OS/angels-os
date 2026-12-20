## Combined review

For two to five distinct supported edits, run each fixture separately and replay the edited snapshots together in QuickJS. The shared publication must retain the expected origin, canonical URL, video ID, channel and routing tier. A passing review grants no write or deployment authority. See [Phase Ten](../../docs/guardian-phase-ten.md).

# Guardian Lab

Signed-in super administrators can ask Leo to call `guardian_review`. Core checks the session and the current user record. A separate signed gateway forwards test requests to the private Cloudflare Worker over a service binding. Only Core and the gateway need the shared GUARDIAN_REVIEW_KEY secret. Keep it out of chat, the guest runtime and Git.

## Phase Nine combined review

A super administrator can ask Leo for a `bundle` with two to five edits. Supply one exact path, before and after per file. The gateway still receives a single permitted edit per call. Every file must pass on the same revision. The review lists the files, the combined diff and one digest. Download and test the resulting patch in a pinned checkout before promotion. The lab does not simulate interactions between modules. See [the runbook](../../docs/guardian-phase-nine.md).

## Phase Eight review

Inspect the exact daily Shorts diff, revision, digest and check time in the [private briefing](https://www.spacesangels.com/api/guardian/bridge). Opening human review runs the test again. Compare revisions and test the target URL before promotion. No patch is automatically applied. See the [operator notes](../../docs/guardian-phase-eight.md).

## Daily editorial checks

See [Guardian Phase Seven](../../docs/guardian-phase-seven.md) for field note freshness, source visibility and the operator's fiction prompt. Public titles are untrusted source data. Only reviewed changes should progress from the Lab.

## UAP investigations

The daily service refreshes the [UAP research desk](../../docs/guardian-phase-six.md) independently of patch review. Check its displayed feed date separately from Lab health. Refresh failures leave the last snapshot in place.

## Channel reference checks

The daily job also runs the [channel reference audit](../../docs/channels-as-places.md). Its totals are visible in the briefing. The audit leaves the source records untouched.

## Operator dashboard

See the [Phase Four guide](../../docs/guardian-phase-four.md) for the private briefing, the captain action, personal DM memory, retry diagnostics and fixed Shorts proposal. All approval and repository boundaries below still apply.

## Daily briefing

Ask Leo for a Guardian briefing on src/utilities/worksCanonical.ts. The briefing returns the latest checks across all five modules and up to ten recent decisions for the selected file. It excludes raw diffs. A repeated exact patch against the same revision returns the existing review when found. Review records are evidence of decisions, never proof of deployment.

The existing daily SEO job saves the latest private engineering report after its SEO report. POST /api/guardian/maintenance with the operator monitoring credential runs the same fixed engineering probes on demand. Each module must pass a harmless edit and catch a deliberate regression. Missing evidence, a changed pin or a report older than 36 hours requires follow-up. These checks cover pinned code only. They do not test live customer data, publish content or authorize repairs.

## Try it

Ask Leo to read `src/utilities/leoRouting.ts` and propose replacing `input.length > 1100` with `input.length > 1150` using Guardian Lab. Request a test result and review link. This example creates a pending proposal. Use the test action alone for a dry run.

- `source` reads a pinned public GitHub revision and checks the TypeScript file digest. The approved files cover editorial origin, Leo routing, Works indexing, YouTube ID extraction and Nimue channel selection. The portalDirectory.ts test snapshot includes only the reserved-channel list and isSyncChannel. It cannot run database or ownership code.
- `snapshot` returns the corresponding JavaScript used for isolated tests.
- `test` runs a unique literal replacement in JavaScript. Keep all edits free of credentials and personal data.
- `propose` requires one single-line edit shared by the two versions. Core builds a unified diff, runs the JavaScript checks and saves a review record with the revision, result, requester and patch digest.

Open the [review queue](https://www.spacesangels.com/api/guardian/reviews) on the flagship with a super administrator session. Inspect the source, diff and test outcome. Only a passing result is eligible for approval. Each decision is recorded once. Approval leaves the repository and deployment untouched. Leo has no approval tool or repository write credentials.

Download the patch and verify its SHA-256 against the review record. Check the base revision and inspect differences from the current target branch. Use git apply --check on a clean worktree. Run normal build, type and regression checks on the actual TypeScript before merging. QuickJS exercises only the fixed JavaScript cases.

## Operations

Use the restricted monitoring credential with GET /api/guardian/lab-health for fixed probes. These check a passing edit, a regression and GitHub patch generation without saving a proposal. Never expose the credential to a model. Unsigned, malformed and expired gateway requests return 404. A signature is valid for 30 seconds. Replaying a test cannot record a review.

When refreshing the pin, update src/services/guardianSnapshot.json together with sources.json, verify both digests in guardianSource.ts against the raw Git blobs and update the fixed probes. Deploy the lab and Core in a coordinated window. Mismatched revisions fail closed. The gateway uses gateway.json as its Wrangler configuration. Preserve the private binding and keep the monitoring route restricted. Application rollback retains review history.

## Direct operator checks


Use the approved machine and the Node version supported by Wrangler. From tools/guardian-lab install with npm ci. The operator owns the Cloudflare login. Do not share the profile or tokens with the model.

1. Run `node review.mjs list` to see the pinned JavaScript and source revision. Give Leo just the relevant function and ask for one JSON edit using example.json as the schema.
2. Inspect the proposal for unintended data. Save only the path, unique before string and replacement after string. Never put credentials, user data or unrelated source into the proposal.
3. Run `node review.mjs example.json` for a harmless demonstration or use the inspected proposal path. The operator tool contacts the private Worker through an authenticated remote service binding. The edit must match exactly once. Total edit size is limited to 4,096 characters. The server chooses the base source.
4. Review the result. A passing result covers only the fixed cases for that function. The JS is compiled from TS and a reviewer using this CLI must still translate the proposal into a source patch, review the diff, and run normal repository checks. No deployment or merge happens here.

## Maintenance

Run `node snapshot.mjs` from this folder to regenerate engine.wasm and refresh sources.json from the explicit Git revision in snapshot.mjs. The source files must be clean. Inspect the diff and run `node test.mjs` using the fixed trusted cases. Changing the source snapshot can require updating the edit anchors in probe.mjs. Deploy with `npx wrangler deploy` after approval. Verify with `node test.mjs --remote-binding`. Never deploy probe.json. It is local test configuration.

The default worker creates a fresh QuickJS context for every request and drops it in a finally block. A guest has no injected network, file, process or credential APIs. The guest uses a 2 MiB heap limit, a 128 KiB stack bound and an instruction interrupt. These are additional safeguards inside the Worker, not a guarantee against interpreter defects. The surrounding Worker has no data bindings. The Lab class retains the namespace from the earlier container experiment.

The alternative container.json and worker.mjs are an undeployed Linux design for a paid account. The simulated test in smoke.mjs does not prove Linux execution. Do not switch the live Worker to the experimental configuration without verifying account entitlement, cost limits and the different request format. Keep the service binding private.
