# Phase 40 - Startup recovery and Guardian proposal history

## Nimue closes immediately after updating

Alpha 211 can close before sign-in. Keep local data intact. Update in place through the closed Play track once 212 is available. Open Nimue twice and check that the selected portal and sync destination remain correct. Report any remaining failure with the version and time. Never post a debugging code or personal logs to the issue tracker.

The 211 bundle included an empty server URL. Capacitor rejected it before initializing the local origin. The Android release check now requires bundled HTTPS assets with no server URL key. Test the generated configuration and a cold start separately.

## Follow an investigation

Open [Guardian reviews](/dashboard/guardian/reviews) as a platform administrator. Expand a module to find a prompt for Leo and up to three related proposals in the current view. The list covers the latest 25 proposals or the selected proposal. A combined patch appears under every exact module it touches. Follow the date to inspect the diff. Stale controls require a fresh run. A passing lab result still needs human review and repository tests. Approval alone does not deploy code.

Both Clearwater designs remain drafts. Keep checkout and supplier submission on hold.

## Plan a booking

In your private Leo chat, type “Plan a booking”, “Plan a room” or “Plan an event”. Choose a service to estimate provider time. For a room or event, add setup and cleanup once. The calculator uses minutes and supports a total up to 24 hours. Switching modes keeps your estimates. It never queries a calendar, holds a room, registers a guest or takes payment. Check facility availability separately. The mobile planner is staged for a later build after the 212 startup fix.
