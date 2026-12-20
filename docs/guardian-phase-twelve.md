# Guardian Phase Twelve · From a lead to a decision

[Operator guide](https://www.spacesangels.com/learn) · [Captain’s Log](https://www.spacesangels.com/posts/captains-log-the-second-list) · [Core issues](https://github.com/The-Angel-OS/angels-os/issues)

## Issue intake and proposed pull requests

The signed daily maintenance job requests the first 100 open results from the public Core issues API. It drops PRs and stores only issue number, title, priority, area and update time. Priority labels come first, then the oldest update, then issue number. Unknown priorities follow low. An unsuccessful fetch preserves the last snapshot. After 36 hours, stale intake is excluded from Leo’s private context and draft generation.

Use [Engineering queue](https://www.spacesangels.com/api/guardian/bridge#engineering) as a flagship administrator. Select an issue, optionally select a manually approved patch and download a plain text proposal. A patch must match the pinned Lab revision and its digest. Verify the patch actually addresses the issue and applies to current main. The template includes verification and rollback guidance. It has no GitHub write credential and opens no branch, PR or deployment. Leo’s private operator context receives numbers, priorities and areas only for issue intake.

## Editorial decisions

[UAP research](https://uap.spacesangels.com/api/guardian/research) compares up to 500 eligible summary segments. Novelty is 100 times one minus the nearest cross-video cosine similarity, rounded and capped at 100. The existing transcript, publication, liked-video, source diversity and similarity rules apply first. Novelty is independent of editorial weight and says nothing about factual accuracy.

In [Editorial choices](https://www.spacesangels.com/api/guardian/bridge#editorial), Useful improves a video’s ranking by 0.05. Already covered excludes the video. Reset removes the effect. Private settings apply to the shared UAP shortlist, including comparisons available for future field notes. They leave YouTube likes and existing articles alone.

## Nimue

Build 209 (1.3.9) is a candidate. On the flagship or UAP Home, expand UAP research for questions, scores and timestamp links. The authenticated flagship view lists up to six of the administrator’s recent patch requests and four priority issues. The response excludes diffs and issue titles. The private view bypasses disk cache. Switching portals, changing authentication or backgrounding the app clears private results. Browser review requires a separate signed-in session.

## Verification

Run the tests in [Guardian verification](../.github/workflows/guardian.yml) with the frozen lockfile. A blocked GitHub runner remains unverified. Verify the private endpoints reject guests and check the issue snapshot and UAP scores after a signed daily run. Keep beta database work separate from the production app and database.

## Payload compatibility probe

Core remains on 3.97.0. In a disposable PostgreSQL 18 cluster, version 3.97.0 passed the public visibility, draft isolation, relationship and evidence array checks. With schema push disabled, 4.0.0-beta.15 failed on the first report query because reports_evidence._uuid was missing. This tests a direct switch on an unchanged schema. A supported migration must preserve array identifiers and version history before we can judge compatibility. The draft edit check is still pending.

To reproduce on Windows with PowerShell 7, Node 22 and PostgreSQL binaries, copy [the probe](../tools/payload4-trial) to a fresh scratch directory without spaces outside the repository. From that directory run the following with the paths to an installed Core checkout and PostgreSQL binaries.

```powershell
corepack pnpm@10 install --ignore-scripts
pwsh -NoProfile -File ./trial.ps1 -Core C:\Dev\angels-os -PgBin C:\Dev\tools\pgsql\bin
```

Use a free loopback port 55942. The probe creates a random password and a local synthetic database, then stops the cluster after the check. A failing beta check returns a nonzero exit code. Discard the scratch directory after confirming shutdown. Never point this probe at a live database.
