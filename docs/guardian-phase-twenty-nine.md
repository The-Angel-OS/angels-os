# Guardian Phase Twenty-Nine — What belongs in the book

## Review reminders

Open My Nimue on the dashboard or preview an owned portal in Camera Sync. Confirm the portal, open Journeys & verified videos and expand Legacy upload review. Choose Check older uploads. This is an all-dates review of the active sync entries in your personal space.

A consistent item has one channel, matching media links and no references outside this account, portal and space. It lacks a signed upload marker and newer sync metadata. Consistency alone cannot prove who created a file. Other cases stay held.

Inspect the media IDs against your inventory. Choose Acknowledge for a channel, then confirm. The server checks the IDs again. Refresh if the evidence changed. Each batch handles up to 200 items. Undo reverses a reminder decision. Reopen the home briefing to refresh its count. Conflicts override prior acknowledgments. Inventories above 5,000 items need operator review.

A note changes neither the creator field nor media permissions, publication or suitcase transfer eligibility. The inventory still marks unsigned records for ownership review. No upload is automatically claimed.

## Vehicle names and mileage

Under Manage vehicles, select a vehicle to rename or an empty slot to add one. Save vehicle applies to this account and portal on both clients. There are six slots, including Soul Van and Escape. Keep each slot for one vehicle because a rename also changes previous reports and CSV labels. Unassigned stays available for older trips.

Choose any day of the month, then expand Mileage report. Each row separates odometer miles from estimated GPS miles. Export CSV uses all vehicles. A downloaded file retains its original labels.

## Ask Leo

In your personal Leo conversation, ask “Show my daily briefing for today” or “Show my briefing for yesterday.” Check the date and choose Show my photos. The summary combines eligible photos, receipt sync events, logged drives and playback-checked videos. Receipt events use sync time, not purchase time. Portal videos are listed separately. The private totals stay out of the story preview. Review the stops and linked video before creating a draft.

## Deployment

Apply scripts/journal-profiles.sql after scripts/journal-entries.sql before rolling out Core. The additive tables store only account-scoped names and reversible notes. Older readers can ignore both tables. Deploy Core before enabling newer clients. No historical ownership update is part of this migration.
