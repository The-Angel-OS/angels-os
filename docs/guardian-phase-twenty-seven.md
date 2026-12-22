# Guardian Phase Twenty-Seven — Journey log

## Record mileage

Open Dashboard → My Nimue on the portal you own, Camera Sync in Nimue, or a private Leo conversation on the same portal. Ask "Show my mileage for today" or "Show my journeys for yesterday" and open the day's photo card. Select **Journeys & verified videos**.

1. Check the portal and local calendar date. Use a short label such as "Escape · morning drive".
2. Enter the starting and ending odometer readings in miles, with up to one decimal place. Check the difference and choose **Record journey**. Entries must be positive and at most 3,000 miles.
3. Compare the selected day's total with the full calendar month's total. The readings are manual. No GPS trail or background tracking is involved. Use Remove and Confirm removal to correct an entry, then record the corrected readings.

The same start and end readings on one day count once for that account and portal. Totals include every saved entry, even if the view only lists the latest 100 for the day. Avoid overlapping readings. This is a personal log.

## Pair a verified stitch

In Nimue's Video Stitch history, check the YouTube link and watch the full export before confirming playback. Pick the day and open **Link to my journal**. Confirm the destination before saving. Verification is your playback confirmation. It does not prove copyright, upload ownership or future video availability.

In the journal choose **Use video** to add the link to your preview. **Add stop** copies only the chosen journey label. The draft needs at least one selected photograph. Review the preview before Create draft. Odometer readings and totals stay out of the draft. Removing a link from the log leaves the video, device history, local clips and existing drafts untouched.

## Edit a story

The local Edit request field accepts "Swap photos 1 and 2", "Remove photo 2", "Replace paragraph 1 with We walked home.", "Remove paragraph 2", "Replace stop 1 with The pier", "Remove stop 1" and "Remove video". One photo must remain. Closing the editor discards unsaved changes.

## Operator setup

Apply scripts/journal-entries.sql to the Core PostgreSQL database before enabling this release. The private angel_journal schema lives outside Payload's collection APIs. The logbook endpoint uses the authenticated account, host portal and validated personal space. Every write must match the account and site returned when opening the log. The log is separate from ordinary chat, the public catalog and the device cleanup ledger. Records persist until removed or the owning account or portal is deleted. Database administrators retain database access.

Keep TripBook.tsx, journeyMath.ts, journal.ts, StoryEditor.tsx, DayPanel.tsx and photoDay.ts synchronized across Core and Nimue. Verify a new build with two portal contexts, duplicate rejection, end-of-month boundaries, removal and draft preview before rollout.
