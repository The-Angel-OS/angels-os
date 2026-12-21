# Guardian Phase Twenty-Five — Show me yesterday

## Make a photo story

1. Use the portal that owns your camera sync. Open your private Leo conversation in Spaces or Nimue. Ask "Leo, show me yesterday." You can also ask "Show my photos from today" or "Show 2026-12-20".
2. Check the date and select **Show my photos**. The viewer loads eight previews at a time. Earlier and Later preserve your selection. Times use the viewing device's time zone. Added means the device supplied an import time. Synced means the message reached the server that day and the capture time is unknown. These times do not verify your route or location.
3. Select up to 20 photos. Only **Create draft** writes a post. The new post uses the selected originals in time order. Review framing, people, location information and permissions before publishing. If the result is uncertain, check Posts before retrying.
4. Closing the card, changing dates or leaving the screen discards the selection. An already submitted save may finish. The draft and ordinary chat history remain.

## Access and troubleshooting

Core verifies the host, active sync owner, sole membership in this Leo conversation and the private My Nimue space. It checks again on save. Post creation also requires manager permission and photoblog capability. Guests cannot browse this feed. The card does not change the access settings of underlying media.

The photos channel must match the message author, attached image, canonical storage URL and personal space. A recorded media creator must match. Signed keys must verify. Older attachments without a creator or device time must pass a separate media read check as the viewer, lack a conflicting author and have no sync owner field. Their time is the server sync time. No ownership records are changed. Screenshots, receipt and document classifications, unverified legacy uploads and other channels are excluded. A missing preview can indicate an unavailable original, a file over 12 MiB or an unsupported image. The lookup is bounded to 3,000 candidates in a three-day UTC window. Check your sync portal, date and credentials if no images appear.

## For developers

POST /api/nimue/photo-day uses an authenticated view or draft action. The photo-day v1 response contains small JPEG previews without original filenames, storage URLs, EXIF or coordinates. Draft creation rechecks media IDs against the day and uses native mediaBlock entries. No caption, model-generated action or client-supplied post status controls the write. Keep DayPanel.tsx, photoDay.ts and PrimerPanel.tsx synchronized in both clients.
