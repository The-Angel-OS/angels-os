# Channels as Places

Open a channel in Spaces. Select **Place** on desktop or **Tools → Place** on mobile. Chat stays one click away. A direct message remains a separate conversation and has no Place view.

## Explore a place

- **All** orders active attachments by the best available time. Choose a day in Eastern time. A device label comes from the signed-in author's routed image metadata. Other items use message time. An extracted state or odometer value is a clue, never a verified location or distance traveled.
- **Gallery**, **Documents**, **Screenshots**, **Receipts** and **Video** filter references to the original media. Search filenames, alt text, categories and existing media tags. Routed type and filename hints help distinguish screenshots and receipts. No additional model call runs when browsing.
- **Source message** returns to the channel and requests a scroll to the original message. Older messages outside the loaded chat history may require loading earlier history.
- **Posts**, **Pages** and **Products** show public items referenced by this channel. Post a local URL or have a super administrator choose **Link from portal** and **Link here**. Unlink removes the curated reference. A URL still shared in conversation can continue to show the item. The views also recognize page-comment channels. Discovery checks the latest 250 active URL-bearing messages, with up to 4,000 characters each. Catalog search returns up to 48 matches.
- **Inventory** keeps your own references per channel. Save up to three visible items for the first expedition. Unsave changes just your collection. Progress reflects the items still visible. Active or posted portal quests with metadata.channelId set to the channel ID link to the existing quest desk. This discovery activity does not create a paid quest, award currency or change an official quest participation.

## Access and operations

Payload checks channel access. A stable channel ID, owning space, tenant and channel slug must match. DM channels are excluded. Private messages are author-only. Original files stay in Media. Links point to published records in the owning portal. Moving or unpublishing content can make it disappear from the view. Switching channels remounts the browser and cancels pending reads.

The daily Guardian job records aggregate 30-day reference checks. Open [Captain’s briefing](https://www.spacesangels.com/api/guardian/bridge) to inspect the latest timestamp, missing file references, channel mismatches, missing creator attribution and routed items without device time. The same evidence is available to Leo through the captain action. Check the timestamp before relying on the results. No repair, attribution or migration runs automatically.

The additive migration creates place_links and place_inventory. Keep both on application rollback. Before deployment test a second space with a matching slug, a different tenant, an anonymous request, the private inventory of a second user, an unpublished item and an unauthorized pin request. Verify the Place controls on a signed-in desktop session.

## Shared-world direction

A place supplies an address, a conversation, artifacts, personal progress and a way into the quest system. Haunted Moon is Episode 4 in the proposed shared-world narrative. Multiplayer encounters and shared story progression remain future work.
