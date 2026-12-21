# Guardian Phase Twenty-Six — Daily journal

## Make a story in your private Leo conversation

1. Open the portal where you sync. Ask "Leo, show my journal for yesterday." You can also use "Show 2026-12-20" and change the date. Select **Show my photos**.
2. The morning, afternoon and evening bars count eligible photos in your viewing time zone. **Synced** labels a server timestamp when the device time is unknown. The private event count uses server arrival time and may include other synced categories. It stays out of drafts.
3. Select one to twenty photos. The preview starts in time order. Use the arrows or type **Move photo 3 to 1** in Edit request. Press Apply edit. Selected numbers refer to the preview, across all pages.
4. Try **Title it A walk by the bay**, **Replace intro with We started at sunrise.**, **Add paragraph Max was waiting.**, **Add stop The pier** or **Reverse photos**. The local editor understands these patterns. Use the text fields for other changes. Stops are entered manually. The journal does not track GPS.
5. Open Portal videos to browse even on days without photos. Opening a link may clear your preview. Choose an optional public video published on this portal that day or paste a YouTube link. A video’s publication day may differ from the recording day. Only add a link you want readers to see. Device-wide stitch history is never imported automatically.
6. Select **Create draft** and open the review link. **Refine as a new draft** keeps the original and saves a separate copy when you explicitly choose to create one. After closing the card, use Posts to edit a saved draft.

## Boundaries and verification

Portal, personal space, DM, media eligibility and creator checks run on the server. Each saved order must be an exact permutation of the freshly verified selection. The server constructs the title, plain paragraphs, stop list, optional canonical YouTube block and media blocks. No command can publish, select another person's records or overwrite an existing post. Review images, locations and links before publishing.

The photo-day v1 request supports an opt-in journal summary. Older clients retain chronological order. Shared source files are journal.ts, StoryEditor.tsx, DayPanel.tsx and photoDay.ts under src/components. Keep both clients in sync and test day boundaries, malformed links, stale selections, order, authorization and refresh behavior.
