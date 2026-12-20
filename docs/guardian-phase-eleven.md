# Phase Eleven • Engineering and editorial handoff

[Operator guide](https://www.spacesangels.com/learn) · [Captain’s Log](https://www.spacesangels.com/posts/captains-log-the-empty-evidence-sleeve) · [PR 145](https://github.com/The-Angel-OS/angels-os/pull/145)

## Runtime

Core uses [Payload 3.97.0](https://github.com/payloadcms/payload/releases/tag/v3.97.0) across the direct Payload packages, with React and React DOM 19.2.9, Next.js 16.4.6 and PostgreSQL. Keep the v4 beta on a separate test database until the migration and plugins have been checked. Build the frozen lockfile with pnpm 10 and Node 22. Run the checks in [Guardian verification](../.github/workflows/guardian.yml) without production secrets or migrations. GitHub accepted the workflow but the initial hosted job could not start. A missing run is an outstanding check.

Railway serves Core. New Works assets prefer R2 and use a deterministic key with a conditional write. Existing uploads and legacy readers remain compatible. A failed R2 write never silently switches providers. Check the storage row in Dashboard → AI Costs. Before retiring the old store, inventory references outside Media, including published manifests and external embeds. Do not purge objects based on an absent Media row.

## Channels

A portal manager can hide optional applet tabs in a single channel. The Space determines which tabs are available. Chat stays on. The choice is a display preference and grants no access. Other widget entries and pinned messages have separate data. Verify with two sibling channels, a reload and a non-manager account.

## Engineering

Open the [private queue](https://www.spacesangels.com/api/guardian/bridge#engineering). The queue reads the existing review ledger, prioritizing undecided work and showing up to 50 entries. A private Leo DM can include up to six of that administrator’s requests. A failed test needs repair. An older source revision needs a new test. Inspect the diff before making a decision. Approval leaves code application, merge and release to the operator.

## Haunted Moon

Each daily maintenance run checks for a fresh UTC field note. The scheduler claims the dated dispatch, verifies the Haunted Moon domain and creates a draft in Posts. It uses public clips and a fictional scene template, without private notes or model calls. Missing or stale sources produce no draft. The previous manual form remains available for unfilled slots. Existing posts are never overwritten. A failed claim can be retried after ten minutes. Open the source links, check attribution and edit the scene before publishing.
